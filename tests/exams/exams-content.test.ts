import { describe, it, expect } from "vitest";
import {
  EXAM_MINUTES,
  examPaper,
  getExam,
  getExams,
  stripForExam,
} from "@/lib/content/exams";

/**
 * The four papers, as the sims tier writes them.
 *
 * The one thing this file is really for is the last test: an `ExamQuestion`
 * is what a timed exam sends to the browser, and the answer must not be in
 * it. Asserting the keys EXACTLY is what makes that a rule rather than a
 * hope — a spread of the whole question would pass a "has no `answer` key"
 * check the day somebody renames the field.
 */
describe("the exam papers", () => {
  it("is four papers of sixty, a then b then c, named for their number", () => {
    const exams = getExams("mpre");
    expect(exams.map((e) => e.n)).toEqual([1, 2, 3, 4]);
    expect(exams[0]).toEqual({
      n: 1,
      name: "Practice exam 1",
      count: 60,
      minutes: 120,
    });
    expect(EXAM_MINUTES).toBe(120);
    for (const exam of exams) expect(exam.count).toBe(60);
  });

  it("reads one paper as sixty questions, part a before part b before part c", () => {
    const paper = getExam("mpre", 1);
    expect(paper).toHaveLength(60);
    // `sim-1-a.yaml` holds the first 26, `sim-1-b.yaml` and `sim-1-c.yaml`
    // the rest.
    expect(paper[0].id).toBe("sim1-01");
    expect(paper[25].id).toBe("sim1-26");
    expect(paper[26].id).toBe("sim1-27");
    expect(new Set(paper.map((q) => q.id)).size).toBe(60);
  });

  it("hands back a copy, so a caller that sorts it sorts nothing else", () => {
    const first = getExam("mpre", 2);
    first.reverse();
    expect(getExam("mpre", 2)[0].id).not.toBe(first[0].id);
  });

  it("has no paper 5, and no paper 0", () => {
    expect(getExam("mpre", 5)).toEqual([]);
    expect(getExam("mpre", 0)).toEqual([]);
  });

  it("strips a question to exactly four fields, and the answer is not one", () => {
    const q = getExam("mpre", 1)[0];
    const stripped = stripForExam(q, 1);
    // Exactly these keys, in this order. Nothing else may ride along.
    expect(Object.keys(stripped)).toEqual(["id", "stem", "options", "n"]);
    expect(stripped).toEqual({
      id: q.id,
      stem: q.stem,
      options: q.options,
      n: 1,
    });
    // The three fields that would give the paper away, named so a rename
    // cannot quietly reintroduce one.
    for (const key of ["answer", "why_right", "why_wrong"])
      expect(key in stripped).toBe(false);
    // And the options object is a copy: the loader holds the parse.
    expect(stripped.options).not.toBe(q.options);
  });

  it("numbers the paper 1 to 60 and carries no answer anywhere in it", () => {
    const paper = examPaper("mpre", 3);
    expect(paper).toHaveLength(60);
    expect(paper.map((q) => q.n)).toEqual(
      Array.from({ length: 60 }, (_, i) => i + 1),
    );
    const keys = new Set(paper.flatMap((q) => Object.keys(q)));
    expect([...keys].sort()).toEqual(["id", "n", "options", "stem"]);
  });

  /**
   * A copy every call, for the reason `getExam` gives.
   *
   * The paper is cached, so without the copy every caller holds the SAME
   * array — and one of them sorting or reversing it hands the next reader a
   * shuffled exam whose question 1 is not question 1.
   */
  it("hands out a fresh array, so a caller cannot reorder the paper", () => {
    const mine = examPaper("mpre", 1);
    mine.reverse();
    const theirs = examPaper("mpre", 1);
    expect(theirs).not.toBe(mine);
    expect(theirs.map((q) => q.n)).toEqual(
      Array.from({ length: theirs.length }, (_, i) => i + 1),
    );
  });
});
