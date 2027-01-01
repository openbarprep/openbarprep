/**
 * The running header and footer, printed by the page itself.
 *
 * Chromium's own header and footer templates say the same words on every page
 * of a document, so the header could only ever say "book". Printing each
 * chapter as a document of its own fixed that and broke the page numbers,
 * which then started again at 1 in every chapter (tried and reverted in the
 * pre-beta review). CSS page-margin boxes do both: every run of pages that
 * carries a `data-head` (see `pageBreak` in layout.tsx) becomes a named page
 * with its own header words, inside one document whose page counter runs
 * straight through.
 *
 * Top left the house and the course, top right where you are; at the foot the
 * site line, and the page number on the centre of the page.
 */

import { ACCENT, ACCENT_TINT, SITE_LINE } from "./brand";
import { FONT_DISPLAY } from "./fonts";

export type HeaderFooter = {
  left: string;
  right: string;
  /** The space between the header or footer and the body, in points. Less on the one-sheet, whose margins are half as deep. */
  gap?: number;
};

const GAP = 15;

/**
 * A CSS string literal. The header is one line, so a title's non-breaking
 * hyphen (typography.ts) goes back to a plain one: the display face has no
 * glyph for it, and Chromium would reach for a font of the machine's.
 */
function cssString(s: string): string {
  return `"${s.replace(/\u2011/g, "-").replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\s+/g, " ")}"`;
}

function unescapeAttr(s: string): string {
  return s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

const TYPE = `font-family: "${FONT_DISPLAY}"; font-size: 6.5pt; line-height: 1.2; font-weight: 400;`;

// The two header boxes meet, so their bottom edges read as one hairline.
function headBox(side: "left" | "right", words: string, gap: number): string {
  const width = side === "left" ? "36%" : "64%";
  const colour = side === "left" ? ACCENT : "#666666";
  return (
    `@top-${side} { content: ${cssString(words)}; ${TYPE} color: ${colour}; width: ${width}; text-align: ${side}; ` +
    `vertical-align: bottom; padding-bottom: 3pt; margin-bottom: ${gap}pt; border-bottom: .75pt solid ${ACCENT_TINT}; }`
  );
}

/**
 * The document with its header and footer in it: a `<style>` for the default
 * page and one named page per different `data-head`, and that name on each
 * element that carries one.
 */
export function withRunningHeads(html: string, hf: HeaderFooter): string {
  const gap = hf.gap ?? GAP;
  const names = new Map<string, string>();
  const body = html.replace(/ data-head="([^"]*)"/g, (_all, head: string) => {
    const words = unescapeAttr(head);
    if (!names.has(words)) names.set(words, `run-${names.size + 1}`);
    return ` style="page: ${names.get(words)}"`;
  });
  const css = [
    `@page { ${headBox("left", hf.left, gap)} ${headBox("right", hf.right, gap)} ` +
      `@bottom-left { content: ${cssString(SITE_LINE)}; ${TYPE} color: ${ACCENT}; width: 40%; text-align: left; vertical-align: top; padding-top: ${gap}pt; } ` +
      `@bottom-center { content: counter(page); ${TYPE} color: #666666; width: 20%; text-align: center; vertical-align: top; padding-top: ${gap}pt; } ` +
      `@bottom-right { content: ""; width: 40%; } }`,
    ...[...names].map(([words, name]) => `@page ${name} { ${headBox("right", words, gap)} }`),
  ].join("\n");
  if (!body.includes("</head>")) throw new Error("withRunningHeads: the document has no </head>");
  return body.replace("</head>", () => `<style>${css}</style>\n</head>`);
}
