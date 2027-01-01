/**
 * Chromium print plumbing, plus the small helpers that read a finished PDF
 * back: its page count, its text, and where its link targets land.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "@playwright/test";
import { printCssPageMargin, splitBoxesAcrossGaps, type DestTop, type Measured, type SplitMemo } from "./box-gaps";
import { FONT_DISPLAY } from "./fonts";
import { withRunningHeads, type HeaderFooter } from "./running-heads";

export type { HeaderFooter };

// Bare command names, resolved from PATH by execFileSync itself -- a hard-coded
// /opt/homebrew/bin/... only works on this one Homebrew-on-Apple-Silicon Mac.
// OBR_POPPLER_BIN (a directory) overrides all three, for a machine where
// poppler lives somewhere PATH does not already cover.
const POPPLER_DIR = process.env.OBR_POPPLER_BIN;
function poppler(bin: string): string {
  return POPPLER_DIR ? `${POPPLER_DIR}/${bin}` : bin;
}
export const PDFTOTEXT = poppler("pdftotext");
export const PDFINFO = poppler("pdfinfo");
export const PDFFONTS = poppler("pdffonts");
export const PDFTOPPM = poppler("pdftoppm");
// qpdf joins the cover to the body (see joinCoverAndBody). Bare name from
// PATH, like the poppler tools; OBR_QPDF_BIN (the program itself) overrides.
export const QPDF = process.env.OBR_QPDF_BIN ?? "qpdf";

export async function launchBrowser(): Promise<Browser> {
  return chromium.launch();
}

/**
 * Print one body document to a PDF file, with its running header and page
 * numbers (running-heads.ts), bookmarks from its headings (Chromium builds
 * the outline from h1..h6, and needs the tags to do it), and the tags
 * themselves for screen readers.
 *
 * `memo` carries the box splits from one print of a document to the next, so
 * the second print starts from where the first ended (box-gaps.ts).
 */
export async function printPdf(
  browser: Browser,
  html: string,
  outPath: string,
  hf: HeaderFooter,
  memo?: SplitMemo,
): Promise<void> {
  await printPage(browser, withRunningHeads(html, hf), outPath, true, memo);
}

/**
 * Print a cover: a one-page PDF of its own, with no header, no page number
 * and no tags, joined in front of the body afterwards (`joinCoverAndBody`).
 * It is a document of its own so the body's page counter starts at 1 on the
 * page after it, which is the number the contents page gives.
 */
export async function printCoverPdf(browser: Browser, html: string, outPath: string): Promise<void> {
  await printPage(browser, html, outPath, false);
}

