/**
 * The contents page.
 *
 * Chromium's print pipeline has no "what page does this land on" query
 * during layout, and no way to feed a finished page number back into the
 * document that produced it. So the body is printed once with the contents
 * page in it and "000" for every number; every row is a link, and the PDF
 * says which page each link's target landed on; then the body is printed
 * again with those numbers, and the landing places are read once more. If
 * any moved, it prints again.
 *
 * Until 24 Dec 2026 the first numbers came from a text search: print without
 * a contents page, find each heading's words with pdftotext. That stopped the
 * build when a heading wrapped after a hyphen, because pdftotext joins the
 * two halves without it ("no-commingling" read back as "nocommingling"; the
 * book in the shorter layout, chapter 20). A link target does not care how a
 * heading wraps.
 *
 * The numbers are the BODY's own page numbers, the ones its footer prints.
 * The cover is a document of its own with no footer (printCoverPdf), so the
 * body counts from 1 on the page after it.
 */

import type { Browser } from "@playwright/test";
import type { SplitMemo } from "./box-gaps";
import { CONTENTS_ANCHOR, htmlDocument, tocHtml } from "./layout";
import {
  pdfDestPages,
  printPdf,
  type HeaderFooter,
  type OutlineEntry,
} from "./printer";

/** `anchor` is the id on the heading the row names (see headingId in markdown-blocks.tsx). */
export type TocSourceEntry = { label: string; indent?: 0 | 1; headingText: string; anchor?: string };

/**
 * Whether the contents page is short enough that whatever follows it should
 * not force a break of its own (fix 6, pre-beta PDF review): a fold onto the
 * first content page rather than leaving a near-empty sheet behind it. 12 is
 * the line the review drew -- the short contents pages it found (two, three
 * and seven rows) and the long ones it left alone (twenty-two rows and up on
 * the products with a lot to list) sit well clear on either side of it, so
 * the products that need folding fold themselves; nothing here is hard-coded
 * per product.
 */
const SHORT_CONTENTS = 12;

export function tocIsShort(entries: TocSourceEntry[]): boolean {
  return entries.length < SHORT_CONTENTS;
}

const HEADING_TAG = /<h([1-6])(\s[^>]*)?>([\s\S]*?)<\/h\1>/g;

/** A heading's words as a reader sees them: tags out, entities decoded. */
function headingWords(inner: string): string {
  return inner
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Give each contents entry the id of the heading it names, so its row can
 * link there. Entries that already name an `anchor` keep it. For the rest,
 * the heading is the first h1-h6 at or after the previous entry's heading
 * (the entries are in reading order) whose words are the entry's
 * `headingText`, or those words after a section number ("1.2 Title", the
 * book's numbered h2s, where the number is in a span of its own). A heading
 * that already has an id keeps it; one without gets `toc-<row>`. An entry
 * with no such heading stops the build: a contents row that links nowhere is
 * the kind of fault nobody sees until a reader taps it.
 */
export function anchorHeadings(
  parts: string[],
  entries: TocSourceEntry[],
): { parts: string[]; entries: (TocSourceEntry & { anchor: string })[] } {
  const out = [...parts];
  let part = 0;
  let offset = 0;
  const done = entries.map((e, row) => {
    if (e.anchor) return { ...e, anchor: e.anchor };
    const wanted = e.headingText.replace(/\s+/g, " ").trim();
    for (; part < out.length; part++, offset = 0) {
      HEADING_TAG.lastIndex = offset;
      let m: RegExpExecArray | null;
      while ((m = HEADING_TAG.exec(out[part]))) {
        const words = headingWords(m[3]);
        if (words !== wanted && words.replace(/^\d+(\.\d+)*\s+/, "") !== wanted) continue;
        const attrs = m[2] ?? "";
        const had = /\sid="([^"]+)"/.exec(attrs)?.[1];
        const id = had ?? `toc-${row}`;
        if (!had) {
          const at = m.index + 2 + m[1].length;
          out[part] = out[part].slice(0, at) + ` id="${id}"` + out[part].slice(at);
        }
        offset = HEADING_TAG.lastIndex + (had ? 0 : ` id="${id}"`.length);
        return { ...e, anchor: id };
      }
    }
    throw new Error(`contents row "${e.label}": no heading reads "${wanted}" after the row before it`);
  });
  return { parts: out, entries: done };
}

export async function buildWithToc(
  browser: Browser,
  opts: {
    docTitle: string;
    tocTitle: string;
    /** The cover section alone. It is printed as its own one-page document. */
    coverFragment: string;
    /** Front matter that comes after the cover and before the contents page. */
    frontFragment?: string;
    /**
     * Whether the contents page starts a page of its own (the default). Off
     * when the front matter is only a title and a line or two, which would
     * otherwise be a near-empty page in front of the contents.
     */
    tocBreak?: boolean;
    entries: TocSourceEntry[];
    contentHtml: string;
    hf: HeaderFooter;
    tmpDir: string;
    tmpName: string;
    extraCss?: string;
  },
): Promise<{
  coverDocHtml: string;
  bodyDocHtml: string;
  /** The body as last printed by the check below: what printWithCover ships. */
  bodyPdfPath: string;
  outline: OutlineEntry[];
}> {
  const anchored = anchorHeadings([opts.frontFragment ?? "", opts.contentHtml], opts.entries);
  const [front, contentHtml] = anchored.parts;
  const entries = anchored.entries;
  const tocBreak = opts.tocBreak ?? true;

  const bodyFor = (pages: (number | string)[]) =>
    htmlDocument(
      opts.docTitle,
      front +
        tocHtml(
          opts.tocTitle,
          entries.map((e, i) => ({ label: e.label, indent: e.indent, page: pages[i], href: `#${e.anchor}` })),
          tocBreak,
        ) +
        contentHtml,
      opts.extraCss ?? "",
    );

  const bodyPdfPath = `${opts.tmpDir}/${opts.tmpName}.tocverify.pdf`;
  // The second print starts from the first one's box splits.
  const memo: SplitMemo = { plan: new Map(), whole: new Set() };
  let pages: number[] = [];
  let bodyDocHtml = bodyFor(entries.map(() => "000"));
  for (let round = 1; ; round++) {
    console.log(`  printing the body, pass ${round}`);
    await printPdf(browser, bodyDocHtml, bodyPdfPath, opts.hf, memo);
    const dests = pdfDestPages(bodyPdfPath);
    const landed = entries.map((e) => {
      const page = dests.get(e.anchor);
      if (!page) throw new Error(`contents row "${e.label}": no link target #${e.anchor} in the printed body`);
      return page;
    });
    if (round > 1 && landed.every((p, i) => p === pages[i])) break;
    if (round === 5) throw new Error(`contents page numbers for ${opts.tmpName} still moving after 5 prints`);
    pages = landed;
    bodyDocHtml = bodyFor(pages);
  }
  const coverDocHtml = htmlDocument(opts.docTitle, opts.coverFragment, opts.extraCss ?? "");

  const outline: OutlineEntry[] = [
    { title: opts.tocTitle, anchor: CONTENTS_ANCHOR, indent: 0 },
    ...entries.map((e) => ({ title: e.label, anchor: e.anchor, indent: e.indent ?? 0 })),
  ];
  return { coverDocHtml, bodyDocHtml, bodyPdfPath, outline };
}
