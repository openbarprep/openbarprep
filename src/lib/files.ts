/**
 * The course's files folder, from the app's side: which name may be served,
 * and how big each file is.
 */

import { readFileSync } from "node:fs";
import { coursePath } from "@/lib/content/course";

/** The file `scripts/measure-pdfs.ts` writes the PDF byte counts into. */
const SIZES = "sizes.json";

/**
 * Held per folder, the way the manifests are: the downloads page reads it
 * once per row, and on the worker the page is rendered per request.
 */
const sizes = new Map<string, Record<string, number>>();

/**
 * The one check that stands between a URL segment and the file system.
 *
 * The route handler never builds a path out of what the request asked for
 * until this has said yes: the name must be one of the names the course's
 * files folder actually holds, and it must be a plain file name, with no
 * separator, no traversal and no null byte in it, and it must be a PDF. Each
 * check earns its place: the allow-list alone would still let an odd encoding
 * through on a platform that normalises differently, the character check
 * alone would serve anything that happened to sit next to the PDFs, and the
 * extension keeps a file that is not ours to hand out from becoming one.
 */
export function isAllowedFile(name: string, allowed: string[]): boolean {
  if (!name) return false;
  if (name.includes("/") || name.includes("\\")) return false;
  if (name.includes("..") || name.includes("\0") || name.includes("%")) return false;
  // The route serves one kind of file. Anything else that happens to sit in
  // the folder — a note, a script, a stray export — is not ours to hand out.
  if (!name.endsWith(".pdf")) return false;
  return allowed.includes(name);
}

/**
 * How big each of a course's PDFs is, in bytes, as `scripts/measure-pdfs.ts`
 * measured them: `{ "01-BOOK.pdf": 2249922, ... }`.
 *
 * Read from a file rather than measured with `statSync` because the downloads
 * page renders on a Cloudflare worker, and the worker has no PDFs on its
 * disk — they are served from Cloudflare's asset store instead, so a `stat`
 * there fails and every row printed "unknown". `sizes.json` is uploaded with
 * the text content, which is how a number survives the trip.
 *
 * A missing or malformed file is an empty record, not an error: the page is
 * worth serving without the sizes, and the sizes are worth nothing without
 * the page.
 */
export function fileSizes(course: string): Record<string, number> {
  const path = coursePath(course, "files", SIZES);
  const held = sizes.get(path);
  if (held) return held;
  let read: Record<string, number> = {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      read = Object.fromEntries(
        Object.entries(parsed as Record<string, unknown>).filter(
          ([, bytes]) => typeof bytes === "number" && Number.isFinite(bytes),
        ),
      ) as Record<string, number>;
    }
  } catch {
    read = {};
  }
  sizes.set(path, read);
  return read;
}
