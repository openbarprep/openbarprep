// @vitest-environment jsdom

/**
 * F3-14 in the October audit: a section counts as read when a signed-in
 * reader reaches its end, not on open. `ReadBeacon` is a mark after the
 * reading; it posts once that mark comes into view, and never before.
 *
 * jsdom has no layout, so `IntersectionObserver` is a stub here that the
 * test drives by hand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { REACHED_MARGIN, ReadBeacon } from "@/components/reader/ReadBeacon";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Entry = { isIntersecting: boolean; boundingClientRect: { top: number } };
type Callback = (entries: Entry[]) => void;
type Rec = {
  cb: Callback;
  target: Element | null;
  off: boolean;
  options?: { rootMargin?: string };
};
let observers: Rec[] = [];

class FakeObserver {
  private rec: Rec;
  constructor(cb: Callback, options?: { rootMargin?: string }) {
    this.rec = { cb, target: null, off: false, options };
    observers.push(this.rec);
  }
  observe(el: Element) {
    this.rec.target = el;
  }
  disconnect() {
    this.rec.off = true;
  }
}

/**
 * Every live observer is told its mark is (or is not) on screen. `top` is
 * where the mark sits against the top of the screen: below it (positive) by
 * default, above it (negative) once the reader has gone past.
 */
async function scrolled(into: boolean, top = 500) {
  await act(async () => {
    for (const o of observers)
      if (!o.off) o.cb([{ isIntersecting: into, boundingClientRect: { top } }]);
  });
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;
const saved = globalThis.IntersectionObserver;

type OnMark = Parameters<typeof ReadBeacon>[0]["onMark"];

function mount(section: string, onMark: OnMark) {
  act(() => {
    root!.render(<ReadBeacon course="mpre" chapter={7} section={section} onMark={onMark} />);
  });
}

beforeEach(() => {
  observers = [];
  (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = FakeObserver;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = saved;
});

describe("ReadBeacon", () => {
  it("posts nothing on open", () => {
    const onMark = vi.fn(async () => ({ ok: true }));
    mount("7.1", onMark);
    expect(onMark).not.toHaveBeenCalled();
    // It watches its own mark, which is on the page and hidden from readers.
    const mark = container!.querySelector("[data-read-end]");
    expect(mark).not.toBeNull();
    expect(mark!.getAttribute("aria-hidden")).toBe("true");
    expect(observers[0].target).toBe(mark);
  });

  it("posts once when the end of the section comes into view", async () => {
    const onMark = vi.fn(async () => ({ ok: true }));
    mount("7.1", onMark);
    await scrolled(false);
    expect(onMark).not.toHaveBeenCalled();
    await scrolled(true);
    expect(onMark).toHaveBeenCalledTimes(1);
    expect(onMark).toHaveBeenCalledWith({ course: "mpre", chapter: 7, section: "7.1" });
    // Scrolling past it and back is still one post.
    await scrolled(true);
    expect(onMark).toHaveBeenCalledTimes(1);
  });

  it("posts once when the reader jumps past the end (End key, a fast fling)", async () => {
    // The mark goes from below the screen to above it between two frames, so
    // it is never on screen. Above the screen still means the end was reached.
    const onMark = vi.fn(async () => ({ ok: true }));
    mount("7.1", onMark);
    await scrolled(false, 900);
    expect(onMark).not.toHaveBeenCalled();
    await scrolled(false, -2400);
    expect(onMark).toHaveBeenCalledTimes(1);
    expect(onMark).toHaveBeenCalledWith({ course: "mpre", chapter: 7, section: "7.1" });
  });

  it("stretches the observer's root upward, so a jump above the screen is reported", () => {
    mount("7.1", vi.fn(async () => ({ ok: true })));
    expect(observers[0].options?.rootMargin).toBe(REACHED_MARGIN);
    // All of the stretch is above the screen; none below, so a mark still
    // under the screen is not reached.
    expect(REACHED_MARGIN.split(" ").slice(1)).toEqual(["0px", "0px", "0px"]);
  });

  it("starts again for the next section after a soft navigation", async () => {
    const onMark = vi.fn(async () => ({ ok: true }));
    mount("7.1", onMark);
    await scrolled(true);
    mount("7.2", onMark);
    expect(onMark).toHaveBeenCalledTimes(1);
    await scrolled(true);
    expect(onMark).toHaveBeenLastCalledWith({ course: "mpre", chapter: 7, section: "7.2" });
    expect(onMark).toHaveBeenCalledTimes(2);
  });

  it("swallows a failed post", async () => {
    const onMark = vi.fn(async () => {
      throw new Error("network");
    });
    mount("7.1", onMark);
    await scrolled(true);
    expect(onMark).toHaveBeenCalledTimes(1);
  });

  it("posts on open in a browser with no IntersectionObserver, rather than never", () => {
    (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = undefined;
    const onMark = vi.fn(async () => ({ ok: true }));
    mount("7.1", onMark);
    expect(onMark).toHaveBeenCalledTimes(1);
  });
});
