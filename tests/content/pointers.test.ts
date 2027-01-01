import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { screenForPointer } from "@/lib/content/pointers";
import {
  clearContentCache,
  countQuestions,
  getChapter,
  getChapterList,
  getQuestions,
} from "@/lib/content/loaders";
import { validateCourse } from "@/lib/content/validate";

beforeEach(() => clearContentCache());

describe("screenForPointer", () => {
  it("sends a pointer at a group H2 to the group's first section", () => {
    expect(screenForPointer(["7.1", "7.2.1", "7.2.2"], "7.2")).toBe("7.2.1");
  });

  it("takes the exact screen when there is one", () => {
    expect(screenForPointer(["7.1", "7.2.1", "7.2.2"], "7.2.2")).toBe("7.2.2");
  });

  it("prefers the deepest screen when an H2 has a screen and children", () => {
    expect(screenForPointer(["13.2", "13.2.1"], "13.2.1")).toBe("13.2.1");
    expect(screenForPointer(["13.2", "13.2.1"], "13.2")).toBe("13.2");
  });

  it("is null when the pointer names nothing in the chapter", () => {
    expect(screenForPointer(["7.1", "7.2.1"], "7.9")).toBeNull();
    expect(screenForPointer([], "7.1")).toBeNull();
  });
});

describe("every question lands on exactly one screen", () => {
  const chapters = getChapterList("mpre");

  it("sums the per-section counts to the chapter's own count, 240 in all", () => {
    let total = 0;
    for (const { no, questionCount } of chapters) {
      const screens = getChapter("mpre", no)!.screens.filter(
        (s) => s.kind === "section",
      );
      const summed = screens.reduce(
        (n, s) => n + countQuestions("mpre", no, s.id),
        0,
      );
      expect(summed, `chapter ${no}`).toBe(questionCount);
      total += questionCount;
    }
    expect(chapters).toHaveLength(24);
    expect(total).toBe(240);
  });

  it("still validates the real course with no errors", () => {
    expect(validateCourse("mpre").errors).toEqual([]);
  });
});

describe("getQuestions", () => {
  /** The chapter-end ids the file itself lists against a section. */
  function idsFor(section: string): string[] {
    const doc = load(
      readFileSync("courses/mpre/questions/chapter-end/09-ch07.yaml", "utf8"),
    ) as { questions: { id: string; section: string }[] };
    return doc.questions.filter((q) => q.section === section).map((q) => q.id);
  }

  it("returns 7.1's chapter-end questions whole, in file order", () => {
    const got = getQuestions("mpre", 7, "7.1");
    expect(got.map((q) => q.id)).toEqual(idsFor("7.1"));
    expect(got.length).toBeGreaterThan(0);
    const first = got[0];
    expect(first.section).toBe("7.1");
    expect(first.primary_rule).toBe("1.6(a)");
    expect(first.call_family).toBe("discipline");
    expect(first.difficulty).toBe(1);
    expect(first.stem).toContain("Attorney");
    expect(Object.keys(first.options).sort()).toEqual(["A", "B", "C", "D"]);
    expect(first.answer).toBe("C");
    expect(first.why_right).toContain("Rule 1.6(a)");
    expect(Object.keys(first.why_wrong).length).toBe(3);
  });

  it("gives a screen with no chapter-end questions an empty list", () => {
    expect(getQuestions("mpre", 7, "7.9")).toEqual([]);
    expect(getQuestions("mpre", 99, "99.1")).toEqual([]);
  });
});
