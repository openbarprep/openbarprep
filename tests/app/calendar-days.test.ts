/**
 * No screen works out "today" from UTC.
 *
 * Every calendar day on this site is the reader's own, taken from the zone
 * they saved at onboarding (`todayIn(tz)`) — and `new Date().toISOString()
 * .slice(0, 10)` is the one line that quietly makes it UTC instead. It reads
 * as harmless and it is not: a reader in Kolkata would be told nothing is due
 * for the first five and a half hours of their day, and Today and the cards
 * hub would disagree about what day it is on the same screen refresh.
 *
 * This is the only check that can see the absence. A screen gate sees what
 * changed; this sees the line coming back anywhere in the source, in a route
 * or a helper nobody thought to look at.
 *
 * It reads `src/app`, `src/lib` and `src/components`, because the line is no
 * safer in a helper than it is in a page — a helper is worse, since several
 * screens then share the wrong day. One file is allowed to write it:
 * `src/lib/dates.ts`, which is where the site's day arithmetic lives and where
 * the slice is deliberate.
 */

import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOTS = ["app", "lib", "components"].map((d) =>
  join(process.cwd(), "src", d),
);

/**
 * The one legitimate user of the slice: `dates.ts` builds a day string from a
 * timestamp it has already shifted into the reader's zone, so the UTC read is
 * the right read there. Paths are relative to the repo root, `/` separated.
 */
const ALLOWED = ["src/lib/dates.ts"];

/** Every `.ts`/`.tsx` file under a directory, at any depth. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

/** `toISOString().slice(0, 10)`, however it is spaced. */
const UTC_DAY = /toISOString\(\)\s*\.\s*slice\(\s*0\s*,\s*10\s*\)/;

describe("calendar days under src", () => {
  const files = ROOTS.flatMap(sources).map((f) =>
    f.slice(process.cwd().length + 1).split(/[\\/]/).join("/"),
  );

  it("finds the source files it means to look at", () => {
    expect(files.length).toBeGreaterThan(10);
    for (const root of ["src/app/", "src/lib/", "src/components/"]) {
      expect(files.some((f) => f.startsWith(root))).toBe(true);
    }
  });

  it("every allow-listed file is still there and still needs the allowance", () => {
    for (const path of ALLOWED) {
      expect(files).toContain(path);
      expect(UTC_DAY.test(readFileSync(join(process.cwd(), path), "utf8"))).toBe(
        true,
      );
    }
  });

  it("never cuts a day out of a UTC timestamp", () => {
    const guilty = files
      .filter((f) => !ALLOWED.includes(f))
      .filter((f) => UTC_DAY.test(readFileSync(join(process.cwd(), f), "utf8")));
    expect(guilty).toEqual([]);
  });
});
