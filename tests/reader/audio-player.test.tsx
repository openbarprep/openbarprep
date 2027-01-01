/**
 * The player, rendered to markup.
 *
 * Three things matter and they are all attributes: the browser's own controls
 * are on, nothing is fetched until a reader asks for it, and a browser that
 * cannot play the file still offers the link.
 */

import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AudioPlayer } from "@/components/reader/AudioPlayer";

const SRC = "https://cdn.example.com/mpre/7-1.mp3";
const html = renderToStaticMarkup(<AudioPlayer src={SRC} />);

describe("the section player", () => {
  it("is the browser's own, with controls", () => {
    expect(html).toContain("<audio");
    expect(html).toContain("controls=");
  });

  it("fetches nothing until a reader presses play", () => {
    expect(html).toContain('preload="none"');
  });

  it("carries the house label", () => {
    expect(html).toContain('class="label secaudio-lab">Listen</p>');
  });

  it("is named, so the stylesheet can place it", () => {
    expect(html).toContain('class="secaudio"');
    expect(html).toContain('class="secaudio-player"');
  });

  it("points at the file it was given, controls and fallback alike", () => {
    expect(html).toContain(`src="${SRC}"`);
    expect(html).toContain(`href="${SRC}"`);
  });
});
