/**
 * Holes at the foot of a page in front of a rule box, and the label that
 * keeps a split box readable (27 Oct 2026, branch `pdf-page-gaps`; tightened
 * 24 Dec 2026 with the shorter layout).
 *
 * print.css keeps a rule box and a mnemonic whole: `break-inside: avoid`. A
 * box that does not fit on what is left of a page moves to the next one and
 * leaves a hole behind it; in the book those holes added up to about thirty
 * pages. A worked example, a trap and a tip are plain sentences beside a rule
 * or a bar, so Chromium may run them over a page edge like any paragraph, and
 * this module leaves them alone. A rule box may not be cut just anywhere, so
 * it is split here:
 *
 *   - A box stays whole when that leaves no more than `MAX_BLANK_SHARE` of
 *     the page before it blank.
 *   - Otherwise it splits across the two pages, at a place that cannot
 *     mislead, and its part on the new page opens with the box's own label
 *     again and "(continued)", in the same style.
 *   - A gap in front of a forced new page (a chapter opener, the appendix,
 *     the end of a file) stays.
 *
 * Chromium cannot tell a page what it laid out, and CSS cannot print a word
 * at the top of the second half of a split box. So this measures real prints
 * and then splits the box in the page itself, into two boxes, before the
 * print that ships:
 *
 *   1. Print once (a quick print: no tags), with every box whole. Each box's
 *      "chain" (the box plus the headings and lead-in lines held to it, which
 *      move with it) gets a hidden link, so Chromium writes a named target
 *      for it, and the target says which page the chain starts on and how far
 *      down.
 *   2. A box whose chain starts at the very top of a page, with something
 *      before it in the same run of pages (so no forced page break in
 *      between), was pushed there. Measure the page before it: how far down
 *      its last line of text (or the element just before the chain) ends. If
 *      too much of that page's body is blank, the box is to split.
 *   3. Print again with only that box let loose (`break-inside: auto`), and
 *      read where each of its parts (its paragraphs, its list rows) lands.
 *      The box splits where the parts before the cut fit whole on the first
 *      page (`chooseCut`): never right after a lead-in line or sub-heading,
 *      never inside a sentence or inside a list that is one sentence with
 *      the line over it (`allowedCuts`), and never with less than the label
 *      and two lines on the first page, or less than two lines on the second
 *      (a box that cannot do that stays whole). Of those cuts, the last one
 *      before a sub-heading of the box wins when the first page stays full
 *      enough, so the sub-heading starts the new page with its rows;
 *      otherwise the last one. (Fix round 1, 27 Oct: a cut fell between
 *      "(1) ... or" and "(2) ..." and left the "Sarbanes-Oxley" sub-heading
 *      behind.)
 *   4. Split it: the box keeps its first parts; a copy of the box, starting a
 *      new page, gets a "(continued)" label and the rest.
 *
 * Only the first such box in each run of pages (a chapter, a part) is
 * settled per round, because splitting it moves everything after it in that
 * run. Runs that start on a new page of their own do not affect each other,
 * so every run takes one box per round, and a run with nothing left to do is
 * hidden from the later test prints, which makes them quicker. Each round
 * also checks the splits already made (the copy really starts the next page,
 * the first part really fits); a split that does not hold moves one part
 * earlier. When every run has settled, one more round prints them all
 * together and checks everything again. Every print is of the same HTML in
 * the same browser, so the same sources always give the same splits and the
 * same PDF.
 *
 * A file with no boxes is printed exactly as before: nothing here touches
 * its page.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";

/** A page's four margins, in points. */
export type PageMargin = { top: number; right: number; bottom: number; left: number };

/**
 * The page margins a stylesheet's `@page { margin: ... }` sets, in points
 * (fix round 2, 27 Oct). Chromium prints the body inside these, not inside
 * the margins the print call is given: print.css's 0.85 in top and 0.9 in
 * bottom win over the 1.05 in and 0.75 in that printer.ts passes (the
 * shipped book's text starts about 62 points from the top). So the blank
 * share of a page has to be measured on these. Takes one to four lengths in
 * in, pt, cm or mm, read the CSS way (top, right, bottom, left); anything
 * else, a `margin-top` style line, a comment inside the block or a second
 * plain `@page` block stops the build rather than measuring the wrong page.
 */
