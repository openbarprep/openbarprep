import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DefList } from "@/components/reader/Blocks";

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe("DefList", () => {
  it("renders a lead-less bullet beside a led one as a plain row, no empty dt", () => {
    const md =
      "- **Term:** the explanation that goes with the term.\n" +
      "- a plain bullet with no bold lead at all.";
    const html = renderToStaticMarkup(<DefList md={md} />);
    expect(html).toContain('<dl class="deflist">');
    expect(html).toContain('<dt class="lead">Term:</dt>');
    // the lead-less row gets no dt of its own — empty or otherwise
    expect(html).not.toContain('<dt class="lead"></dt>');
    expect(count(html, "<dt")).toBe(1);
    expect(html).toContain("a plain bullet with no bold lead at all");
    expect(html).toContain('class="rb-body deflist-row-plain"');
  });

  it("wraps every row of a mixed list in its own div (valid dl grouping)", () => {
    const md =
      "- **Term:** the explanation that goes with the term.\n" +
      "- a plain bullet with no bold lead at all.";
    const html = renderToStaticMarkup(<DefList md={md} />);
    expect(count(html, '<div class="deflist-row">')).toBe(2);
    // the led row's div holds its dt and dd together
    expect(html).toContain(
      '<div class="deflist-row"><dt class="lead">Term:</dt><dd class="rb-body">',
    );
    // the lead-less row's div holds only its dd — no dt inside it
    expect(html).toContain(
      '<div class="deflist-row"><dd class="rb-body deflist-row-plain">',
    );
  });

  it("renders a list with no leads at all as a plain ul, not a dl", () => {
    const md =
      "- one thing, no bold lead.\n" + "- another thing, also no bold lead.";
    const html = renderToStaticMarkup(<DefList md={md} />);
    expect(html).not.toContain("<dl");
    expect(html).not.toContain("<dt");
    expect(html).not.toContain("<dd");
    expect(html).toContain("<ul");
    expect(html).toContain("<li>");
    expect(html).toContain("one thing, no bold lead");
    expect(html).toContain("another thing, also no bold lead");
  });

  it("still draws the ordinary case: every row has a lead", () => {
    const md =
      "- **First:** one explanation.\n" + "- **Second:** another explanation.";
    const html = renderToStaticMarkup(<DefList md={md} />);
    expect(html).toContain('<dl class="deflist">');
    expect(html).toContain('<dt class="lead">First:</dt>');
    expect(html).toContain('<dt class="lead">Second:</dt>');
    expect(html).not.toContain("deflist-row-plain");
  });
});
