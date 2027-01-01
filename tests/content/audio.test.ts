/**
 * The audio switch, over a course folder built for the test.
 *
 * `mpre` ships `audio: false` and no `audio.yaml`, so the only way to exercise
 * the on-branch is a temp course root — the same pattern the other content
 * tests use. Nothing here touches the real course folder.
 */

import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getAudio } from "@/lib/content/audio";
import { resetCourseRoot, setCourseRoot } from "@/lib/content/course";
import { clearContentCache } from "@/lib/content/loaders";

const roots: string[] = [];

/** A course folder with the given manifest features and (optional) audio file. */
function courseRoot(audio: boolean, file: string | null): string {
  const root = mkdtempSync(join(tmpdir(), "obr-audio-"));
  roots.push(root);
  mkdirSync(join(root, "mpre"), { recursive: true });
  writeFileSync(
    join(root, "mpre", "manifest.yaml"),
    [
      "id: mpre",
      "name: The MPRE, Complete",
      "house: Open Bar Prep",
      "edition: First edition, 2026",
      "subjects: []",
      "plans: []",
      "features:",
      `  audio: ${audio}`,
      "  locales: [en]",
      "",
    ].join("\n"),
  );
  if (file !== null) writeFileSync(join(root, "mpre", "audio.yaml"), file);
  setCourseRoot(root);
  clearContentCache();
  return root;
}

const TWO = ['sections:', '  "7.1": https://cdn.example.com/mpre/7-1.mp3', '  "7.2.1": /files/mpre/7-2-1.mp3', ''].join("\n");

afterEach(() => {
  resetCourseRoot();
  clearContentCache();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

describe("getAudio with the switch on", () => {
  it("returns the URL the file names for that section", () => {
    courseRoot(true, TWO);
    expect(getAudio("mpre", "7.1")).toBe("https://cdn.example.com/mpre/7-1.mp3");
  });

  it("takes a path on this origin as well as an absolute address", () => {
    courseRoot(true, TWO);
    expect(getAudio("mpre", "7.2.1")).toBe("/files/mpre/7-2-1.mp3");
  });

  it("is null for a section the file does not name", () => {
    courseRoot(true, TWO);
    expect(getAudio("mpre", "7.3.2")).toBeNull();
  });

  it("is null when there is no audio.yaml at all", () => {
    courseRoot(true, null);
    expect(getAudio("mpre", "7.1")).toBeNull();
  });

  // The URL is printed into an `<audio src>`; anything that is not one of the
  // two shapes this site serves is treated as no recording.
  it("refuses an entry that is not a URL we would serve", () => {
    courseRoot(true, ['sections:', '  "7.1": "javascript:alert(1)"', '  "7.2": 7', ''].join("\n"));
    expect(getAudio("mpre", "7.1")).toBeNull();
    expect(getAudio("mpre", "7.2")).toBeNull();
  });

  it("costs the player and not the page when the file will not parse", () => {
    courseRoot(true, "sections: [unclosed\n");
    expect(getAudio("mpre", "7.1")).toBeNull();
  });
});

describe("getAudio with the switch off", () => {
  it("is null even when the file names the section", () => {
    courseRoot(false, TWO);
    expect(getAudio("mpre", "7.1")).toBeNull();
  });
});

describe("getAudio on the course we actually ship", () => {
  it("is null, because mpre ships no audio", () => {
    expect(getAudio("mpre", "7.1")).toBeNull();
  });

  it("does not throw for a course id that does not exist", () => {
    expect(getAudio("nope", "7.1")).toBeNull();
  });
});
