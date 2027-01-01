/**
 * The three typefaces the printed set uses, loaded from the font files in
 * scripts/pdf/assets/fonts/ (each with its OFL licence beside it), so the
 * PDFs come out the same on any machine that runs the build.
 *
 *   Charis SIL           body text (--font-body). The free cut of Charter's
 *                        design, so the book reads as it did when it was set
 *                        in the Mac's own Charter.
 *   Instrument Sans      headings, labels, box titles (--font-display).
 *   Bricolage Grotesque  the big titles: every h1 and the cover title, at
 *                        weight 800. The website's own display face.
 *
 * Until 5 Nov 2026 print.css pulled Charter and Helvetica Neue with local(),
 * which only a Mac has; on the Linux build server both fell back to DejaVu
 * Sans. The files now win everywhere: there is no local() line, so a font of
 * the same name installed on the machine is never used instead.
 *
 * Every file is a fixed-weight (static) cut, one per weight, from Google
 * Fonts under the same OFL licences. The first build used the families'
 * variable files (one file for every weight), and Chromium embedded those
 * as Type 3 fonts, which lost the word spaces in viewers ("Practicebank",
 * "1.1.1Admission"; 5 Nov 2026, fix round 1). A static file embeds as an
 * ordinary TrueType font.
 *
 * The faces are inlined as data: URIs because every printed document is one
 * self-contained HTML string loaded with page.setContent, which has no base
 * address to fetch a font file from. Chromium embeds only the glyphs a PDF
 * uses, so carrying the whole file in the HTML costs the PDF nothing.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

const FONT_DIR = path.join(__dirname, "assets", "fonts");

export const FONT_BODY = "Charis SIL";
export const FONT_DISPLAY = "Instrument Sans";
export const FONT_TITLE = "Bricolage Grotesque";

type Face = { family: string; file: string; weight: string; style: "normal" | "italic" };

/**
 * One line per file. print.css asks Instrument Sans for 400 and 700 and
 * Bricolage Grotesque for 800 only; 500 and 600 are here so a later rule
 * that asks for them gets the real cut. There is no Instrument Sans bold
 * italic: an <em> inside a bold heading or label would be a slanted 400
 * made heavier by Chromium (none in the set as of 5 Nov 2026).
 */
const FACES: Face[] = [
  { family: FONT_BODY, file: "CharisSIL-Regular.ttf", weight: "400", style: "normal" },
  { family: FONT_BODY, file: "CharisSIL-Italic.ttf", weight: "400", style: "italic" },
  { family: FONT_BODY, file: "CharisSIL-Bold.ttf", weight: "700", style: "normal" },
  { family: FONT_BODY, file: "CharisSIL-BoldItalic.ttf", weight: "700", style: "italic" },
  { family: FONT_DISPLAY, file: "InstrumentSans-Regular.ttf", weight: "400", style: "normal" },
  { family: FONT_DISPLAY, file: "InstrumentSans-Medium.ttf", weight: "500", style: "normal" },
  { family: FONT_DISPLAY, file: "InstrumentSans-SemiBold.ttf", weight: "600", style: "normal" },
  { family: FONT_DISPLAY, file: "InstrumentSans-Bold.ttf", weight: "700", style: "normal" },
  { family: FONT_DISPLAY, file: "InstrumentSans-Italic.ttf", weight: "400", style: "italic" },
  { family: FONT_TITLE, file: "BricolageGrotesque-ExtraBold.ttf", weight: "800", style: "normal" },
];

const dataUris = new Map<string, string>();

function dataUri(file: string): string {
  let uri = dataUris.get(file);
  if (!uri) {
    uri = `data:font/ttf;base64,${readFileSync(path.join(FONT_DIR, file)).toString("base64")}`;
    dataUris.set(file, uri);
  }
  return uri;
}

function faceCss(f: Face): string {
  return `@font-face {
  font-family: "${f.family}";
  src: url("${dataUri(f.file)}") format("truetype");
  font-weight: ${f.weight};
  font-style: ${f.style};
  font-display: block;
}`;
}

/**
 * Every @font-face rule, for the head of each printed document (layout.tsx
 * puts it in front of print.css). `only` narrows it to one family's upright
 * regular face, for the running header and footer, which Chromium prints in
 * their own small documents that see none of the page's CSS.
 */
export function fontFaceCss(only?: string): string {
  return FACES.filter((f) => !only || (f.family === only && f.style === "normal" && f.weight === "400"))
    .map(faceCss)
    .join("\n");
}
