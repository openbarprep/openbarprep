/**
 * The counts the front page prints, read off `FACTS.json`.
 *
 * A course with no `FACTS.json` holds nothing here rather than throwing, and
 * a product whose `desc` stops opening with a number drops its row rather
 * than printing one that is no longer true.
 */

import { describe, it, expect } from "vitest";
import { courseCounts, courseHoldings, leadingCount } from "@/lib/content/facts";

describe("courseHoldings", () => {
  it("is empty for a course that has no facts on disk", () => {
    expect(courseHoldings("no-such-course")).toEqual([]);
  });

  it("finds the five for the course that does, with the counts the README promises", () => {
    expect(courseHoldings("mpre")).toEqual([
      { noun: "chapters", count: 24 },
      { noun: "chapter-end questions", count: 240 },
      { noun: "practice bank questions", count: 602 },
      { noun: "practice exams", count: 4 },
      { noun: "flashcards", count: 342 },
    ]);
  });
});

describe("courseCounts", () => {
  // 240 at chapter ends and 602 in the bank. The exams' 240 are not in it.
  it("is the three numbers the front page prints, the exams counted once", () => {
    expect(courseCounts("mpre")).toEqual({ chapters: 24, questions: 842, exams: 4 });
  });

  it("is zeros for a course with no facts", () => {
    expect(courseCounts("no-such-course")).toEqual({ chapters: 0, questions: 0, exams: 0 });
  });
});

describe("leadingCount", () => {
  it("takes the first number of a FACTS description", () => {
    expect(leadingCount("24 chapters")).toBe(24);
    expect(leadingCount("4 timed exams, 60 questions and 120 minutes each")).toBe(4);
    expect(leadingCount("the core deck: 342 cards, one fact each")).toBe(342);
  });

  it("is nothing for a description that counts nothing", () => {
    expect(leadingCount("every rule and the chapter that teaches it")).toBe(null);
  });
});
