import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { Field } from "@/components/ui/Field";

/**
 * F2-07 and F2-08 in the October audit: the edge of a control needs 3:1
 * against the page, and keyboard focus keeps the site's amber ring.
 */
describe("a form field", () => {
  const html = renderToStaticMarkup(<Field label="Email" id="email" type="email" />);

  it("is a whole box at --g500, not a faint line under it", () => {
    expect(html).toMatch(/class="[^"]*\bborder border-g500\b/);
    expect(html).not.toContain("border-g300");
    expect(html).not.toContain("border-b ");
  });

  it("keeps the focus ring: nothing switches the outline off", () => {
    expect(html).not.toContain("outline-none");
  });
});

describe("a checklist box", () => {
  const css = readFileSync(path.resolve(__dirname, "../../src/app/styles/map.css"), "utf8");
  const rule = css.slice(css.indexOf(".tick input {"), css.indexOf("}", css.indexOf(".tick input {")));

  it("has its edge at --g500 (3.95:1), not --g400 (2.52:1)", () => {
    expect(rule).toMatch(/border: 1px solid var\(--g500\)/);
  });
});
