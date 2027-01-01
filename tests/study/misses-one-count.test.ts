/**
 * One misses count, on every screen that prints one.
 *
 * `listMisses` is every question whose latest answer is wrong; `practiceMisses`
 * is the subset a reader can actually work through, because `questionsById`
 * holds the chapter-end and bank tiers and the exam tier is deliberately not in
 * it. The misses page applied that rule when turning ids back into questions,
 * and applied it nowhere else — so Today said "Misses to fix: 22" and Progress
 * said "Misses 22" over a link to a page that listed 18.
 *
 * The behaviour is pinned by real tests elsewhere:
 * `attempts.test.ts` on the two functions, `plan-progress.test.ts` on Today's
 * row, `progress.test.ts` on the summary. This file covers what those cannot
 * reach: the practice hub's `standing()` is a private function inside a page
 * module and the misses page is a server component that opens a database, so
 * neither can be called from a unit test without restructuring a page to suit
 * its test.
 *
 * So this is an absence test on the source, in the manner of
 * `tests/app/no-em-dash.test.ts`: no screen reaches for the tier-blind list.
 * It cannot prove the hub prints 1. It can prove the hub is reading the
 * function that returns 1, and it is the thing that fails the day somebody
 * types `listMisses` back into a page — which is exactly how this drifted the
 * first time.
 *
 * `cards.ts` is the deliberate exception and is asserted as one: the card queue
 * floats the cards on a shaky rule to the front, and a rule shaken on a
 * practice exam is as shaky as one shaken in a round.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/** Every place a misses count reaches a reader. */
const DISPLAY_SITES = [
  "src/lib/study/plan-progress.ts",
  "src/lib/study/progress.ts",
  "src/app/(study)/[course]/practice/page.tsx",
  "src/app/(study)/[course]/practice/misses/page.tsx",
];

/** The file with a reason to keep the tier-blind list. */
const TIER_BLIND = "src/lib/study/cards.ts";

/**
 * The file with comments and block comments blanked, so a function named in an
 * explanation is not read as a call. Blanked rather than deleted, so a line
 * number in a failure is the line number in the file.
 */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, (m) => " ".repeat(m.length));
}

describe("every screen that prints a misses count", () => {
  for (const path of DISPLAY_SITES) {
    it(`${path} calls practiceMisses and not listMisses`, () => {
      const src = code(path);
      expect(src).toMatch(/\bpracticeMisses\s*\(/);
      expect(src).not.toMatch(/\blistMisses\s*\(/);
    });
  }
});

describe("the card queue", () => {
  it("keeps the tier-blind list on purpose", () => {
    const src = code(TIER_BLIND);
    expect(src).toMatch(/\blistMisses\s*\(/);
    expect(src).not.toMatch(/\bpracticeMisses\s*\(/);
  });
});

describe("the scanner itself", () => {
  it("does not count a name inside a comment as a call", () => {
    // `attempts.ts` names `practiceMisses` in the comment above `listMisses`
    // and defines both; with comments left in, this file's own rule would call
    // every display site a failure for the wrong reason.
    const raw = readFileSync("src/lib/study/attempts.ts", "utf8");
    expect(raw).toContain("See `practiceMisses`");
    expect(code("src/lib/study/attempts.ts")).not.toContain(
      "See `practiceMisses`",
    );
  });
});
