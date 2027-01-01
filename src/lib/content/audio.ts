/**
 * The recording of a section, when a course has recordings.
 *
 * Two switches have to be on before a player appears. The manifest's
 * `features.audio` says the course ships audio at all, and
 * `courses/<id>/audio.yaml` names the sections that have a recording:
 *
 *   sections:
 *     "7.1": https://cdn.example.com/mpre/7-1.mp3
 *
 * Either one absent is null, and null is a section page with no player on it.
 * `mpre` has `audio: false` and no such file, so this returns null on every
 * section of the only course on disk — which is the point of a switch.
 *
 * The URL is printed into an `<audio src>`, so only the two shapes this site
 * would ever serve are accepted: an absolute `https://` address, or a path on
 * this origin. Anything else in the file is treated as no recording rather
 * than passed through to the browser.
 */

import { cache } from "react";
import { existsSync, readFileSync } from "node:fs";
import { load } from "js-yaml";
import { coursePath, loadManifest } from "./course";
import { held } from "./loaders";

/** `audio.yaml`, field for field. */
export type AudioFile = { sections?: Record<string, unknown> };

/** The file name inside a course folder. */
export const AUDIO_FILE = "audio.yaml";

function usable(url: unknown): url is string {
  return typeof url === "string" && (url.startsWith("https://") || url.startsWith("/"));
}

/**
 * The section-to-URL map of a course, read once and held.
 *
 * Empty when the course ships no audio, when the file is not there, or when
 * it will not parse — a broken recordings file must cost the reader the
 * player, never the page.
 */
const audioMap = cache((course: string): Map<string, string> =>
  held(`audio:${course}`, () => {
    const out = new Map<string, string>();
    // An id with no course folder has no manifest to read; the caller's 404 is
    // the answer to that, not an exception thrown out of an audio lookup.
    try {
      if (!loadManifest(course).features.audio) return out;
    } catch {
      return out;
    }

    const path = coursePath(course, AUDIO_FILE);
    if (!existsSync(path)) return out;

    let doc: AudioFile | null;
    try {
      doc = load(readFileSync(path, "utf8")) as AudioFile | null;
    } catch {
      return out;
    }

    for (const [id, url] of Object.entries(doc?.sections ?? {})) {
      if (usable(url)) out.set(id, url);
    }
    return out;
  }),
);

/** This section's recording, or null. `sectionId` is the screen id: `7.1`. */
export function getAudio(course: string, sectionId: string): string | null {
  return audioMap(course).get(sectionId) ?? null;
}
