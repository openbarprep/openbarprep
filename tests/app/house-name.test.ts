import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * The old name stays off every page (Stage 6, the rename to Open Bar Prep).
 *
 * The site was "Open Bar Review" until October 2026. The name was typed into
 * about twenty files, and a rename that misses one leaves a page that calls
 * itself something else (F1-06 in the October audit). So this reads every
 * text file a visitor's page or download is drawn from: the site code in
 * `src/`, the served files in `public/`, the course text in `courses/mpre/`
 * (not `compiled/`, which is built from it, and not `files/`, the PDFs), and
 * the build scripts in `scripts/`, which print the PDF covers, the Word book
 * and the share picture.
 *
 * Comments are read too. A comment is not served, but it is where the next
 * copy of the name comes from, and reading everything keeps this test short.
 *
 * Before the search, every way of writing a space between two words counts
 * as one space: a line break in the file, a `<br />` (the sidebar once printed
 * the name as "Open Bar", a line break, then "Review": F1-09), JSX's `{" "}`
 * or `{' '}`, and a non-breaking space, whether typed as the character, as
 * `&nbsp;` (or `&#160;`, `&#xa0;`), or as an escape in a string (` `,
 * `\xa0`, `\u{a0}`). Each of these shows a reader the old name on the page
 * (check round 1 of Stage 6, finding 2). Case is ignored, because a style can
 * print a word in capitals.
 *
 * No line is allowed. About carried "Formerly Open Bar Review." until 24 Dec
 * 2026; it is gone. The book PDF still prints it until the next rebuild.
 * Technical names that keep the old spelling (the worker, the About file's
 * own name, cookie names) have no spaces in them and are not matched.
 */

const ROOTS = ["src", "public", "courses/mpre", "scripts"];
const SKIP = new Set(["courses/mpre/compiled", "courses/mpre/files"]);
const TEXT = /\.(tsx?|jsx?|mjs|css|md|ya?ml|json|txt|svg|html|py)$|^_headers$/;

/** Every text file under a directory, recursively, minus the skipped ones. */
function walk(dir: string): string[] {
  if (SKIP.has(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return walk(path);
    return TEXT.test(e.name) ? [path] : [];
  });
}

/** A non-breaking space written as an HTML entity or as a string escape. */
const NBSP = /&nbsp;|&#0*160;|&#x0*a0;|\\u00a0|\\xa0|\\u\{0*a0\}/gi;
/** JSX's way of keeping a space at a line end: `{" "}`, `{' '}` or `{` `}`. */
const JSX_SPACE = /\{\s*(["'`])\s+\1\s*\}/g;

/** The text with every way of writing a space read as one space. */
function flat(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, " ")
    .replace(NBSP, " ")
    .replace(JSX_SPACE, " ")
    .replace(/\s+/g, " ");
}

const OLD = /open bar review/gi;

/** Each file's count of the old name. */
function hits(): { file: string; count: number }[] {
  return ROOTS.flatMap(walk)
    .map((file) => ({
      file,
      count: (flat(readFileSync(file, "utf8")).match(OLD) ?? []).length,
    }))
    .filter((h) => h.count > 0);
}

describe("the old name", () => {
  it("finds the files it reads", () => {
    const files = ROOTS.flatMap(walk);
    expect(files).toContain("src/app/layout.tsx");
    expect(files).toContain("courses/mpre/manifest.yaml");
    expect(files).toContain("courses/mpre/products/31-about-open-bar-review.md");
    expect(files).toContain("scripts/pdf/brand.ts");
    expect(files).toContain("scripts/build-pdfs.ts");
    expect(files).toContain("scripts/make-icons.ts");
    expect(files.some((f) => f.startsWith("courses/mpre/compiled/"))).toBe(false);
  });

  // The four the round 1 checker wrote that the first version missed, and
  // the ones it already caught. Each must still read as the old name.
  it("reads a space however it is written", () => {
    for (const text of [
      "<p>Open Bar&nbsp;Review</p>",
      "<p>Open Bar&#160;Review</p>",
      '<p>Open Bar{" "}Review</p>',
      "<p>Open Bar{' '}\n  Review</p>",
      '"Open\\u00a0Bar Review"',
      "'Open Bar\\xa0Review'",
      "Open Bar Review",
      "Open Bar<br />Review",
      'HOUSE = "OPEN BAR REVIEW"',
    ]) {
      expect(flat(text).match(OLD), text).toHaveLength(1);
    }
    expect(flat("31-about-open-bar-review.md __openbarreviewDb").match(OLD)).toBeNull();
  });

  it("is in no text a visitor is shown", () => {
    expect(hits()).toEqual([]);
  });
});
