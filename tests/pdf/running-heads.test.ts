/** The running header names where a page is, with one page counter for the whole file. */

import { describe, it, expect } from "vitest";
import { SITE_LINE } from "../../scripts/pdf/brand";
import { htmlDocument, pageBreak } from "../../scripts/pdf/layout";
import { withRunningHeads } from "../../scripts/pdf/running-heads";

const hf = { left: "Open Bar Prep · The MPRE, Complete", right: "Book" };

describe("withRunningHeads", () => {
  const html = htmlDocument(
    "t",
    pageBreak("<p>letter</p>") +
      pageBreak("<h1>One</h1>", 'Book · Chapter 1 · A "real" title & more') +
      pageBreak("<h1>Two</h1>", "Book · Chapter 2 · Two") +
      pageBreak("<h1>Two again</h1>", "Book · Chapter 2 · Two"),
  );
  const out = withRunningHeads(html, hf);

  it("gives each different part its own named page, and the same words the same one", () => {
    expect(out).not.toContain("data-head");
    expect([...out.matchAll(/style="page: (run-\d)"/g)].map((m) => m[1])).toEqual(["run-1", "run-2", "run-2"]);
    expect(out).toMatch(/@page run-2 \{ @top-right \{ content: "Book · Chapter 2 · Two";/);
  });

  it("prints a title's quotes and ampersands as themselves", () => {
    expect(out).toContain('content: "Book · Chapter 1 · A \\"real\\" title & more"');
  });

  it("sets a non-breaking hyphen as a plain one, which the header's typeface has", () => {
    const page = withRunningHeads(htmlDocument("t", pageBreak("<p>x</p>", "Book · third\u2011party rights")), hf);
    expect(page).toContain('content: "Book · third-party rights"');
  });

  it("falls back to the product's name, with the site line and one running page number", () => {
    expect(out).toContain('content: "Book";');
    expect(out).toContain(`content: "${SITE_LINE}"`);
    expect(out.match(/counter\(page\)/g)).toHaveLength(1);
  });
});