export function cssPageMargin(css: string): PageMargin {
  const block = /@page\s*\{([^}]*)\}/.exec(css)?.[1];
  if (block === undefined) throw new Error("box-gaps: the stylesheet has no plain @page { ... } block");
  // Two ways the reader could take a wrong number with no error (round 3
  // gap 2, fixed 1 Nov 2026): a second plain @page rule (only the first was
  // read) and a comment inside the block holding an old margin.
  if ((css.match(/@page\s*\{/g) ?? []).length > 1)
    throw new Error("box-gaps: the stylesheet has more than one plain @page { ... } block; keep one");
  if (block.includes("/*")) throw new Error("box-gaps: the @page block holds a comment; move it outside the block");
  if (/margin-(top|right|bottom|left)\s*:/.test(block))
    throw new Error("box-gaps: @page sets a margin-top/right/bottom/left line; only `margin:` is read");
  const value = /(?:^|[;\s])margin\s*:\s*([^;]+)/.exec(block)?.[1].trim();
  if (!value) throw new Error("box-gaps: the @page block sets no margin");
  const PT: Record<string, number> = { in: 72, pt: 1, cm: 72 / 2.54, mm: 72 / 25.4 };
  const lengths = value.split(/\s+/).map((v) => {
    const m = /^(\d+(?:\.\d+)?|\.\d+)(in|pt|cm|mm)$/.exec(v);
    if (!m) throw new Error(`box-gaps: cannot read the @page margin "${value}"`);
    return Number(m[1]) * PT[m[2]];
  });
  if (lengths.length > 4) throw new Error(`box-gaps: cannot read the @page margin "${value}"`);
  const [top, right = top, bottom = top, left = right] = lengths;
  return { top, right, bottom, left };
}

/** The margins print.css sets for every printed page: the one place they are written. */
export function printCssPageMargin(): PageMargin {
  return cssPageMargin(readFileSync(path.join(__dirname, "print.css"), "utf8"));
}

/** Where a named link target landed: 1-based page, and points below the top of the page's body. */
export type DestTop = { page: number; top: number };

export type Measured = {
  /** Every named link target in the measured print. */
  dests: Map<string, DestTop>;
  /** The lowest point (points below the body's top) that text reaches on one page's body. */
  lastTextBottom: (page: number) => number;
};

export type BoxSplit = { box: number; at: number };

/**
 * What one run of `splitBoxesAcrossGaps` decided, handed to the next print of
 * the same document (the contents page is printed twice, toc.ts), which then
 * starts from the answer and only checks it.
 */
export type SplitMemo = { plan: Map<number, number>; whole: Set<number> };

/**
 * A pushed box splits when the page it was pushed from is more than this
 * share blank: about seven lines of the book's body. It was half the page
 * until 24 Dec 2026.
 */
export const MAX_BLANK_SHARE = 0.15;
/** A cut before a box's own sub-heading may leave this much of the page blank. */
const HEADING_BLANK_SHARE = 0.25;
/** The least (points) a split box may carry on either page under its label: two lines of rule text. */
const MIN_PIECE = 24;
/** How close to the top of a page's body (points) a chain has to start to count as pushed there. */
const TOP_TOLERANCE = 1;
/** Measurement rounds before giving up. */
const MAX_ROUNDS = 60;

/**
 * One part of a box (a paragraph, a list row, or anything else), as much as
 * the cut rule needs to know about it (fix round 1, 27 Oct).
 */
export type PartInfo = {
  /** "p" a paragraph, "row" a list row (or a one-row list), "other" anything else. */
  kind: "p" | "row" | "other";
  /** Which list of the box the row is in (0, 1, ...), or -1. */
  list: number;
  /** The first row of its list. */
  listStart: boolean;
  /** The first and last few words of its text, spaces squeezed. */
  head: string;
  tail: string;
  /** Held to the part after it (`break-after: avoid`: a lead-in line, a paragraph over a list). */
  holdsNext: boolean;
  /** A paragraph that is nothing but bold words: a sub-heading inside the box. */
  subHeading: boolean;
};

/** One box as the page reports it. Points are 1/72 inch, page heights from the browser. */
export type BoxInfo = {
  i: number;
  /** The box's label as printed (or its first words, for a box with no label), for warnings. */
  label: string;
  section: number;
  hasBefore: boolean;
  chainId: string;
  prevId: string | null;
  prevHeight: number;
  prevDrawn: boolean;
  boxId: string;
  contId: string | null;
  at: number | null;
  firstContent: number;
  /** The box's parts as they were before any split. */
  parts: PartInfo[];
};

