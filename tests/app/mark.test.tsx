/**
 * One mark everywhere (December audit, report 07, item 11): a drawn ring in a
 * square, the same drawing on the site icon, on the pages and on the PDF
 * covers. It was a letter O in the device's own font on the web, and a ring in
 * the PDFs.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { Mark } from "@/components/site/Mark";
import { courseCounts } from "@/lib/content/facts";

/** The ring's shape, whatever colours it is drawn in. */
function ring(svg: string): Record<string, string> {
  const el = /<ellipse\b[^>]*>/.exec(svg)![0];
  return Object.fromEntries(
    ["cx", "cy", "rx", "ry", "stroke-width"].map((a) => [a, new RegExp(`\\b${a}="([^"]+)"`).exec(el)![1]]),
  );
}

const icon = readFileSync("src/app/icon.svg", "utf8");

describe("the mark", () => {
  it("is a drawn ring in the site's black, with no letter in it", () => {
    expect(icon).not.toContain("<text");
    expect(icon).toContain('<rect width="64" height="64" fill="#111111"/>');
    expect(icon).toContain('viewBox="0 0 64 64"');
  });

  it("is the same drawing on the pages and on the PDF covers", () => {
    expect(ring(renderToStaticMarkup(<Mark size={16} />))).toEqual(ring(icon));
    expect(ring(readFileSync("scripts/pdf/assets/logo.svg", "utf8"))).toEqual(ring(icon));
  });

  it("stands for the site on the folded side rail, in place of a typed O", () => {
    const src = readFileSync("src/components/shell/Sidebar.tsx", "utf8");
    expect(src).toContain("<Mark size={16}");
    expect(src).not.toMatch(/>\s*O\s*</);
  });

  it("is served as pictures of the sizes a browser asks for", () => {
    const size = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];
    expect(size(readFileSync("src/app/icon.png"))).toEqual([512, 512]);
    expect(size(readFileSync("src/app/apple-icon.png"))).toEqual([180, 180]);
    const ico = readFileSync("src/app/favicon.ico");
    expect(ico.readUInt16LE(4)).toBe(3);
    expect([0, 1, 2].map((i) => ico.readUInt8(6 + 16 * i))).toEqual([16, 32, 48]);
    // And each entry points at a whole PNG of that size, with the see-through
    // channel (type 6) without which Next's build stops on the file.
    for (const i of [0, 1, 2]) {
      const at = ico.readUInt32LE(6 + 16 * i + 12);
      expect(size(ico.subarray(at))).toEqual([[16, 16], [32, 32], [48, 48]][i]);
      expect(ico.readUInt8(at + 25)).toBe(6);
    }
  });
});

/**
 * The link preview (item 1). A picture cannot count, so the words saved beside
 * it by the same run are held to the course's own numbers: when this fails,
 * the picture is out of date too, and `scripts/make-icons.ts` redraws both.
 */
describe("the link preview", () => {
  it("is a 1200 by 630 picture, light enough for a chat app", () => {
    const png = readFileSync("src/app/opengraph-image.png");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(png.length).toBeLessThan(200_000);
  });

  it("carries the course's own three numbers", () => {
    const { chapters, questions, exams } = courseCounts("mpre");
    expect(readFileSync("src/app/opengraph-image.alt.txt", "utf8").trim()).toBe(
      "Open Bar Prep: free MPRE course. No account to start. Nothing to buy. " +
        `${chapters} chapters, ${questions} practice questions, ${exams} timed exams.`,
    );
  });
});