async function printPage(
  browser: Browser,
  html: string,
  outPath: string,
  body: boolean,
  memo?: SplitMemo,
): Promise<void> {
  mkdirSync(path.dirname(outPath), { recursive: true });
  // The page's margins are print.css's @page margin; Chromium takes those
  // over anything passed to page.pdf, so nothing is passed.
  const cssMargin = printCssPageMargin();
  // The window is the width of the printed text column, so the line count
  // keepShortParagraphsWhole reads is the count the printed page will have.
  const columnPx = Math.round(((8.5 * 72 - cssMargin.left - cssMargin.right) / 72) * 96);
  const page = await browser.newPage({ viewport: { width: columnPx, height: 1000 } });
  const prepare = async () => {
    await page.setContent(html, { waitUntil: "networkidle" });
    // Let the @font-face files (fonts.ts) load and layout settle before
    // measuring pages -- Chromium sometimes lays out a frame before the
    // fonts are fully swapped in, which very occasionally reflows a
    // paragraph by a line.
    await page.evaluate(() => (document as unknown as { fonts: { ready: Promise<unknown> } }).fonts.ready);
    // The running header and footer are set in the display face's regular
    // cut; a page that uses it nowhere else would not have loaded it.
    await page.evaluate(
      (family) => (document as unknown as { fonts: { load: (f: string) => Promise<unknown> } }).fonts.load(`400 8px "${family}"`),
      FONT_DISPLAY,
    );
    await page.evaluate(keepShortParagraphsWhole, SPLIT_MIN_LINES);
    await page.evaluate(keepLeadInsWithNext);
  };
  await prepare();
  // A rule box that would leave a hole in front of it splits across the two
  // pages (box-gaps.ts). Measured on quick prints of this same page: no
  // tags, same page box.
  const bodyTop = cssMargin.top;
  const bodyBottom = 11 * 72 - cssMargin.bottom;
  const probePath = `${outPath}.box-gaps.pdf`;
  const name = path.basename(outPath);
  const splits = await splitBoxesAcrossGaps(page, {
    prepare,
    memo,
    bodyHeight: bodyBottom - bodyTop,
    progress: (message) => console.log(`  ${name}: ${message}`),
    warn: (message) => {
      if (body) console.warn(`  ${name}: ${message}`);
    },
    measure: async (): Promise<Measured> => {
      await page.pdf({ path: probePath, format: "Letter", printBackground: true });
      const dests = pdfDestTops(probePath);
      const lastTextBottom = (pageNo: number) => {
        const xml = execFileSync(PDFTOTEXT, ["-bbox", "-f", String(pageNo), "-l", String(pageNo), probePath, "-"], {
          encoding: "utf8",
        });
        let end = 0;
        for (const m of xml.matchAll(/<word xMin="[\d.]+" yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">/g)) {
          const [y0, y1] = [Number(m[1]), Number(m[2])];
          if (y0 >= bodyTop - 1 && y1 <= bodyBottom + 1) end = Math.max(end, y1 - bodyTop);
        }
        return end;
      };
      return { dests, lastTextBottom };
    },
  });
  rmSync(probePath, { force: true });
  if (splits.length) console.log(`  ${name}: ${splits.length} rule box(es) split across two pages, with a "(continued)" label`);
  await page.pdf({
    path: outPath,
    format: "Letter",
    printBackground: true,
    tagged: body,
    outline: body,
  });
  await page.close();
}

/** One bookmark: a heading the PDF has a named link target for, at one of two depths. */
export type OutlineEntry = { title: string; anchor: string; indent: 0 | 1 };

type PdfObjects = Record<string, { value?: unknown }>;

/**
 * A PDF as qpdf reads it out (`qpdf --json`): its objects, its pages in
 * order, its catalog, where each named link target lands, and every link on
 * every page. One reader for the three jobs below.
 */
function readPdf(pdfPath: string) {
  const json = JSON.parse(
    execFileSync(QPDF, ["--json", "--json-key=pages", "--json-key=qpdf", pdfPath], {
      encoding: "utf8",
      maxBuffer: 1024 * 1024 * 512,
    }),
  );
  const header = json.qpdf[0] as { maxobjectid: number };
  const objects = json.qpdf[1] as PdfObjects;
  const val = (v: unknown): unknown => (typeof v === "string" && / R$/.test(v) ? objects[`obj:${v}`]?.value : v);
  const pageRefs = (json.pages as { object: string }[]).map((p) => p.object);
  const pageNo = new Map<string, number>(pageRefs.map((ref, i) => [ref, i + 1]));
  const trailer = objects.trailer?.value as Record<string, string>;
  const catalogRef = trailer["/Root"];
  const catalog = val(catalogRef) as Record<string, unknown>;

  const dests = new Map<string, number>();
  // How far below the top of the page's body each target sits, in points.
  // Chromium writes a target's height from the top of its printable box,
  // not from the paper's edge: on a 792-point page, an element at the very
  // top of the body is written as 792 (checked on a test page, 27 Oct).
  const destTops = new Map<string, DestTop>();
  for (const [name, d] of Object.entries((val(catalog["/Dests"]) ?? {}) as Record<string, unknown>)) {
    let arr = val(d);
    if (arr && !Array.isArray(arr)) arr = val((arr as Record<string, unknown>)["/D"]);
    const page = Array.isArray(arr) ? pageNo.get(arr[0] as string) : undefined;
    if (!page || !Array.isArray(arr)) continue;
    dests.set(name.replace(/^\//, ""), page);
    const box = (val((val(arr[0]) as Record<string, unknown>)["/MediaBox"]) as number[]) ?? [0, 0, 612, 792];
    destTops.set(name.replace(/^\//, ""), { page, top: Number(box[3]) - Number(arr[3]) });
  }

  const links: { page: number; rect: number[]; dest: string; height: number }[] = [];
  pageRefs.forEach((ref, i) => {
    const page = val(ref) as Record<string, unknown>;
    const box = (val(page["/MediaBox"]) as number[]) ?? [0, 0, 612, 792];
    for (const a of (val(page["/Annots"]) as unknown[]) ?? []) {
      const annot = val(a) as Record<string, unknown>;
      if (annot["/Subtype"] !== "/Link" || typeof annot["/Dest"] !== "string") continue;
      links.push({
        page: i + 1,
        rect: (val(annot["/Rect"]) as number[]).map(Number),
        dest: (annot["/Dest"] as string).replace(/^\//, ""),
        height: Number(box[3]),
      });
    }
  });
  return { header, objects, val, pageRefs, trailer, catalogRef, catalog, dests, destTops, links };
}

/**
 * The fewest lines of a paragraph or list item that may sit on either side of
 * a page edge. print.css says the same in `orphans` and `widows`.
 */
const SPLIT_MIN_LINES = 2;

/**
 * Runs in the page, before it prints (Stage 6, Part 2: stray lines).
 *
 * print.css sets `orphans: 2; widows: 2`, and Chromium keeps them on a long
 * paragraph. On a short one, where no split can leave that many on both
 * sides, it keeps the first lines at the foot of the page and carries the
 * last one over alone (checked on a test page with 3 and 3: a five-line
 * paragraph split 3/2, a four-line one with `widows: 4` split 4/1). So every
 * paragraph and list item short enough for that to happen is marked not to
 * split at all, and moves over whole. Only plain text blocks are marked
 * (nothing with a list, box or table inside), and nothing on the two-sided
 * one-sheet, which has no room to give.
 */
function keepShortParagraphsWhole(minLines: number): void {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(".doc p, .doc li"))) {
    if (el.closest(".compact-sheet") || el.querySelector("p, ul, ol, div, table, figure")) continue;
    const style = getComputedStyle(el);
    const lineHeight = parseFloat(style.lineHeight);
    if (!lineHeight) continue;
    const content =
      el.getBoundingClientRect().height -
      parseFloat(style.paddingTop) -
      parseFloat(style.paddingBottom) -
      parseFloat(style.borderTopWidth) -
      parseFloat(style.borderBottomWidth);
    const lines = Math.round(content / lineHeight);
    if (lines > 1 && lines < minLines * 2) el.style.breakInside = "avoid";
  }
}

/**
 * Runs in the page, before it prints (Stage 6, Part 2, fix round 1).
 *
 * A paragraph that only labels what comes next stays with it: one that is
 * nothing but bold words ("Rule 8.4 — professional misconduct", "Which CJC
 * rules bind which judges"), or one that ends in a colon ("Misconduct
 * consists of:"). print.css already holds a paragraph to a list right after
 * it (`p:has(+ ul)`); this covers the label over a paragraph, a table or a
 * box, which CSS alone cannot tell apart from a paragraph that merely starts
 * in bold. Check round 1 found seven of these alone at a book page foot.
 * Nothing on the two-sided one-sheet, which has no room to give.
 */
function keepLeadInsWithNext(): void {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(".doc p"))) {
    if (el.closest(".compact-sheet") || !el.nextElementSibling) continue;
    const text = (el.textContent ?? "").trim();
    if (!text) continue;
    const only = el.children.length === 1 ? el.children[0] : null;
    const boldOnly = only?.tagName === "STRONG" && (only.textContent ?? "").trim() === text;
    if (boldOnly || text.endsWith(":")) el.style.breakAfter = "avoid";
  }
}

/**
 * Put the one-page cover in front of the body and write the file that ships.
 *
 * qpdf, not poppler's pdfunite. Tried both on the rule index (Stage 6, Part
 * 2): pdfunite keeps only the pages, so the bookmarks, the contents page's
 * link targets, the title, the language and the screen-reader tags all go.
 * qpdf keeps them when the BODY is the main file it writes from and the cover
 * is only borrowed for its page; the body's bookmarks and links move down one
 * page with it. The cover is printed untagged (printCoverPdf), so its page
 * brings no tags of its own to clash with the body's.
 *
 * Chromium writes the title (from <title>) and the language (from
 * <html lang>) but never an author, so the author goes into the file's info
 * entry here, in the same qpdf run.
 *
 * The bookmarks. Chromium makes one for every h1-h6 it prints, which in the
 * book and the practice bank is many hundreds (every sub-section, every
 * answer group). When `outline` is given, it replaces Chromium's with these
 * entries alone: the contents page's own rows, at the contents page's own two
 * depths, with the second depth folded shut under the first, so the side
 * panel opens on a short list and matches the contents page. An entry whose
 * anchor is the contents page's (`contentsAnchor`) goes to the page the
 * contents rows sit on. The reader opens with the side panel showing.
 *
 * The page labels make the reader's own page box agree with the printed
 * footer: the cover is "Cover", and the body counts from 1, which is the
 * number its footer prints and the number the contents page gives.
 */
export function joinCoverAndBody(
  coverPath: string | null,
  bodyPath: string,
  outPath: string,
  author: string,
  outline?: { entries: OutlineEntry[]; contentsAnchor: string },
): void {
  mkdirSync(path.dirname(outPath), { recursive: true });
  const pdf = readPdf(bodyPath);
  const infoRef = pdf.trailer["/Info"];
  if (typeof infoRef !== "string") throw new Error(`no info entry in ${bodyPath}`);
  const update: Record<string, { value: unknown }> = {
    [`obj:${infoRef}`]: { value: { ...(pdf.val(infoRef) as object), "/Author": `u:${author}` } },
  };
  if (outline) Object.assign(update, outlineObjects(pdf, outline.entries, outline.contentsAnchor, bodyPath));
  const updatePath = `${bodyPath}.info.json`;
  writeFileSync(updatePath, JSON.stringify({ qpdf: [{ jsonversion: 2 }, update] }));
  // No cover (the one-sheet): the same metadata step, with the pages as
  // they are, and no labels needed, since its footer counts from its page 1.
  const pages = coverPath
    ? ["--set-page-labels", "1:/1/Cover", "2:D/1", "--", "--pages", coverPath, bodyPath, "--"]
    : [];
  execFileSync(QPDF, [bodyPath, `--update-from-json=${updatePath}`, ...pages, outPath]);
  rmSync(updatePath, { force: true });
}

/**
 * The new outline as qpdf JSON objects: a root, one item per entry, each
 * second-depth entry a child of the first-depth entry before it, plus the
 * catalog pointing at the root. New objects are numbered after the file's
 * highest; Chromium's own outline objects are left with nothing pointing at
 * them, and qpdf drops those when it writes the file.
 */
function outlineObjects(
  pdf: ReturnType<typeof readPdf>,
  entries: OutlineEntry[],
  contentsAnchor: string,
  where: string,
): Record<string, { value: unknown }> {
  const contentsPage = pdf.links[0]?.page;
  const dest = (e: OutlineEntry): unknown => {
    if (e.anchor === contentsAnchor && !pdf.dests.has(e.anchor)) {
      if (!contentsPage) throw new Error(`${where}: no contents links, so no page for the "${e.title}" bookmark`);
      return [pdf.pageRefs[contentsPage - 1], "/XYZ", null, null, null];
    }
    if (!pdf.dests.has(e.anchor)) throw new Error(`${where}: bookmark "${e.title}" has no link target #${e.anchor}`);
    return `/${e.anchor}`;
  };
  let next = pdf.header.maxobjectid + 1;
  const ref = () => `${next++} 0 R`;
  const rootRef = ref();
  type Item = { ref: string; entry: OutlineEntry; kids: Item[] };
  const top: Item[] = [];
  for (const entry of entries) {
    const item = { ref: ref(), entry, kids: [] as Item[] };
    if (entry.indent === 1 && top.length) top[top.length - 1].kids.push(item);
    else top.push(item);
  }
  const out: Record<string, { value: unknown }> = {};
  const link = (items: Item[], parent: string) =>
    items.forEach((it, i) => {
      const v: Record<string, unknown> = { "/Title": `u:${it.entry.title}`, "/Parent": parent, "/Dest": dest(it.entry) };
      if (i > 0) v["/Prev"] = items[i - 1].ref;
      if (i < items.length - 1) v["/Next"] = items[i + 1].ref;
      if (it.kids.length) {
        v["/First"] = it.kids[0].ref;
        v["/Last"] = it.kids[it.kids.length - 1].ref;
        v["/Count"] = -it.kids.length; // folded shut
        link(it.kids, it.ref);
      }
      out[`obj:${it.ref}`] = { value: v };
    });
  link(top, rootRef);
  out[`obj:${rootRef}`] = {
    value: { "/Type": "/Outlines", "/First": top[0].ref, "/Last": top[top.length - 1].ref, "/Count": top.length },
  };
  out[`obj:${pdf.catalogRef}`] = { value: { ...pdf.catalog, "/Outlines": rootRef, "/PageMode": "/UseOutlines" } };
  return out;
}

/**
 * Where each named link target in a PDF lands, as a 1-based page number:
 * Chromium writes one for every element with an id that a link points at.
 * The contents page uses this to check its own page numbers (toc.ts).
 */
export function pdfDestPages(pdfPath: string): Map<string, number> {
  return readPdf(pdfPath).dests;
}

/** The same targets with how far down their page each one sits (see readPdf). */
export function pdfDestTops(pdfPath: string): Map<string, DestTop> {
  return readPdf(pdfPath).destTops;
}

/**
 * The last word on a contents page: read the finished file back and check,
 * for every link on it, that the page number printed inside the link's own
 * box is the page the link lands on, by the label the reader's page box
 * shows (the cover is unnumbered, so a target on page N is labelled N - 1).
 * The printed number is the right-most all-digit word in the box, read with
 * `pdftotext -bbox` (one call per page with links). Throws, listing every
 * row that is wrong, if any is, or if the file has a different number of
 * contents links from the number of rows the build put there.
 */
export function checkContentsLinks(pdfPath: string, expectedRows: number): number {
  const pdf = readPdf(pdfPath);
  const problems: string[] = [];
  const byPage = new Map<number, typeof pdf.links>();
  for (const l of pdf.links) byPage.set(l.page, [...(byPage.get(l.page) ?? []), l]);
  for (const [page, links] of byPage) {
    const xml = execFileSync(PDFTOTEXT, ["-bbox", "-f", String(page), "-l", String(page), pdfPath, "-"], {
      encoding: "utf8",
    });
    const words = [...xml.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map(
      (m) => ({ x0: +m[1], y0: +m[2], x1: +m[3], y1: +m[4], text: m[5] }),
    );
    for (const l of links) {
      const [rx0, ry0, rx1, ry1] = l.rect;
      const top = l.height - ry1;
      const bottom = l.height - ry0;
      const inside = words.filter((w) => {
        const cx = (w.x0 + w.x1) / 2;
        const cy = (w.y0 + w.y1) / 2;
        return cx >= rx0 && cx <= rx1 && cy >= top && cy <= bottom && /^\d+$/.test(w.text);
      });
      const printed = inside.sort((a, b) => b.x1 - a.x1)[0]?.text;
      const target = pdf.dests.get(l.dest);
      if (!target) problems.push(`page ${page}: link to #${l.dest} goes nowhere`);
      else if (printed === undefined) problems.push(`page ${page}: link to #${l.dest} has no page number in it`);
      else if (Number(printed) !== target - 1)
        problems.push(`page ${page}: row says ${printed}, its link lands on page ${target - 1} (#${l.dest})`);
    }
  }
  if (pdf.links.length !== expectedRows)
    problems.push(`${pdf.links.length} contents links in the file, ${expectedRows} contents rows built`);
  if (problems.length) throw new Error(`contents check failed for ${pdfPath}:\n  ${problems.join("\n  ")}`);
  return pdf.links.length;
}

export async function screenshotFirstPage(
  browser: Browser,
  html: string,
  outPath: string,
): Promise<void> {
  mkdirSync(path.dirname(outPath), { recursive: true });
  const page = await browser.newPage({ viewport: { width: 816, height: 1056 } });
  await page.setContent(html, { waitUntil: "networkidle" });
  await page.evaluate(() => (document as unknown as { fonts: { ready: Promise<unknown> } }).fonts.ready);
  await page.screenshot({ path: outPath, clip: { x: 0, y: 0, width: 816, height: 1056 } });
  await page.close();
}

/** Page count via pdfinfo. */
export function pdfPageCount(pdfPath: string): number {
  const out = execFileSync(PDFINFO, [pdfPath], { encoding: "utf8" });
  const m = /^Pages:\s+(\d+)/m.exec(out);
  return m ? Number(m[1]) : 0;
}

/**
 * Every page's text, in order, via plain `pdftotext` (pages split on \f).
 *
 * Deliberately NOT `-layout`: that mode preserves physical X/Y position,
 * which for a two-column page (the one-sheet) means it glues the left and
 * right column's text together onto one output line wherever their row
 * heights happen to line up -- confirmed by hand, comparing
 * `pdftotext -layout` against plain `pdftotext` on the shipped one-sheet PDF.
 * Plain mode runs poppler's reading-order reconstruction instead, which
 * correctly reads one column fully before the next, and is what the
 * --check text comparison needs.
 */
export function pdfPageTexts(pdfPath: string): string[] {
  const out = execFileSync(PDFTOTEXT, [pdfPath, "-"], {
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 64,
  });
  // pdftotext ends the file with a trailing form feed; drop the empty tail.
  const pages = out.split("\f");
  if (pages.length && pages[pages.length - 1].trim() === "") pages.pop();
  return pages;
}

export function pdfFontNames(pdfPath: string): string[] {
  const out = execFileSync(PDFFONTS, [pdfPath], { encoding: "utf8" });
  return out
    .split("\n")
    .slice(2)
    .map((l) => l.trim().split(/\s+/)[0])
    .filter(Boolean);
}