type UnitInfo = {
  i: number;
  ids: string[];
  heights: number[];
  marginsBelow: number[];
  parts: PartInfo[];
  firstContent: number;
  padBottom: number;
};

/**
 * Whether a part's sentence runs on into the part after it, so a cut right
 * after it would fall inside the sentence: it ends in a comma, semicolon,
 * colon or dash, or in "and", "or", "either" and the like; or it is a
 * paragraph that does not end the way a sentence ends (". ! ?" or a closing
 * bracket or quote), such as "...reports back to the securities lawyer with
 * either". A list row with no full stop is a fragment, not a run-on.
 */
export function runsOn(part: PartInfo): boolean {
  const t = part.tail.trim();
  if (!t) return false;
  if (/[:]$/.test(t) || joinsOn(part)) return true;
  if (part.kind === "p" && !/[.!?)\]"'”’]$/.test(t)) return true;
  return false;
}

/**
 * Whether a part ends in a word or mark that can only join it to what comes
 * next: a comma, semicolon or dash, or "and", "or", "either" and the like
 * (fix round 2, 27 Oct). A colon is left out: it opens a list, which may or
 * may not be one sentence with the line.
 */
function joinsOn(part: PartInfo): boolean {
  const t = part.tail.trim();
  return /[,;—–-]$/.test(t) || /\b(and|or|nor|but|either|neither|plus)$/i.test(t);
}

/** A row that opens with its own number in brackets: "(1) a finding...". */
const NUMBERED_ROW = /^\(\s*(\d{1,2}|[ivx]{1,4}|[a-z])\s*\)/i;

/**
 * Whether a list's rows read as the rest of a sentence rather than as
 * sentences of their own: the first row starts in lower case (after any
 * "(1)" number or opening quote), or a row before the last runs on into the
 * next (fix round 2, 27 Oct).
 */
function rowsContinue(rows: PartInfo[]): boolean {
  return startsLower(rows) || rows.slice(0, -1).some(runsOn);
}

