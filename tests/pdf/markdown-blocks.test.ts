/**
 * `productMdToHtml`, the flat-markdown renderer the PDF build uses for
 * anything that is not a chapter (front matter, the five page products, the
 * logistics appendix). There was no test file for the PDF scripts before
 * this one.
 *
 * B9 in the pre-beta audit: the logistics appendix keeps its source list in
 * an HTML comment (`<!-- Sources (all fetched ...): ... -->`), and the
 * renderer printed it — two bare NCBE URLs and the closing `-->` — straight
 * onto a page of the book. See the fix's own comment in
 * `scripts/pdf/markdown-blocks.tsx` for why the regex is `[\s\S]*?` and not
 * `.*?`.
 */

import { describe, it, expect } from "vitest";
import { headingId, productMdToHtml } from "../../scripts/pdf/markdown-blocks";

describe("productMdToHtml, HTML comments", () => {
  it("strips a multi-line trailing comment, sources and all", () => {
    const md = [
      "# Logistics",
      "",
      "Arrive early.",
      "",
      "<!--",
      "Sources (all fetched September 19, 2026):",
      "- https://www.ncbex.org/exams/mpre",
      "- https://www.ncbex.org/exams/mpre/registering-mpre",
      "-->",
      "",
    ].join("\n");
    const html = productMdToHtml(md);
    expect(html).toContain("Arrive early.");
    expect(html).not.toContain("ncbex.org");
    expect(html).not.toContain("Sources");
    expect(html).not.toContain("-->");
    expect(html).not.toContain("<!--");
  });

  it("strips a comment that sits between two paragraphs, and keeps both", () => {
    const md = ["Before the note.", "", "<!-- an aside -->", "", "After it."].join(
      "\n",
    );
    const html = productMdToHtml(md);
    expect(html).toContain("Before the note.");
    expect(html).toContain("After it.");
    expect(html).not.toContain("an aside");
  });

  it("strips two separate comments without swallowing what sits between them", () => {
    // The non-greedy `[\s\S]*?` is what keeps this from becoming one match
    // that runs from the first `<!--` to the second `-->` and eats "Kept."
    // along with both comments.
    const md = ["<!-- one -->", "", "Kept.", "", "<!-- two -->"].join("\n");
    const html = productMdToHtml(md);
    expect(html).toContain("Kept.");
    expect(html).not.toContain("one");
    expect(html).not.toContain("two");
  });

  it("renders a file with no comment exactly as before", () => {
    const html = productMdToHtml("# Title\n\nPlain paragraph.");
    expect(html).toContain("Plain paragraph.");
    // The id is the contents page's link target (Stage 6, Part 2).
    expect(html).toContain('<h1 id="h-title">');
  });
});

/**
 * Stage 6, Part 2: every heading carries an id, and a contents row links to
 * it, so the id has to come out the same from the raw heading line (what the
 * builder reads) as from the rendered heading.
 */
describe("productMdToHtml, heading ids", () => {
  it("makes the id from the heading's words", () => {
    expect(headingId("Rules of Professional Conduct")).toBe("h-rules-of-professional-conduct");
    expect(headingId("**Rule 1.7** & conflicts")).toBe("h-rule-1-7-conflicts");
  });

  it("puts that id on the rendered heading", () => {
    const html = productMdToHtml("# Rule index\n\n## Code of Judicial Conduct\n\nText.");
    expect(html).toContain('<h1 id="h-rule-index">');
    expect(html).toContain('<h2 id="h-code-of-judicial-conduct">');
  });

  it("gives a repeated heading no second copy of the id", () => {
    const html = productMdToHtml("## Notes\n\nOne.\n\n## Notes\n\nTwo.");
    expect(html.match(/id="h-notes"/g)).toHaveLength(1);
  });
});
