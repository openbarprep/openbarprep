/**
 * Page shell: the cover, the contents page, and the HTML document wrapper
 * that print.css and Playwright print. Every product is one self-contained
 * HTML string -- no external requests -- built from these pieces plus the
 * per-product body HTML from chapter.tsx / markdown-blocks.tsx / questions.tsx.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEFAULT_COVER,
  HOUSE,
  LICENCE_LINE,
  SITE_LINE,
  TAGLINE,
  brandCss,
  coverArtSvg,
  logoSvg,
  type CoverKey,
} from "./brand";
import { fontFaceCss } from "./fonts";

// First, so print.css's font stacks find them: the three typefaces, from the
// font files in scripts/pdf/assets/fonts/ (see fonts.ts).
const FONT_CSS = fontFaceCss();
const PRINT_CSS = readFileSync(path.join(__dirname, "print.css"), "utf8");
// Last, after the stylesheet, so the brand values win over anything
// print.css declares and the colour lives in exactly one place (brand.ts).
const BRAND_CSS = brandCss();

// The language Chromium saves into the PDF (from <html lang>) for screen
// readers and for the reader's own "document properties".
export function htmlDocument(title: string, bodyHtml: string, extraCss = "", docClass = "doc"): string {
  return `<!doctype html>
<html lang="en-US">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>${FONT_CSS}</style>
<style>${PRINT_CSS}</style>
<style>${BRAND_CSS}</style>
${extraCss ? `<style>${extraCss}</style>` : ""}
</head>
<body>
<div class="${docClass}">
${bodyHtml}
</div>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** One product in the set, as the cover's foot lists it: "01 Book". */
export type SetItem = { n: number; name: string };

/** "1" to "01": the set number as the covers and the file names print it. */
function setNo(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * The cover (cover B, the owner's pick, 5 Nov 2026).
 *
 * A full-height black stripe runs down the left edge with the house and
 * the course name reading bottom to top. Beside it, reading down: the O mark
 * and the house name, with this product's set number very large in
 * amber at the top right; the course title big; the product and what is in
 * it; the illustration, large and cut off by the right edge; the tagline;
 * then the foot -- the whole set as a numbered list with this product picked
 * out, the edition, and the site line.
 *
 * The page has no margin (print.css's `@page cover`), so the stripe and the
 * illustration run to the paper's edge; every body page keeps its margins.
 *
 * `cover` picks which of the four illustrations prints (the keystone arch by
 * default; see scripts/pdf/assets/cover-*.svg and --cover on build-pdfs.ts).
 * Both the logo and the illustration are inlined as SVG source rather than
 * linked, because every printed document here has to be one self-contained
 * HTML string with no external requests.
 */
export function coverHtml(opts: {
  /** This product's place in the set, 1 to 10 (FACTS.json `n`). */
  n: number;
  course: string;
  product: string;
  /**
   * How much is in this product, in two or three words ("24 chapters",
   * "400 in 8 rounds"). Empty for the products that are one short document
   * and have nothing to count, whose cover then prints the name on its own.
   */
  tally: string;
  edition: string;
  /** All ten products in order, for the list at the foot. */
  set: SetItem[];
  cover?: CoverKey;
}): string {
  return renderToStaticMarkup(
    <section className="cover">
      <div className="spine">
        <span>
          {HOUSE} &middot; {opts.course}
        </span>
      </div>
      <div className="cover-body">
        <div className="mark">
          <span className="logo" dangerouslySetInnerHTML={{ __html: logoSvg() }} />
          <p className="house">{HOUSE}</p>
        </div>
        <p className="set-no" aria-hidden="true">
          {setNo(opts.n)}
        </p>
        <p className="course">{opts.course}</p>
        <p className="product">
          {opts.product}
          {opts.tally ? ` \u00b7 ${opts.tally}` : ""}
        </p>
        <div className="art" dangerouslySetInnerHTML={{ __html: coverArtSvg(opts.cover ?? DEFAULT_COVER) }} />
        <p className="tagline">{TAGLINE}</p>
        <div className="foot">
          <p className="set-label">The set</p>
          <ol className="set-list">
            {opts.set.map((p) => (
              <li className={p.n === opts.n ? "this" : undefined} key={p.n}>
                <b>{setNo(p.n)}</b> {p.name}
              </li>
            ))}
          </ol>
          <p className="edition">{opts.edition} &middot; {LICENCE_LINE}</p>
          <p className="siteline">{SITE_LINE}</p>
        </div>
      </div>
    </section>,
  );
}

/** `href` (an in-document "#id") makes the whole row a link to that heading. */
export type TocEntry = { label: string; page: number | string; indent?: 0 | 1; href?: string };

/** The id on the contents page's own heading: its bookmark (see toc.ts). */
export const CONTENTS_ANCHOR = "contents";

/**
 * The contents page. `breakBefore` off lets it follow a short title page on
 * the same sheet instead of leaving that title alone on a page of its own.
 */
export function tocHtml(title: string, entries: TocEntry[], breakBefore = true): string {
  return renderToStaticMarkup(
    <section className={breakBefore ? "toc pdf-page-break" : "toc"}>
      <h1 id={CONTENTS_ANCHOR}>{title}</h1>
      <ul className="toc-list">
        {entries.map((e, i) => (
          <li className={`toc-row${e.indent ? " indent-1" : ""}`} key={i}>
            {e.href ? (
              <a className="toc-link" href={e.href}>
                <TocCells entry={e} />
              </a>
            ) : (
              <TocCells entry={e} />
            )}
          </li>
        ))}
      </ul>
    </section>,
  );
}

function TocCells({ entry }: { entry: TocEntry }) {
  return (
    <>
      <span className="t-label">{entry.label}</span>
      <span className="t-leader" />
      <span className="t-page">{entry.page}</span>
    </>
  );
}

/**
 * A run of pages: `bodyHtml` starting a page of its own. `head` is what the
 * running header says on its pages ("Book · Chapter 2 · ..."); without one
 * they carry the product's name (see running-heads.ts).
 */
export function pageBreak(bodyHtml: string, head?: string): string {
  return `<div class="pdf-page-break"${head ? ` data-head="${escapeHtml(head)}"` : ""}>${bodyHtml}</div>`;
}
