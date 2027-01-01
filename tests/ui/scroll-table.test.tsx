// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { ScrollTable } from "@/components/ui/ScrollTable";

/**
 * F2-09 in the October audit: a table box that scrolls sideways can be
 * reached by the keyboard and is named for a screen reader; one that fits
 * adds no tab stop at all.
 *
 * The table box hint (17 Oct 2026): a box that scrolls down says so above the
 * table, and draws a fade over its bottom while rows lie below.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let box: HTMLDivElement | null = null;
/** How far the box is scrolled down; jsdom keeps no scroll position of its own. */
let scrolled = 0;

/** jsdom lays nothing out, so the widths are set by hand. */
function mount(scrollWidth: number, clientWidth: number, scrollHeight = 0, clientHeight = 0) {
  class RO {
    observe() {}
    disconnect() {}
  }
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = RO;
  Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, get: () => scrollWidth });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => clientWidth });
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => scrollHeight });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => clientHeight });
  scrolled = 0;
  Object.defineProperty(HTMLElement.prototype, "scrollTop", { configurable: true, get: () => scrolled, set: () => {} });
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
  act(() =>
    root!.render(
      <ScrollTable>
        <table>
          <tbody>
            <tr>
              <td>cell</td>
            </tr>
          </tbody>
        </table>
      </ScrollTable>,
    ),
  );
  return box.querySelector(".tbl-scroll")!;
}

afterEach(() => {
  act(() => root?.unmount());
  box?.remove();
  root = null;
  box = null;
});

describe("ScrollTable", () => {
  it("prints a plain box from the server (and so into the PDFs)", () => {
    const html = renderToStaticMarkup(
      <ScrollTable>
        <table />
      </ScrollTable>,
    );
    expect(html).toBe('<div class="tbl"><div class="tbl-scroll"><table></table></div></div>');
  });

  it("takes a tab stop, a role and a name once it scrolls", () => {
    const el = mount(900, 335);
    expect(el.getAttribute("tabindex")).toBe("0");
    expect(el.getAttribute("role")).toBe("region");
    expect(el.getAttribute("aria-label")).toBe("Table, scrolls sideways");
  });

  it("puts the sideways hint above the table, worded for touch and for a mouse", () => {
    const el = mount(900, 335);
    const hint = el.parentElement!.querySelector(".tbl-hint")!;
    expect(hint.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(hint.querySelector(".tbl-hint-touch")!.textContent).toBe("Swipe sideways for more columns");
    expect(hint.querySelector(".tbl-hint-mouse")!.textContent).toBe("Scroll sideways for more columns");
  });

  it("takes a tab stop and says so when it only scrolls down (a long table)", () => {
    const el = mount(600, 600, 6000, 640);
    expect(el.getAttribute("tabindex")).toBe("0");
    expect(el.getAttribute("aria-label")).toBe("Table, scrolls down");
  });

  it("names both directions when it scrolls both ways", () => {
    const el = mount(900, 335, 6000, 640);
    expect(el.getAttribute("aria-label")).toBe("Table, scrolls sideways and down");
  });

  it("adds no tab stop to a table that fits", () => {
    const el = mount(600, 600);
    expect(el.hasAttribute("tabindex")).toBe(false);
    expect(el.hasAttribute("role")).toBe(false);
    expect(el.hasAttribute("aria-label")).toBe(false);
  });
});

describe("ScrollTable, the table box hint", () => {
  const hintOf = (el: Element) => el.parentElement!.querySelector(".tbl-hint");
  const fadeOf = (el: Element) => el.parentElement!.querySelector(".tbl-fade");
  /** Scrolls the box to `top` and tells it, as the browser would. */
  const scrollTo = (el: Element, top: number) =>
    act(() => {
      scrolled = top;
      el.dispatchEvent(new Event("scroll"));
    });

  it("says, above the table, that a long table scrolls down, worded for touch and for a mouse", () => {
    const el = mount(600, 600, 6000, 640);
    const hint = hintOf(el)!;
    expect(hint).not.toBeNull();
    expect(hint.getAttribute("aria-hidden")).toBe("true");
    expect(hint.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(hint.querySelector(".tbl-hint-touch")!.textContent).toBe("Swipe inside the table for more rows");
    expect(hint.querySelector(".tbl-hint-mouse")!.textContent).toBe("Scroll inside the table for more rows");
  });

  it("says nothing, and draws no fade, on a table that fits", () => {
    const el = mount(600, 600, 400, 400);
    expect(hintOf(el)).toBeNull();
    expect(fadeOf(el)).toBeNull();
  });

  it("says both in one line when the box scrolls both ways", () => {
    const el = mount(900, 335, 6000, 640);
    const hints = el.parentElement!.querySelectorAll(".tbl-hint");
    expect(hints).toHaveLength(1);
    expect(hints[0].querySelector(".tbl-hint-touch")!.textContent).toBe(
      "Swipe inside the table for more rows and columns",
    );
    expect(hints[0].querySelector(".tbl-hint-mouse")!.textContent).toBe(
      "Scroll inside the table for more rows and columns",
    );
  });

  it("draws no fade on a box that only scrolls sideways", () => {
    const el = mount(900, 335);
    expect(fadeOf(el)).toBeNull();
  });

  it("fades the bottom while rows lie below, not at the end, and again on the way back up", () => {
    const el = mount(600, 600, 6000, 640);
    const fade = fadeOf(el)!;
    expect(fade).not.toBeNull();
    expect(fade.getAttribute("aria-hidden")).toBe("true");
    // a sibling after the box, so it does not scroll with the rows
    expect(fade.parentElement).toBe(el.parentElement);
    expect(el.compareDocumentPosition(fade) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(fadeOf(el)!.classList.contains("tbl-fade-on")).toBe(true);
    scrollTo(el, 3000);
    expect(fadeOf(el)!.classList.contains("tbl-fade-on")).toBe(true);
    scrollTo(el, 6000 - 640); // the last row
    expect(fadeOf(el)!.classList.contains("tbl-fade-on")).toBe(false);
    scrollTo(el, 5000);
    expect(fadeOf(el)!.classList.contains("tbl-fade-on")).toBe(true);
  });

  it("draws no fade in a box too short to keep it clear of the column headings", () => {
    const el = mount(600, 600, 6000, 80);
    expect(el.getAttribute("aria-label")).toBe("Table, scrolls down");
    expect(fadeOf(el)).toBeNull();
  });

  it("never takes a click, stands aside for a focus ring, and is still for reduced motion (reader.css)", () => {
    const css = readFileSync(join("src/app/styles", "reader.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const body = (sel: string) =>
      [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1].trim() === sel)?.[2] ?? "";
    expect(body(".tbl-fade")).toMatch(/pointer-events:\s*none/);
    expect(body(".tbl-fade")).toMatch(/var\(--paper\)/);
    expect(body(".tbl:has(> .tbl-scroll :focus-visible) > .tbl-fade")).toMatch(/opacity:\s*0/);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce\)\s*\{\s*\.tbl-fade\s*\{\s*transition:\s*none/);
  });

  it("leaves the server's markup as it was: no hint, no fade", () => {
    const html = renderToStaticMarkup(
      <ScrollTable>
        <table>
          <tbody>
            <tr>
              <td>cell</td>
            </tr>
          </tbody>
        </table>
      </ScrollTable>,
    );
    expect(html).toBe(
      '<div class="tbl"><div class="tbl-scroll"><table><tbody><tr><td>cell</td></tr></tbody></table></div></div>',
    );
    expect(html).not.toContain("tbl-hint");
    expect(html).not.toContain("tbl-fade");
  });
});
