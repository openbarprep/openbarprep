// @vitest-environment jsdom

import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { Checklist } from "@/components/reader/Checklist";

/**
 * Ticks that are still there after a reload.
 *
 * A reader works down twenty lines of the review sheet, hits reload, and gets
 * twenty empty boxes back. The fix is `localStorage` and NOT the account: the
 * ticks are a per-device convenience, so what this file proves is exactly
 * that behaviour and no more than it.
 *
 * Mounted into a real document, the way `runner-finish.test.tsx` does it:
 * React's own `act` and `createRoot`, no testing library. A remount with the
 * same key IS the reload, because the component reads the store on mount.
 *
 * Every read is guarded in the component, so the hostile cases are here too:
 * a value that is not JSON, a value that is not an array of booleans, and a
 * list that has gained a line since it was written.
 */

// React 19 asks to be told this is a test, or every `act` warns.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const KEY = "review-sheet:mpre:closing";
const ITEMS = ["Sleep", "Ticket", "Pencil"];

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(props: { storageKey?: string; items?: string[] } = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <Checklist
        items={(props.items ?? ITEMS).map((text) => text)}
        storageKey={"storageKey" in props ? props.storageKey : KEY}
      />,
    );
  });
}

function unmount() {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
}

/** The boxes on screen, in order. */
function boxes(): HTMLInputElement[] {
  return [...container!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
}

/** What the boxes on screen say, as an array of booleans. */
function state(): boolean[] {
  return boxes().map((b) => b.checked);
}

async function tick(i: number) {
  await act(async () => {
    boxes()[i].click();
  });
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  if (root) unmount();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("a checklist with a storage key", () => {
  it("has every box empty on a first visit", () => {
    mount();
    expect(state()).toEqual([false, false, false]);
    expect(window.localStorage.getItem(KEY)).toBe(null);
  });

  it("gives the ticks back after a reload", async () => {
    mount();
    await tick(0);
    await tick(2);
    expect(state()).toEqual([true, false, true]);
    unmount();

    mount();
    expect(state()).toEqual([true, false, true]);
  });

  it("gives back an unticked line too, so untick is not a no-op", async () => {
    mount();
    await tick(1);
    await tick(1);
    unmount();

    mount();
    expect(state()).toEqual([false, false, false]);
  });

  /** One key, one list: the chapter close must not read the review sheet's. */
  it("keeps one key's ticks out of another's", async () => {
    mount();
    await tick(0);
    unmount();

    mount({ storageKey: "chapter-close:mpre:7" });
    expect(state()).toEqual([false, false, false]);
  });

  it("holds the ticks in memory only when there is no key", async () => {
    mount({ storageKey: undefined });
    await tick(0);
    expect(state()).toEqual([true, false, false]);
    expect(window.localStorage.length).toBe(0);
    unmount();

    mount({ storageKey: undefined });
    expect(state()).toEqual([false, false, false]);
  });
});

describe("a stored value that cannot be trusted", () => {
  it("is ignored when it is not JSON at all", () => {
    window.localStorage.setItem(KEY, "not json");
    mount();
    expect(state()).toEqual([false, false, false]);
  });

  it("is ignored when it is not an array of booleans", () => {
    for (const bad of ['{"0":true}', '["yes","no","yes"]', "[1,0,1]", "null"]) {
      window.localStorage.setItem(KEY, bad);
      mount();
      expect(state()).toEqual([false, false, false]);
      unmount();
    }
  });

  /**
   * A list that has gained or lost a line since the ticks were written cannot
   * be repaired — which line was inserted? So the sheet starts clean rather
   * than carrying a tick up to the wrong item.
   */
  it("is ignored when the list is no longer the same length", () => {
    window.localStorage.setItem(KEY, JSON.stringify([true, true]));
    mount();
    expect(state()).toEqual([false, false, false]);
  });

  /** And a tick after that writes a value the next mount can read. */
  it("is replaced by the next tick", async () => {
    window.localStorage.setItem(KEY, "not json");
    mount();
    await tick(1);
    unmount();

    mount();
    expect(state()).toEqual([false, true, false]);
  });
});

/**
 * 5 Nov lint-rules work: the stored ticks are read through React's
 * `useSyncExternalStore` rather than set in an effect. The server's markup
 * and the first browser render must still agree (every box empty), and the
 * stored ticks must still arrive straight after.
 */
describe("the ticks, from the server's markup to the browser", () => {
  it("draws every box empty on the server, then gives the stored ticks back on hydration", () => {
    window.localStorage.setItem(KEY, JSON.stringify([true, false, true]));
    const node = <Checklist items={ITEMS} storageKey={KEY} />;
    const html = renderToString(node);
    expect(html).not.toContain("checked");
    container = document.createElement("div");
    container.innerHTML = html;
    document.body.appendChild(container);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    act(() => {
      root = hydrateRoot(container!, node);
    });
    expect(errors).not.toHaveBeenCalled();
    expect(state()).toEqual([true, false, true]);
  });

  it("starts empty, and still ticks, when the browser blocks site data", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    mount();
    expect(state()).toEqual([false, false, false]);
    await tick(1);
    expect(state()).toEqual([false, true, false]);
  });
});
