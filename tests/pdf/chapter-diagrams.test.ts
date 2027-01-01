/**
 * The chapter PDF swaps each diagram's site button for the SVG itself
 * (`inlineDiagrams` in `scripts/pdf/chapter.tsx`). Stage 1 of the October
 * fix plan put a "Tap / Click to enlarge" hint inside that button, and the
 * swap's pattern stopped matching: every chapter with a diagram threw
 * "a diagram image line was left unresolved" and the book could not be
 * built. No test rendered a chapter with a diagram, so nothing noticed.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { parseChapter, renderChapterHtml } from "../../scripts/pdf/chapter";

const CHAPTERS = path.join(__dirname, "../../courses/mpre/short/chapters");
const withDiagram: [string, number][] = [
  ["07-ch05.md", 5],
  ["08-ch06.md", 6],
  ["10-ch08.md", 8],
  ["11-ch09.md", 9],
  ["22-ch20.md", 20],
];

describe("renderChapterHtml, diagrams", () => {
  it.each(withDiagram)("%s prints its diagram inline, without the site's button or hint", (file, no) => {
    const md = readFileSync(path.join(CHAPTERS, file), "utf8");
    const html = renderChapterHtml(parseChapter(md, no));
    expect(html.match(/<figure class="diagram"><svg/g)).toHaveLength(1);
    expect(html).not.toContain("/diagrams/");
    expect(html).not.toContain("reader-img-btn");
    expect(html).not.toMatch(/to enlarge/i);
  });
});
