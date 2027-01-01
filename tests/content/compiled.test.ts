/**
 * The compiled course must be exactly what parsing the sources gives.
 *
 * `scripts/compile-content.ts` runs the loaders' own parsers, so in principle
 * it cannot drift — but "in principle" is what a build-time cache always says
 * right up until a reader is served last week's book. So the test reads the
 * whole course both ways in one process and compares, and a second pair of
 * tests pins the safety net: a compiled folder that no longer matches its
 * sources is ignored, not served.
 */

import { afterAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  COMPILED_VERSION,
  hashGroup,
  resetCompiledEnabled,
  setCompiledEnabled,
} from "@/lib/content/compiled";
import { resetCourseRoot, setCourseRoot } from "@/lib/content/course";
import {
  TIERS,
  clearContentCache,
  getChapter,
  getChapterList,
  getQuestionsByTier,
  tierFiles,
} from "@/lib/content/loaders";
import { getPlans } from "@/lib/content/plans";
import { getCards } from "@/lib/content/practice";

const CHAPTERS = Array.from({ length: 24 }, (_, i) => i + 1);

/** The whole course, read with compiled reads on or off. */
function readCourse(compiled: boolean) {
  setCompiledEnabled(compiled);
  clearContentCache();
  return {
    tiers: TIERS.map((t) => tierFiles("mpre", t)),
    cards: getCards("mpre"),
    plans: getPlans("mpre"),
    list: getChapterList("mpre"),
    chapters: CHAPTERS.map((n) => getChapter("mpre", n)),
  };
}

afterAll(() => {
  resetCompiledEnabled();
  resetCourseRoot();
  clearContentCache();
});

describe("compiled content", () => {
  it("reads back exactly what parsing the sources produces", () => {
    const fromJson = readCourse(true);
    const fromSources = readCourse(false);

    // Assert the shape is populated before asserting the two agree — two
    // empty readings are equal, and would tell us nothing.
    expect(fromSources.tiers.flatMap((t) => t.flatMap((f) => f.questions))).toHaveLength(1082);
    expect(fromSources.cards).toHaveLength(342);
    expect(fromSources.plans).toHaveLength(4);
    expect(fromSources.list).toHaveLength(24);
    expect(fromSources.chapters.every((c) => c && c.screens.length > 0)).toBe(true);

    expect(fromJson).toEqual(fromSources);
  });
});

/* ── the staleness net ─────────────────────────────────────────────────── */

const QUESTION = (id: string) => `questions:
  - id: ${id}
    chapter: 09-ch07.md
    section: "7.1"
    stem: Which is it?
    options: { A: one, B: two, C: three, D: four }
    answer: A
    why_right: Because.
    why_wrong: { B: "no", C: "no", D: "no" }
`;

/**
 * A course folder with one bank question and a `compiled/` folder claiming a
 * different one, so which of the two comes back says which was read.
 */
function fixture(hash: (root: string) => string): string {
  const root = mkdtempSync(join(tmpdir(), "obr-compiled-"));
  const course = join(root, "mpre");
  mkdirSync(join(course, "questions", "bank"), { recursive: true });
  mkdirSync(join(course, "compiled"), { recursive: true });
  writeFileSync(join(course, "questions", "bank", "round-01.yaml"), QUESTION("from-source"));
  writeFileSync(
    join(course, "compiled", "questions-bank.json"),
    `${JSON.stringify({
      files: [{ file: "round-01.yaml", questions: [{ id: "from-compiled" }] }],
    })}\n`,
  );
  writeFileSync(
    join(course, "compiled", "manifest.json"),
    `${JSON.stringify({ version: COMPILED_VERSION, course: "mpre", groups: { bank: hash(root) } })}\n`,
  );
  return root;
}

/** Read the bank's one question id under `root`, with compiled reads on. */
function bankId(root: string): string {
  setCourseRoot(root);
  setCompiledEnabled(true);
  clearContentCache();
  return getQuestionsByTier("mpre", "bank")[0].id;
}

describe("a compiled folder that does not match its sources", () => {
  it("is used when the hash agrees", () => {
    const root = fixture((r) => {
      setCourseRoot(r);
      return hashGroup("mpre", "bank");
    });
    try {
      expect(bankId(root)).toBe("from-compiled");
    } finally {
      resetCourseRoot();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("is ignored when the hash does not, and the sources are parsed instead", () => {
    const root = fixture(() => "not the hash of anything");
    try {
      expect(bankId(root)).toBe("from-source");
    } finally {
      resetCourseRoot();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
