// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRoot, type Root } from "react-dom/client";
import { ImageLightbox } from "@/components/reader/ImageLightbox";

/**
 * The diagram's big view on a laptop: it grows to about 90% of the window
 * (it stopped at the file's own size, 624px against 531px inline). The
 * overlay reads the drawing's shape off the inline image and hands it to the
 * stylesheet as `--ar`; the phone's 720px dragging pane is untouched.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let box: HTMLDivElement | null = null;

function mount(natural: [number, number]) {
  Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", { configurable: true, get: () => natural[0] });
  Object.defineProperty(HTMLImageElement.prototype, "naturalHeight", { configurable: true, get: () => natural[1] });
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
  act(() => root!.render(<ImageLightbox src="/diagrams/x.svg" alt="A diagram" />));
  act(() => box!.querySelector<HTMLButtonElement>(".reader-img-btn")!.click());
  return box.querySelector<HTMLImageElement>(".img-overlay-img")!;
}

afterEach(() => {
  act(() => root?.unmount());
  box?.remove();
});

describe("the big view", () => {
  it("hands the drawing's shape to the stylesheet", () => {
    const img = mount([600, 530]);
    expect(Number(img.style.getPropertyValue("--ar"))).toBeCloseTo(600 / 530, 5);
  });

  it("sizes as before when the shape is not known yet", () => {
    const img = mount([0, 0]);
    expect(img.getAttribute("style")).toBeNull();
  });

  it("grows to 90% of the window above phone width, and leaves the phone pane alone", () => {
    const css = readFileSync(path.resolve(__dirname, "../../src/app/styles/reader.css"), "utf8");
    expect(css).toContain(
      "width: min(90vw, calc((min(90vh, 100vh - 80px) - 24px) * var(--ar) + 24px));",
    );
    expect(css).toMatch(/@media \(min-width: 641px\) \{\s*\.img-overlay \.img-overlay-img\[style\]/);
    expect(css).toMatch(/@media \(max-width: 640px\) \{[^}]*\}\s*\.img-overlay \.img-overlay-img \{ width: 720px;/);
  });
});