/** Whether a list's first row starts in lower case (after any "(1)" number or opening quote). */
function startsLower(rows: PartInfo[]): boolean {
  const first = rows[0]?.head.trim().replace(NUMBERED_ROW, "").replace(/^[\s"'“‘(]+/, "") ?? "";
  return /^[a-z]/.test(first);
}

/**
 * Where a box may be cut: `ok[j]` is true when its second part may start
 * with part `j` (fix round 1, 27 Oct). Never:
 *   - before the first part after the label (the label needs a part under it);
 *   - right after a part held to the next one (a lead-in line, a sub-heading);
 *   - inside a sentence: after a part that runs on (`runsOn`), or before a
 *     paragraph that starts in lower case (it finishes the sentence before);
 *   - inside a list that is one sentence with the line over it: the line
 *     runs straight into the list ("...with either" and then the rows), or
 *     the rows are numbered "(1)", "(2)" and the line over them runs on.
 *
 * A sub-heading (a line that is all bold) is a title, not the start of a
 * sentence, so the rows under it may be cut between, whether or not it ends
 * in a colon; a bold line still runs into its list when it ends in a joining
 * word or mark ("...with either", a comma, a dash), or when its rows start in
 * lower case and the plain-line test below holds (1 Nov 2026: "A lawyer may
 * reveal information to prevent" over lower-case rows is half a sentence,
 * not a title). A plain line with no
 * full stop runs into its list only when the rows read as the rest of its
 * sentence (`rowsContinue`); rows that are whole sentences of their own may
 * be cut between. (Fix round 2, 27 Oct: before, a sub-heading with no colon,
 * or a plain line with no full stop, made every row under it uncuttable.)
 */
export function allowedCuts(parts: PartInfo[], firstContent: number): boolean[] {
  const ok = parts.map(() => false);
  const glued = new Set<number>();
  // A list right under the box's label has no line over it (the label is a
  // name, not the start of a sentence).
  for (let j = firstContent + 1; j < parts.length; j++) {
    const row = parts[j];
    if (row.list < 0 || !row.listStart) continue;
    const lead = parts[j - 1];
    const rows = parts.filter((p) => p.list === row.list);
    const numbered = rows.length > 1 && rows.every((p) => NUMBERED_ROW.test(p.head.trim()));
    const intoList = joinsOn(lead) || (runsOn(lead) && !lead.tail.trim().endsWith(":") && rowsContinue(rows));
    const plainGlue = intoList || (numbered && runsOn(lead));
    // A bold line is read as a title, except when its rows say it is half a
    // sentence: the first row starts in lower case (after any "(1)"). Then the
    // plain-line test above decides (1 Nov 2026; round 3 gap 1: bold "A
    // lawyer may reveal information to prevent" over "reasonably certain
    // death" could be cut between its rows). Rows that start in capitals stay
    // cuttable, as fix round 2 chose: "How remittal is done:" over "(1) The
    // judge discloses ...".
    if (lead.subHeading) {
      if (joinsOn(lead) || (startsLower(rows) && plainGlue)) glued.add(row.list);
      continue;
    }
    if (plainGlue) glued.add(row.list);
  }
  for (let j = Math.max(1, firstContent + 1); j < parts.length; j++) {
    const a = parts[j - 1];
    const b = parts[j];
    if (a.holdsNext || a.subHeading || runsOn(a)) continue;
    if (b.kind === "p" && /^[a-z]/.test(b.head.trim())) continue;
    if (b.list >= 0 && !b.listStart && glued.has(b.list)) continue;
    ok[j] = true;
  }
  return ok;
}

/**
 * Pick where to cut a box that was let loose on a test print (fix round 1,
 * 27 Oct). `pos` says where each part landed; the parts before the cut have
 * to fit whole on the box's first page (with the box's bottom padding under
 * them, and inside a padded box the part's own bottom margin, which the
 * padding keeps from collapsing away), and the cut has to be allowed
 * (`allowedCuts`). Among those cuts:
 *   - the last one before a sub-heading of the box that leaves no more than
 *     `HEADING_BLANK_SHARE` of the first page blank, so the sub-heading
 *     starts the new page with its rows;
 *   - otherwise the last one.
 * Neither side may be left with less than `MIN_PIECE` of the box under its
 * label. Returns null when there is no such cut: the box stays whole.
 */
export function chooseCut(
  u: {
    pos: (DestTop | undefined)[];
    heights: number[];
    marginsBelow: number[];
    padBottom: number;
    parts: PartInfo[];
    firstContent: number;
  },
  bodyHeight: number,
): number | null {
  const n = u.pos.length;
  const firstPage = u.pos[0]?.page;
  let off = u.pos.findIndex((p) => !p || p.page !== firstPage);
  if (off === -1) off = n;
  const end = (j: number) => u.pos[j]!.top + u.heights[j] + (u.padBottom > 0 ? u.padBottom + u.marginsBelow[j] : 0);
  const fits = (j: number) => !!u.pos[j] && u.pos[j]!.page === firstPage && end(j) <= bodyHeight + 0.5;
  const height = (from: number, to: number) => u.heights.slice(from, to).reduce((sum, h) => sum + h, 0);
  const ok = allowedCuts(u.parts, u.firstContent);
  const cuts: number[] = [];
  for (let c = u.firstContent + 1; c <= Math.min(off, n - 1); c++) if (ok[c] && fits(c - 1) && height(u.firstContent, c) >= MIN_PIECE && height(c, n) >= MIN_PIECE) cuts.push(c);
  if (!cuts.length) return null;
  const heads = cuts.filter((c) => u.parts[c].subHeading && (bodyHeight - end(c - 1)) / bodyHeight <= HEADING_BLANK_SHARE);
  return heads.length ? heads[heads.length - 1] : cuts[cuts.length - 1];
}

/**
 * Stop the build when the test print cannot say where the boxes are (fix
 * round 1, 27 Oct). Every position comes from a named link target that
 * Chromium writes for a hidden link. If it ever stops writing them, every
 * lookup would come back empty and nothing would split, with no sign of it:
 * the half-empty pages would quietly come back. The same if the text reader
 * finds no text on a page that holds a box. So a page with boxes must have
 * a target for every box, its chain and each "(continued)" part, and the
 * first box's page must show text.
 */
export function checkMeasured(boxes: BoxInfo[], m: Measured): void {
  if (!boxes.length) return;
  const ids = boxes.flatMap((b) => [b.chainId, b.boxId, ...(b.contId ? [b.contId] : [])]);
  const missing = ids.filter((id) => !m.dests.has(id));
  if (missing.length)
    throw new Error(
      `box-gaps: the test print has no position for ${missing.length} of ${ids.length} box targets ` +
        `(first: ${missing.slice(0, 3).join(", ")}). Chromium may have stopped writing link targets for ` +
        `hidden links; without them no box can be measured, so the build stops instead of splitting nothing.`,
    );
  const first = m.dests.get(boxes[0].boxId)!;
  if (!(m.lastTextBottom(first.page) > 0))
    throw new Error(
      `box-gaps: the text reader found no text on test-print page ${first.page}, which holds a box. ` +
        `The pdftotext output may have changed; the build stops instead of measuring blank pages.`,
    );
}

/**
 * Runs in the page. Everything it needs is inside it, because Playwright
 * sends the function's source to the browser on its own.
 *
 * The boxes are the callouts print.css keeps whole (`break-inside: avoid`:
 * the rule boxes and the mnemonics); one it lets run over a page edge is not
 * this module's business.
 *
 * - "count": how many boxes the page has. Changes nothing.
 * - "tag": split the boxes the plan names, then give every box's chain, the
 *   element before it, each first part and each "(continued)" part an id and
 *   a hidden link (a display:none list outside `.doc`, so it moves nothing).
 *   The runs of pages in `hide` are taken out of the print altogether.
 * - "clean": split the boxes the plan names, and nothing else: the page that
 *   prints.
 * - "units": after "tag", let the named boxes split freely and tag their
 *   parts.
 */
type PageArg = { op: "count" | "tag" | "clean" | "units"; plan: [number, number][]; loose?: number[]; hide?: number[] };

function boxGapsInPage(arg: PageArg): unknown {
  const SELECTOR = ".doc .rule, .doc .example, .doc .trap, .doc .tip, .doc .mnem";
  const PX_TO_PT = 0.75;
  const boxes = Array.from(document.querySelectorAll<HTMLElement>(SELECTOR)).filter(
    (el) =>
      !el.closest(".compact-sheet") &&
      !el.hasAttribute("data-box-continued") &&
      !el.parentElement?.closest(SELECTOR) &&
      getComputedStyle(el).breakInside === "avoid",
  );
  if (arg.op === "count") return boxes.length;

  const isLabel = (el: Element | null) => !!el && (el.matches(".label") || el.matches(".ex-no"));

  /**
   * A box's parts, in order: each child, except a list, whose rows are parts
   * of their own. The label (and a mnemonic's word under it) come first;
   * `firstContent` is the first part after them.
   */
  const unitsOf = (box: HTMLElement) => {
    const units: { el: HTMLElement; list: HTMLElement | null }[] = [];
    for (const child of Array.from(box.children) as HTMLElement[]) {
      if ((child.tagName === "UL" || child.tagName === "OL") && child.children.length > 1) {
        for (const li of Array.from(child.children) as HTMLElement[]) units.push({ el: li, list: child });
      } else units.push({ el: child, list: null });
    }
    let firstContent = 0;
    while (firstContent < units.length && (isLabel(units[firstContent].el) || units[firstContent].el.matches(".mnem-word")))
      firstContent++;
    return { units, firstContent };
  };

  /** What the cut rule needs to know about each part (see PartInfo). */
  const describe = (box: HTMLElement) => {
    const { units, firstContent } = unitsOf(box);
    const lists: HTMLElement[] = [];
    const squeeze = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
    const parts = units.map(({ el, list }) => {
      const text = squeeze(el.textContent);
      const only = el.children.length === 1 ? el.children[0] : null;
      if (list && !lists.includes(list)) lists.push(list);
      return {
        kind: list || el.tagName === "UL" || el.tagName === "OL" ? "row" : el.tagName === "P" ? "p" : "other",
        list: list ? lists.indexOf(list) : -1,
        listStart: !!list && el === list.firstElementChild,
        head: text.slice(0, 40),
        tail: text.slice(-40),
        holdsNext: getComputedStyle(el).breakAfter === "avoid",
        subHeading: el.tagName === "P" && !!text && only?.tagName === "STRONG" && squeeze(only.textContent) === text,
      };
    });
    return { firstContent, parts };
  };

  const split = (box: HTMLElement, at: number) => {
    const { units } = unitsOf(box);
    const u = units[at];
    if (!u) throw new Error(`box-gaps: box has no part ${at}`);
    const cont = box.cloneNode(false) as HTMLElement;
    cont.removeAttribute("id");
    cont.setAttribute("data-box-continued", "");
    // The label: the box's own label (or example number) again, in its own
    // style, with "(continued)" after it; a rule box with no label gets the
    // label style with "(continued)" alone.
    const own = box.firstElementChild;
    const label = isLabel(own) ? (own!.cloneNode(true) as HTMLElement) : document.createElement("p");
    if (!isLabel(own)) label.className = "label";
    // A label that ends in a full stop or colon loses it first, so it reads
    // "...APPOINTMENTS (CONTINUED)", not "...APPOINTMENTS. (CONTINUED)".
    const words = (label.textContent ?? "").trim().replace(/\s*[.:]+$/, "");
    // A no-break space, so "(continued)" never wraps onto a line alone.
    label.textContent = words ? `${words}\u00a0(continued)` : "(continued)";
    label.style.breakAfter = "avoid";
    cont.appendChild(label);
    const rest: Element[] = [];
    if (u.list && u.el !== u.list.firstElementChild) {
      const tail = u.list.cloneNode(false) as HTMLElement;
      if (u.list.tagName === "OL") {
        const start = Number(u.list.getAttribute("start") ?? "1");
        tail.setAttribute("start", String(start + Array.from(u.list.children).indexOf(u.el)));
      }
      for (let li: Element | null = u.el; li; ) {
        const next: Element | null = li.nextElementSibling;
        tail.appendChild(li);
        li = next;
      }
      rest.push(tail);
      for (let s = u.list.nextElementSibling; s; s = s.nextElementSibling) rest.push(s);
    } else {
      for (let s: Element | null = u.list ?? u.el; s; s = s.nextElementSibling) rest.push(s);
    }
    for (const el of rest) cont.appendChild(el);
    cont.style.breakBefore = "page";
    cont.style.marginTop = "0";
    box.after(cont);
    return cont;
  };

  // Each box's parts as they are before any split (only "tag" needs them).
  const before = arg.op === "tag" ? boxes.map(describe) : [];
  const conts = new Map<number, HTMLElement>();
  for (const [i, at] of arg.plan) conts.set(i, split(boxes[i], at));
  if (arg.op === "clean") return conts.size;

  let links = document.querySelector<HTMLElement>("[data-box-gaps-links]");
  if (!links) {
    links = document.createElement("div");
    links.setAttribute("data-box-gaps-links", "");
    links.style.display = "none";
    document.body.appendChild(links);
  }
  const target = (el: HTMLElement, id: string) => {
    if (!el.id) el.id = id;
    const a = document.createElement("a");
    a.href = `#${el.id}`;
    links!.appendChild(a);
    return el.id;
  };

  if (arg.op === "units") {
    const out: UnitInfo[] = [];
    for (const i of arg.loose ?? []) {
      const box = boxes[i];
      box.style.breakInside = "auto";
      const { units, firstContent } = unitsOf(box);
      const style = getComputedStyle(box);
      out.push({
        i,
        ids: units.map((u, j) => target(u.el, `box-gaps-u${i}-${j}`)),
        heights: units.map((u) => u.el.getBoundingClientRect().height * PX_TO_PT),
        marginsBelow: units.map((u) => parseFloat(getComputedStyle(u.el).marginBottom) * PX_TO_PT),
        parts: describe(box).parts as PartInfo[],
        firstContent,
        padBottom: (parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth)) * PX_TO_PT,
      });
    }
    return out;
  }

  // "tag"
  // Whether an element's own box shows where it ends (a tinted panel, a
  // rule under it), rather than only its text.
  const drawnBottom = (el: HTMLElement) => {
    const st = getComputedStyle(el);
    return parseFloat(st.borderBottomWidth) > 0 || !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(st.backgroundColor);
  };
  const sections = Array.from(document.querySelectorAll(".pdf-page-break"));
  const infos = boxes.map((box, i): BoxInfo => {
    // The chain: walk back over everything held to what follows it
    // (headings, lead-in lines, group labels), climbing out of a wrapper
    // that the chain starts, but never out of a run that starts a page.
    let start: HTMLElement = box;
    for (;;) {
      const prev = start.previousElementSibling as HTMLElement | null;
      if (prev) {
        if (getComputedStyle(prev).breakAfter !== "avoid") break;
        start = prev;
        continue;
      }
      const parent = start.parentElement;
      if (!parent || parent.matches(".doc, .pdf-page-break")) break;
      start = parent;
    }
    const forced = ["page", "left", "right", "recto", "verso"].includes(getComputedStyle(start).breakBefore);
    const prev = start.previousElementSibling as HTMLElement | null;
    const runStart = start.closest(".pdf-page-break");
    const cont = conts.get(i) ?? null;
    const own = box.firstElementChild;
    const squeeze = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
    return {
      i,
      label: isLabel(own) ? squeeze(own!.textContent) : squeeze(box.textContent).slice(0, 60),
      section: runStart ? sections.indexOf(runStart) : -1,
      hasBefore: !!prev && !forced,
      chainId: target(start, `box-gaps-c${i}`),
      prevId: prev ? target(prev, `box-gaps-p${i}`) : null,
      prevHeight: prev ? prev.getBoundingClientRect().height * PX_TO_PT : 0,
      prevDrawn: !!prev && drawnBottom(prev),
      boxId: target(box, `box-gaps-b${i}`),
      contId: cont ? target(cont, `box-gaps-k${i}`) : null,
      at: arg.plan.find(([j]) => j === i)?.[1] ?? null,
      firstContent: before[i].firstContent,
      parts: before[i].parts as PartInfo[],
    };
  });
  for (const s of arg.hide ?? []) (sections[s] as HTMLElement).style.display = "none";
  return infos;
}

/**
 * Whether a box was pushed to the top of a page, leaving the page before it
 * blank below its content, and how blank: the page before (1-based, in the
 * test print, which is the page number printed at its foot) and the share
 * of its body left blank. Null when the box was not pushed: it does not
 * start a page, or a forced new page comes before it.
 */
function gapBefore(b: BoxInfo, m: Measured, bodyHeight: number): { page: number; blank: number } | null {
  if (!b.hasBefore) return null;
  const chain = m.dests.get(b.chainId);
  if (!chain || chain.page < 2 || chain.top > TOP_TOLERANCE) return null;
  const before = chain.page - 1;
  // Where that page's content ends: its last line of text, or the bottom
  // edge of the element before the chain when that edge is drawn (a rule
  // box's tinted panel ends below its last line).
  let end = m.lastTextBottom(before);
  const prev = b.prevId ? m.dests.get(b.prevId) : undefined;
  if (prev && b.prevDrawn && prev.page === before) end = Math.max(end, prev.top + b.prevHeight);
  return { page: before, blank: (bodyHeight - end) / bodyHeight };
}

/** The warning for a box kept whole although it leaves a hole in the page before it (fix round 2, 27 Oct). */
export function keptWholeWarning(label: string, gap: { page: number; blank: number }): string {
  return (
    `box-gaps WARNING: the box "${label}" stays whole, but page ${gap.page} before it (the number at the ` +
    `page's foot) is ${(gap.blank * 100).toFixed(1)}% blank, more than half. No allowed place to cut it was ` +
    `found: the cut rule never cuts inside a sentence, inside a list that is one sentence, or right after a ` +
    `sub-heading or lead-in line. Look at the box's text.`
  );
}

/** A box kept whole is worth a warning when the page before it is more than half blank. */
const WARN_BLANK_SHARE = 0.5;

/**
 * Split the boxes that would leave too much of a page blank, and leave the
 * page ready to print. `prepare` loads the page afresh (the HTML, the fonts,
 * the keep-together steps); `measure` prints the page as it stands and reads
 * the print back. `bodyHeight` is the height of a page's body in points.
 * Returns the splits made: each box by its place among the page's boxes, and
 * the part the "(continued)" half starts with. `memo`, when given, is where
 * the decisions start from and where they are left.
 *
 * `warn` hears about every box that should split but stays whole because it
 * has no allowed place to cut and leaves the page before it more than half
 * blank (`keptWholeWarning`; fix round 2, 27 Oct). A warning, not a stop: a
 * box of one long paragraph really cannot split, and the build should still
 * finish; the warning says which box to look at.
 */
export async function splitBoxesAcrossGaps(
  page: Page,
  opts: {
    prepare: () => Promise<void>;
    measure: () => Promise<Measured>;
    bodyHeight: number;
    warn?: (message: string) => void;
    progress?: (message: string) => void;
    memo?: SplitMemo;
  },
): Promise<BoxSplit[]> {
  // Playwright sends a function's own source to the browser; tsx's build
  // wraps inner functions in a `__name` helper that only exists in Node.
  const shim = () => page.evaluate("globalThis.__name = globalThis.__name || ((f) => f)");
  await shim();
  const count = (await page.evaluate<unknown, PageArg>(boxGapsInPage, { op: "count", plan: [] })) as number;
  if (!count) return [];

  /** `whole`: boxes that would split but have no allowed cut (or none that holds). */
  const { plan, whole } = opts.memo ?? { plan: new Map<number, number>(), whole: new Set<number>() };
  const planList = () => [...plan].sort((a, b) => a[0] - b[0]);
  /** Runs of pages with nothing left to do, out of the test prints until the last round. */
  const hidden = new Set<number>();
  const tag = async () => {
    await opts.prepare();
    await shim();
    const all = (await page.evaluate<unknown, PageArg>(boxGapsInPage, {
      op: "tag",
      plan: planList(),
      hide: [...hidden],
    })) as BoxInfo[];
    return all.filter((b) => !hidden.has(b.section));
  };
  /** Forget every decision after box `i` in the same run: what follows it is about to move. */
  const forgetAfter = (boxes: BoxInfo[], b: BoxInfo) => {
    for (const o of boxes)
      if (o.section === b.section && o.i > b.i) {
        plan.delete(o.i);
        whole.delete(o.i);
      }
  };

  let settled = false;
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const boxes = await tag();
    const m = await opts.measure();
    checkMeasured(boxes, m);
    /** The runs of pages this round changed. */
    const busy = new Set<number>();

    // The splits already made: the first half stayed where the box was
    // pushed from (its chain no longer starts a page), and the "(continued)"
    // half starts the very next page.
    for (const b of boxes) {
      if (busy.has(b.section) || b.at === null || !b.contId) continue;
      const chain = m.dests.get(b.chainId);
      const first = m.dests.get(b.boxId);
      const cont = m.dests.get(b.contId);
      if (chain && first && cont && chain.top > TOP_TOLERANCE && cont.page === first.page + 1 && cont.top <= TOP_TOLERANCE)
        continue;
      // Move the cut to the allowed place before it (never into a sentence
      // or after a lead-in), or keep the box whole when there is none.
      const ok = allowedCuts(b.parts, b.firstContent);
      let earlier = b.at - 1;
      while (earlier >= b.firstContent + 1 && !ok[earlier]) earlier--;
      plan.delete(b.i);
      if (earlier >= b.firstContent + 1) plan.set(b.i, earlier);
      else whole.add(b.i);
      forgetAfter(boxes, b);
      busy.add(b.section);
    }

    // New boxes to split: the first one in each run of pages.
    const loose: BoxInfo[] = [];
    for (const b of boxes) {
      if (busy.has(b.section) || plan.has(b.i) || whole.has(b.i)) continue;
      const gap = gapBefore(b, m, opts.bodyHeight);
      if (!gap || gap.blank <= MAX_BLANK_SHARE) continue;
      loose.push(b);
      busy.add(b.section);
    }

    if (loose.length) {
      await tag();
      const units = (await page.evaluate<unknown, PageArg>(boxGapsInPage, {
        op: "units",
        // The page already carries the plan's splits, from tag().
        plan: [],
        loose: loose.map((b) => b.i),
      })) as UnitInfo[];
      const probe = await opts.measure();
      for (const u of units) {
        const pos = u.ids.map((id) => probe.dests.get(id));
        if (!pos[0])
          throw new Error(`box-gaps: the test print has no position for the first part of box ${u.i} (${u.ids[0]})`);
        const at = chooseCut({ ...u, pos }, opts.bodyHeight);
        const b = loose.find((l) => l.i === u.i)!;
        if (at !== null) plan.set(u.i, at);
        else whole.add(u.i);
        forgetAfter(boxes, b);
      }
    }

    opts.progress?.(`fitting rule boxes, round ${round}: ${plan.size} split, ${busy.size} run(s) of pages still moving`);
    if (busy.size) {
      for (const b of boxes) if (b.section >= 0 && !busy.has(b.section)) hidden.add(b.section);
      continue;
    }
    if (hidden.size) {
      // Every run is settled on its own: once more, all together.
      hidden.clear();
      continue;
    }
    settled = true;
    // The settled print: a box kept whole that still leaves the page
    // before it more than half blank breaks the owner's rule; say so.
    for (const b of boxes) {
      if (!whole.has(b.i)) continue;
      const gap = gapBefore(b, m, opts.bodyHeight);
      if (gap && gap.blank > WARN_BLANK_SHARE) (opts.warn ?? console.warn)(keptWholeWarning(b.label, gap));
    }
    break;
  }
  if (!settled) throw new Error(`box-gaps: the box splits were still changing after ${MAX_ROUNDS} rounds`);

  // The page that prints: fresh, with the splits and nothing else.
  await opts.prepare();
  await shim();
  await page.evaluate<unknown, PageArg>(boxGapsInPage, { op: "clean", plan: planList() });
  return planList().map(([box, at]) => ({ box, at }));
}
