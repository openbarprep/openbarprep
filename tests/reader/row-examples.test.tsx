// @vitest-environment jsdom

/**
 * Tappable table rows (Stage 7 part 2), as the reading screen draws them:
 * the server's markup before any script, then the buttons, their aria, one
 * row open at a time, and the link each row's panel carries. The PDF path
 * (Blocks without `tappableRows`) is checked to be the plain table and list.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { Blocks, BlockView } from "@/components/reader/Blocks";
import { getScreen } from "@/lib/content/loaders";
import { screenRuleLinks } from "@/lib/content/rule-links";
import { parseRowExamples, tableFirstCells } from "@/lib/content/row-examples";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
class RO {
  observe() {}
  disconnect() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = RO;

const screenOf = (no: number, id: string) => getScreen("mpre", no, id)!.screen;

function page(no: number, id: string, tappableRows = true) {
  const screen = screenOf(no, id);
  return (
    <Blocks
      blocks={screen.blocks}
      margins
      ruleLinks={screenRuleLinks("mpre", screen)}
      tappableRows={tappableRows}
    />
  );
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(no: number, id: string) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(page(no, id)));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

/** Where each row's "Read the section" link goes: the rule links part 1 chose. */
const TARGETS: Record<string, string[]> = {
  "7.3.3": ["7.2.1", "7.2.3", "7.3.1", "13.2.2", "16.1", "9.3.1", "19.4.2", "4.1.3", "1.3.1", "23.2.2", "5.2.1", "15.3.1", "14.1.4", "4.2.4"],
  "5.1.4": ["5.1.3", "5.1.3", "5.1.3", "5.1.3", "21.2.2", "3.1", "3.1", "3.1", "3.1", "3.1", "21.2.2", "3.1"],
};

