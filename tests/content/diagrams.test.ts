import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Every diagram a chapter points at is a file that is really there.
 *
 * A chapter carries a drawing as one bare markdown line,
 * `![alt](/diagrams/mpre/name.svg)`. Two different things read that line and
 * neither of them fails loudly on a wrong path: the site renders an img whose
 * src 404s, and the PDF build inlines the file's contents and would throw
 * only once someone ran it. So the path is checked here, against the folder
 * Next serves static files from, before either of them gets that far.
 *
 * The src has to start with a slash as well. src/lib/content/markdown.tsx's
 * escapeNonLinks turns any bracket-and-parens pair whose target is not a real
 * destination back into plain text, so a relative src would print the markdown
 * source on the page instead of the drawing.
 */

const CHAPTER_DIR = "courses/mpre/chapters";
const DIAGRAM_DIR = "public/diagrams/mpre";

/** Every markdown image line in the chapters, with the file it came from. */
function imageLines(): { file: string; line: number; src: string; alt: string }[] {
  return readdirSync(CHAPTER_DIR)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .flatMap((file) =>
      readFileSync(join(CHAPTER_DIR, file), "utf8")
        .split("\n")
        .flatMap((text, i) => {
          if (!text.includes("![")) return [];
          const m = /^!\[([^\]]+)\]\(([^)]+)\)$/.exec(text.trim());
          expect(m, `${file}:${i + 1} is not a bare image line: ${text.slice(0, 60)}`).not.toBeNull();
          return [{ file, line: i + 1, src: m![2], alt: m![1] }];
        }),
    );
}

describe("chapter diagrams", () => {
  const images = imageLines();

  it("finds the image lines the chapters carry", () => {
    expect(images.length).toBeGreaterThan(0);
  });

  it("points every one at a file that exists under public/diagrams/mpre", () => {
    const missing = images
      .filter((img) => !existsSync(join("public", img.src)))
      .map((img) => `${img.file}:${img.line} ${img.src}`);
    expect(missing).toEqual([]);
  });

  it("gives every one a site path under /diagrams/mpre/ and an alt sentence", () => {
    for (const img of images) {
      expect(img.src, `${img.file}:${img.line}`).toMatch(/^\/diagrams\/mpre\/[a-z0-9-]+\.svg$/);
      expect(img.alt.length, `${img.file}:${img.line}`).toBeGreaterThan(20);
    }
  });

  it("leaves no drawing in the folder that no chapter uses", () => {
    const used = new Set(images.map((img) => img.src.split("/").pop()));
    const orphans = readdirSync(DIAGRAM_DIR)
      .filter((f) => f.endsWith(".svg"))
      .filter((f) => !used.has(f));
    expect(orphans).toEqual([]);
  });
});
