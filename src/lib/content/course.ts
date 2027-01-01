import { cache } from "react";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";

/** One of the manifest's subjects: what the exam calls it, its share of the
 * paper, and the chapters that cover it. Named so a component can take one
 * as a prop without restating the shape. */
export type Subject = { name: string; band: string; chapters: number[] };

/**
 * `contact` is optional. The corrections page offers the address when a
 * course names one and sends the reader to About when it does not. Declared here so reading it is typed
 * rather than cast.
 */
export type Manifest = { id: string; name: string; house: string; edition: string; contact?: string; short?: string; subjects: Subject[]; plans: string[]; features: { audio: boolean; locales: string[] } };

const DEFAULT_ROOT = join(process.cwd(), "courses");
// The three `turbopackIgnore` notes below (Next.js 16): the build's file
// tracer cannot tell which folder `root` names, so without them it lists the
// whole project (tests, screenshots, notes) as files the server needs. The
// worker never reads that list: its course files are staged by
// `scripts/stage-bundle.ts` into `.open-next/courses/`. The notes change
// nothing when the site runs.
let root = DEFAULT_ROOT;

/** Point the loaders at another `courses/` folder. Tests use it; the app does not. */
export function setCourseRoot(next: string) { root = next; }
/** Back to `<cwd>/courses`. */
export function resetCourseRoot() { root = DEFAULT_ROOT; }
/** The folder the loaders are reading from. */
export function courseRoot(): string { return root; }

/**
 * Path inside a course folder, under the configured root. The parts are the
 * trailing arguments so the call reads like the path it builds:
 * `coursePath("mpre", "questions", "bank")`.
 */
export function coursePath(courseId: string, ...parts: string[]) { return join(/*turbopackIgnore: true*/ root, courseId, ...parts); }

/** Same, under an explicit root — for the functions that still take one. */
export function coursePathIn(rootOverride: string | undefined, courseId: string, ...parts: string[]) {
  return join(/*turbopackIgnore: true*/ rootOverride ?? root, courseId, ...parts);
}

/**
 * Both of these are read on almost every request and neither changes while the
 * server runs, so they are held the way the chapter loaders are: `cache()` from
 * React within one request, a Map across them. The Map is keyed on the folder
 * actually read, so a test that repoints the root sees its own files. A course
 * that does not load is not cached — the error is raised again next time.
 */
const courseLists = new Map<string, string[]>();
const manifests = new Map<string, Manifest>();

/** Forget the course folders and manifests read from disk. */
export function clearCourseCache() {
  courseLists.clear();
  manifests.clear();
}

export const listCourses = cache((rootOverride?: string): string[] => {
  const r = rootOverride ?? root;
  const held = courseLists.get(r);
  if (held) return held;
  const list = readdirSync(/*turbopackIgnore: true*/ r).filter((d) => existsSync(join(r, d, "manifest.yaml")));
  courseLists.set(r, list);
  return list;
});

export const loadManifest = cache((courseId: string, rootOverride?: string): Manifest => {
  const key = `${rootOverride ?? root}::${courseId}`;
  const held = manifests.get(key);
  if (held) return held;
  const m = load(readFileSync(coursePathIn(rootOverride, courseId, "manifest.yaml"), "utf8")) as Manifest;
  if (!m?.id || m.id !== courseId) throw new Error(`manifest id mismatch for ${courseId}`);
  manifests.set(key, m);
  return m;
});

/**
 * The first course on disk, as the house frame names it in its menu: its id
 * and its name, or null when there is none. The public bar, the 404 and the
 * root layout (for the error page's bar) all ask the same question.
 */
export function firstCourse(): { id: string; name: string } | null {
  const [id] = listCourses();
  if (!id) return null;
  return { id, name: loadManifest(id).name };
}
