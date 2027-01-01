/**
 * The one place the printed set's brand lives: its four colours, the house
 * name, the footer line, and the path to the logo mark.
 *
 * Everything the owner is likely to swap later is a single constant or a
 * single file:
 *
 *   the logo        scripts/pdf/assets/logo.svg  (replace the file, nothing else)
 *   the licence     src/lib/licence.ts, shared with the site: "Free to share,
 *                   not for sale", the licence's short name, and "Not
 *                   affiliated with NCBE or the ABA."
 *   the footer line SITE_LINE, below (the address, then the licence's line)
 *   the colours     ACCENT, ACCENT_TINT, MARK and MARK_DEEP, below. They are
 *                   the site's own (src/app/styles/tokens.css: --ink,
 *                   --sig-tint, --sig, --sig-deep), and tests/pdf/brand.test.ts
 *                   fails if the two ever differ. The five diagrams
 *                   (public/diagrams/mpre) are drawn in the same values.
 *
 * print.css never hard codes these. It uses var(--accent), var(--accent-tint),
 * var(--mark) and var(--mark-deep), and `brandCss()` below injects their
 * values into every document layout.tsx builds.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { FREE_TO_SHARE, LICENCE_NAME, NOT_AFFILIATED } from "../../src/lib/licence";

/** The site's black. Headings, labels, rules, the cover's stripe and the logo. */
export const ACCENT = "#111111";

/** The site's pale amber. Panel fills. */
export const ACCENT_TINT = "#FBF3E4";

/**
 * Amber, on the marks the owner chose (24 Dec 2026, "Amber marks"): this
 * file's number on the cover, the chapter number, section numbers, the trap.
 * MARK is 3.18:1 on white, so it is for bars and very large numerals only;
 * MARK_DEEP is 4.86:1, for small type. On ACCENT_TINT even MARK_DEEP is
 * 4.41:1, under the 4.5:1 small type needs, so words in a pale box are black.
 */
export const MARK = "#C2841A";
export const MARK_DEEP = "#9A6710";

/** Reversed out of the accent band on the one-sheet, and the logo's counter. */
export const PAPER = "#FFFFFF";

/** The house. Printed beside the logo mark on every cover. */
export const HOUSE = "Open Bar Prep";

/** The line at the foot of every cover and every page. */
export const SITE_LINE = `openbarprep.com · ${FREE_TO_SHARE}`;

/** The cover's other line, printed after the edition: the licence, and who we are not. */
export const LICENCE_LINE = `${LICENCE_NAME}, except quoted ABA text. ${NOT_AFFILIATED}`;

/**
 * The one line under the illustration. It says what the whole set is, not
 * what this one product is; the product's own description prints above the
 * illustration, from FACTS.json.
 */
export const TAGLINE = "A free MPRE course.";

/** The square O mark. Replace this file to rebrand; nothing reads inside it. */
export const LOGO_SVG_PATH = path.join(__dirname, "assets", "logo.svg");

/**
 * The four cover illustrations. B, the keystone arch, is the owner's pick and
 * the cover every one of the ten products prints. The other three stay in the
 * repo so a later round can try them again through the --cover flag; nothing
 * but that flag reaches them.
 */
export type CoverKey = "A" | "B" | "C" | "D";
export const COVER_KEYS: CoverKey[] = ["A", "B", "C", "D"];

/** The one that prints. */
export const DEFAULT_COVER: CoverKey = "B";

export function isCoverKey(s: string): s is CoverKey {
  return (COVER_KEYS as string[]).includes(s);
}

/** One line each, for the build log and the preview contact sheet. */
export const COVER_NAMES: Record<CoverKey, string> = {
  A: "The lantern",
  B: "The keystone arch",
  C: "The compass rose",
  D: "The ribbon through pages",
};

function readSvg(file: string): string {
  return readFileSync(file, "utf8").trim();
}

export function logoSvg(): string {
  return readSvg(LOGO_SVG_PATH);
}

export function coverArtSvg(key: CoverKey): string {
  return readSvg(path.join(__dirname, "assets", `cover-${key}.svg`));
}

/**
 * The :root block every printed document carries. It is emitted after
 * print.css so these win over anything the stylesheet declares, which is
 * what lets print.css stay a plain file with no build step of its own.
 */
export function brandCss(): string {
  return `:root {
  --accent: ${ACCENT};
  --accent-tint: ${ACCENT_TINT};
  --mark: ${MARK};
  --mark-deep: ${MARK_DEEP};
}`;
}
