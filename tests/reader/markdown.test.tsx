import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "@/lib/content/markdown";

describe("Markdown shiftHeadings", () => {
  it("renders headings at their own level by default", () => {
    const html = renderToStaticMarkup(<Markdown md={"# A\n\n## X\n\n### Y"} />);
    expect(html).toContain("<h1>A</h1>");
    expect(html).toContain("<h2>X</h2>");
    expect(html).toContain("<h3>Y</h3>");
  });

  it("shifts h1 to h2, h2 to h3 and h3 to h4 with shiftHeadings={1}", () => {
    const html = renderToStaticMarkup(<Markdown md={"# A\n\n## X\n\n### Y"} shiftHeadings={1} />);
    expect(html).toContain("<h2>A</h2>");
    expect(html).toContain("<h3>X</h3>");
    expect(html).toContain("<h4>Y</h4>");
    expect(html).not.toContain("<h1>");
  });

  it("stops at h6 rather than inventing a level", () => {
    const html = renderToStaticMarkup(<Markdown md={"##### E\n\n###### F"} shiftHeadings={1} />);
    expect(html).toContain("<h6>E</h6>");
    expect(html).toContain("<h6>F</h6>");
  });

  it("still renders the house link and table overrides when shifting", () => {
    const html = renderToStaticMarkup(
      <Markdown md={"[a](https://example.com)"} shiftHeadings={1} />,
    );
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain("underline");
  });
});

describe("Markdown non-link brackets", () => {
  it("prints a citation like Comment [3](ii) as text, with no link", () => {
    const html = renderToStaticMarkup(<Markdown md={"Comment [3](ii)"} />);
    expect(html).toContain("Comment [3](ii)");
    expect(html).not.toContain("<a");
  });

  it("still renders a real link", () => {
    const html = renderToStaticMarkup(<Markdown md={"[text](/mpre/chapters)"} />);
    expect(html).toContain('href="/mpre/chapters"');
    expect(html).toContain(">text</a>");
  });

  it("leaves absolute, anchor and mailto targets alone", () => {
    const html = renderToStaticMarkup(
      <Markdown md={"[a](https://example.com) [b](#top) [c](mailto:x@y.z)"} />,
    );
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('href="#top"');
    expect(html).toContain('href="mailto:x@y.z"');
  });
});

describe("Markdown images", () => {
  it("renders a diagram line as an img carrying its alt sentence", () => {
    const html = renderToStaticMarkup(
      <Markdown md={"![A decision flow for Rule 1.7.](/diagrams/mpre/conflicts-1-7-decision-flow.svg)"} />,
    );
    expect(html).toContain('<img src="/diagrams/mpre/conflicts-1-7-decision-flow.svg"');
    expect(html).toContain('alt="A decision flow for Rule 1.7."');
  });

  // The reason the chapters write the src with a leading slash. Without one,
  // escapeNonLinks reads the target as a rule-comment citation rather than a
  // destination and the page prints the markdown source instead of the image.
  it("prints a relative src as text rather than an img", () => {
    const html = renderToStaticMarkup(<Markdown md={"![A drawing.](diagrams/x.svg)"} />);
    expect(html).not.toContain("<img");
  });
});
