/**
 * The two halves of the repository do not import each other at runtime.
 *
 * `repo.ts` ends by re-exporting `drizzleRepo` from `repo-drizzle.ts`, so any
 * runtime import pointing back the other way closes a circle: whichever module
 * is loaded second is handed a half-built copy of the first. It survived for a
 * while because the one value crossing the circle (`EMPTY_PROFILE`) was only
 * read inside a method body, long after both modules had finished loading —
 * and it would have stopped surviving the first time someone read it at the
 * top level instead.
 *
 * `EMPTY_PROFILE` and `Profile` now live in `./profile`, which imports nothing
 * from this folder. This test is what keeps them there: it reads the source and
 * fails if a value ever comes back from `./repo`.
 *
 * A type-only import is allowed and is not a cycle — `import type` is erased
 * before the file ever runs, so nothing is loaded and nothing is half-built.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DRIZZLE = join(process.cwd(), "src", "lib", "study", "repo-drizzle.ts");
const PROFILE = join(process.cwd(), "src", "lib", "study", "profile.ts");

/** Every import statement in a source file, as written. */
function imports(source: string): string[] {
  return source.match(/^import\s[\s\S]*?from\s+"[^"]+";/gm) ?? [];
}

/** The module specifier an import statement names. */
function target(statement: string): string {
  return /from\s+"([^"]+)";/.exec(statement)![1];
}

describe("the repository has no import cycle", () => {
  const drizzle = readFileSync(DRIZZLE, "utf8");

  it("reads the file it means to read", () => {
    expect(imports(drizzle).length).toBeGreaterThan(3);
  });

  it("repo-drizzle.ts takes no value from ./repo", () => {
    const guilty = imports(drizzle)
      .filter((s) => target(s) === "./repo")
      .filter((s) => !/^import\s+type\s/.test(s));
    expect(guilty).toEqual([]);
  });

  it("profile.ts imports nothing from this folder", () => {
    const leaf = imports(readFileSync(PROFILE, "utf8"));
    expect(leaf.filter((s) => target(s).startsWith("."))).toEqual([]);
  });
});