describe("before the script runs (the server's markup)", () => {
  it("prints the plain table with every row readable and the examples as the book's list", () => {
    const html = renderToString(page(7, "7.3.3"));
    expect(html).not.toContain("<button");
    expect(html).toContain('<div class="rowx"><div class="tbl"><div class="tbl-scroll"><table>');
    expect(html).toContain('<div class="rowx-fallback"><p><strong>ROW EXAMPLES.</strong>');
    // every example is in the list, word for word
    const list = screenOf(7, "7.3.3").blocks.find((b) => b.md.startsWith("**ROW EXAMPLES.**"))!;
    for (const { md } of parseRowExamples(list.md).items) expect(html).toContain(md.replace(/'/g, "&#x27;"));
    // every body cell carries its column heading, for the phone's cards
    expect(html.match(/<td data-label="Rule">/g)).toHaveLength(14);
    expect(html.match(/<td data-label="Source">/g)).toHaveLength(14);
    // no panel rows yet
    expect(html).not.toContain("rowx-panel");
  });

  it("prints the list once, inside the table's unit, not again as its own block", () => {
    const html = renderToString(page(5, "5.1.4"));
    expect(html.match(/ROW EXAMPLES\./g)).toHaveLength(1);
    expect(html.match(/class="blk/g)).toHaveLength(screenOf(5, "5.1.4").blocks.length - 1);
  });
});

describe("the PDFs and every screen without tappableRows", () => {
  it("print the table and the list exactly as the plain blocks do", () => {
    for (const [no, id] of [[7, "7.3.3"], [5, "5.1.4"]] as const) {
      const blocks = screenOf(no, id).blocks;
      const plain = renderToStaticMarkup(<Blocks blocks={blocks} />);
      const oneByOne = renderToStaticMarkup(
        <>
          {blocks.map((b, i) => (
            <BlockView key={i} block={b} exampleNo={0} />
          ))}
        </>,
      );
      expect(plain).toBe(oneByOne);
      expect(plain).not.toContain("rowx");
      expect(plain).not.toContain("data-label");
      expect(plain).toContain("<p><strong>ROW EXAMPLES.</strong>");
    }
  });

  it("leave the margins layout untouched too", () => {
    const html = renderToStaticMarkup(page(7, "7.3.3", false));
    expect(html).not.toContain("rowx");
    expect(html).toContain("<p><strong>ROW EXAMPLES.</strong>");
  });
});

describe("once the script runs", () => {
  // 5 Nov lint-rules work: "the script has run" is read through React's
  // `useSyncExternalStore` rather than set in an effect. Hydrating the
  // server's markup must still raise no mismatch, and the buttons must
  // still replace the list straight after.
  it("hydrates the server's plain table, then swaps the list for the buttons", () => {
    const html = renderToString(page(7, "7.3.3"));
    expect(html).toContain("rowx-fallback");
    expect(html).not.toContain("rowx-btn");
    host = document.createElement("div");
    host.innerHTML = html;
    document.body.appendChild(host);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    act(() => {
      root = hydrateRoot(host!, page(7, "7.3.3"));
    });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    expect(host.querySelector(".rowx-fallback")).toBeNull();
    expect(host.querySelectorAll("button.rowx-btn").length).toBeGreaterThan(0);
    expect(host.querySelector(".rowx-ready")).not.toBeNull();
  });

  for (const [no, id] of [[7, "7.3.3"], [5, "5.1.4"]] as const) {
    it(`${id}: each first cell is a button with aria-expanded and aria-controls, and the list is gone`, () => {
      const el = mount(no, id);
      const buttons = [...el.querySelectorAll<HTMLButtonElement>("button.rowx-btn")];
      const cells = tableFirstCells(screenOf(no, id).blocks.find((b) => b.kind === "table")!.md);
      expect(buttons).toHaveLength(cells.length);
      expect(el.querySelector(".rowx-fallback")).toBeNull();
      buttons.forEach((b, i) => {
        expect(b.getAttribute("type")).toBe("button");
        expect(b.getAttribute("aria-expanded")).toBe("false");
        // two ids: the laptop's panel row and the phone card's own cell
        const [rowId, cardId] = b.getAttribute("aria-controls")!.split(" ");
        const panel = document.getElementById(rowId)!;
        const card = document.getElementById(cardId)!;
        expect(panel.tagName).toBe("TR");
        expect(panel.className).toBe("rowx-panel");
        expect(panel.hasAttribute("hidden")).toBe(true);
        expect(card.tagName).toBe("TD");
        expect(card.className).toBe("rowx-card");
        expect(card.hasAttribute("hidden")).toBe(true);
        // the card's copy sits right after the title cell, in the same row
        expect(b.closest("td")!.nextElementSibling).toBe(card);
        // closed: both places are empty, so no hidden copy of the example or its link
        expect(card.textContent).toBe("");
        expect(panel.textContent).toBe("");
        expect(b.querySelector(".rowx-key")!.textContent).toBe(cells[i]);
        // the button sits in the row's first cell and holds no link
        expect(b.closest("td")!.parentElement!.firstElementChild).toBe(b.closest("td"));
        expect(b.querySelector("a")).toBeNull();
      });
    });

    it(`${id}: one row open at a time, with its example and the link to the teaching section`, () => {
      const el = mount(no, id);
      const buttons = [...el.querySelectorAll<HTMLButtonElement>("button.rowx-btn")];
      const items = parseRowExamples(screenOf(no, id).blocks.find((b) => b.md.startsWith("**ROW EXAMPLES.**"))!.md).items;
      const open = () => buttons.filter((b) => b.getAttribute("aria-expanded") === "true");
      const panelOf = (b: HTMLButtonElement) => document.getElementById(b.getAttribute("aria-controls")!.split(" ")[0])!;
      const cardOf = (b: HTMLButtonElement) => document.getElementById(b.getAttribute("aria-controls")!.split(" ")[1])!;

      buttons.forEach((b, i) => {
        act(() => b.click());
        expect(open()).toEqual([b]);
        const panel = panelOf(b);
        expect(panel.hasAttribute("hidden")).toBe(false);
        // the panel row comes straight after the row it belongs to
        expect(b.closest("tr")!.nextElementSibling).toBe(panel);
        expect(panel.querySelector(".rowx-ex")!.textContent).toBe(items[i].md);
        expect(cardOf(b).hasAttribute("hidden")).toBe(false);
        expect(cardOf(b).textContent).toBe(panel.textContent);
        const link = panel.querySelector<HTMLAnchorElement>(".rowx-go a")!;
        expect(link.getAttribute("href")).toBe(`/mpre/chapters/${TARGETS[id][i].split(".")[0]}/${TARGETS[id][i]}`);
        expect(link.textContent).toBe(`Read the section: ${TARGETS[id][i]}`);
        // never the table's own screen
        expect(link.getAttribute("href")).not.toContain(`/${id}`);
        // every other panel is closed
        expect(el.querySelectorAll("tr.rowx-panel:not([hidden])")).toHaveLength(1);
        expect(el.querySelectorAll("td.rowx-card:not([hidden])")).toHaveLength(1);
      });
      // pressing the open row again closes it
      const last = buttons[buttons.length - 1];
      act(() => last.click());
      expect(open()).toEqual([]);
      expect(el.querySelectorAll("tr.rowx-panel:not([hidden])")).toHaveLength(0);
      expect(el.querySelectorAll("td.rowx-card:not([hidden])")).toHaveLength(0);
    });
  }

  it("spans the panel across every column", () => {
    const el = mount(7, "7.3.3");
    act(() => el.querySelector<HTMLButtonElement>("button.rowx-btn")!.click());
    expect(el.querySelector("tr.rowx-panel td")!.getAttribute("colspan")).toBe("5");
  });

  it("leaves focus on the button that was pressed", () => {
    const el = mount(5, "5.1.4");
    const b = el.querySelectorAll<HTMLButtonElement>("button.rowx-btn")[3];
    b.focus();
    act(() => b.click());
    expect(document.activeElement).toBe(b);
  });
});
