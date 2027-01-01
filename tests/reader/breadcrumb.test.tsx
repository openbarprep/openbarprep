import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Breadcrumb } from "@/components/reader/Breadcrumb";

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/** `Chapters / Chapter 7 / The Permission Slips / 7.2.1` — the group has no href. */
const trail = [
  { label: "Chapters", href: "/mpre/chapters" },
  { label: "Chapter 7", href: "/mpre/chapters/7" },
  { label: "The Permission Slips" },
  { label: "7.2.1" },
];

describe("Breadcrumb", () => {
  it("marks exactly one item as the current page", () => {
    const html = renderToStaticMarkup(<Breadcrumb items={trail} />);
    expect(count(html, 'aria-current="page"')).toBe(1);
  });

  it("gives the current page to the last item, not to the hrefless group", () => {
    const html = renderToStaticMarkup(<Breadcrumb items={trail} />);
    expect(html).toContain('<span aria-current="page" class="crumb-here">7.2.1</span>');
    expect(html).toContain('<span class="crumb-group">The Permission Slips</span>');
  });

  it("links every item that carries an href", () => {
    const html = renderToStaticMarkup(<Breadcrumb items={trail} />);
    expect(count(html, "<a ")).toBe(2);
  });

  it("still marks the last item when it is the only hrefless one", () => {
    const html = renderToStaticMarkup(
      <Breadcrumb
        items={[{ label: "Chapters", href: "/mpre/chapters" }, { label: "Chapter 7" }]}
      />,
    );
    expect(count(html, 'aria-current="page"')).toBe(1);
    expect(html).toContain(">Chapter 7</span>");
    expect(html).not.toContain("crumb-group");
  });
});
