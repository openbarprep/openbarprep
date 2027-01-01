/**
 * The jump grid's two decisions: what each cell is, and what order the blocks
 * come in.
 *
 * Both are pure functions over a score and a paper, which is the whole reason
 * they are not in the component: a results page is sixty questions with their
 * explanations open, and "which of these did I miss" must not be a thing that
 * can only be checked by looking at a screenshot of it.
 */

import { describe, it, expect } from "vitest";
import { getExam } from "@/lib/content/exams";
import type { Question } from "@/lib/content/questions";
import type { ExamScore } from "@/lib/study/exams";
import {
  cellClass,
  cellLabel,
  inOrder,
  OPEN_BLOCKS,
  readAll,
  readOrder,
  resultRows,
  stemLead,
  verdict,
} from "@/components/exams/jump";

const paper: Question[] = getExam("mpre", 1);

/** A letter this question does not call the answer. */
const wrongLetter = (q: Question) =>
  Object.keys(q.options).find((l) => l !== q.answer)!;

/**
 * A score over the real paper: the indexes named are wrong or blank, and
 * everything else was got right.
 */
function scoreOf(wrong: number[], blank: number[] = []): ExamScore {
  const byQuestion: ExamScore["byQuestion"] = {};
  paper.forEach((q, i) => {
    if (blank.includes(i)) byQuestion[q.id] = { chosen: null, correct: false };
    else if (wrong.includes(i))
      byQuestion[q.id] = { chosen: wrongLetter(q), correct: false };
    else byQuestion[q.id] = { chosen: q.answer, correct: true };
  });
  const missed = wrong.length + blank.length;
  return {
    exam: 1,
    total: paper.length,
    answered: paper.length - blank.length,
    correct: paper.length - missed,
    bySubject: [],
    elapsedSeconds: 4200,
    overtime: false,
    byQuestion,
  };
}

describe("resultRows", () => {
  const rows = resultRows(paper, scoreOf([2, 7], [4]));

  it("numbers every question by where it sits in the paper", () => {
    expect(rows).toHaveLength(paper.length);
    expect(rows.map((r) => r.n)).toEqual(paper.map((_, i) => i + 1));
  });

  it("calls a wrong answer missed, a blank blank, and the rest correct", () => {
    expect(rows[2].state).toBe("missed");
    expect(rows[7].state).toBe("missed");
    expect(rows[4].state).toBe("blank");
    expect(rows[0].state).toBe("correct");
  });

  it("treats a question the score never mentions as a blank", () => {
    const score = scoreOf([]);
    delete score.byQuestion[paper[0].id];
    expect(resultRows(paper, score)[0].state).toBe("blank");
  });
});

describe("inOrder", () => {
  const rows = resultRows(paper, scoreOf([2, 7], [4]));

  it("leaves the paper alone in its own order", () => {
    expect(inOrder(rows, "exam")).toBe(rows);
  });

  it("puts the missed first, then the blanks, then the rest", () => {
    const out = inOrder(rows, "missed");
    // 3 and 8 were answered and got wrong; 5 was never reached; 1 was right.
    expect(out.slice(0, 3).map((r) => r.n)).toEqual([3, 8, 5]);
    expect(out[3].n).toBe(1);
    // Nothing gained and nothing lost: the same paper, rearranged.
    expect([...out.map((r) => r.n)].sort((a, b) => a - b)).toEqual(
      rows.map((r) => r.n),
    );
  });

  it("keeps the paper's order inside each of the three groups", () => {
    const out = inOrder(resultRows(paper, scoreOf([9, 2], [30, 4])), "missed");
    expect(out.slice(0, 4).map((r) => r.n)).toEqual([3, 10, 5, 31]);
  });

  it("is the paper's order when nothing was missed", () => {
    const clean = resultRows(paper, scoreOf([]));
    expect(inOrder(clean, "missed").map((r) => r.n)).toEqual(
      clean.map((r) => r.n),
    );
  });
});

describe("readOrder", () => {
  it("understands one word and nothing else", () => {
    expect(readOrder("missed")).toBe("missed");
    expect(readOrder("exam")).toBe("exam");
    expect(readOrder("MISSED")).toBe("exam");
    expect(readOrder(undefined)).toBe("exam");
    expect(readOrder(["missed"])).toBe("exam");
  });
});

describe("a cell's classes and its label", () => {
  it("edges only an answered-and-wrong cell in amber", () => {
    expect(cellClass("correct")).toBe("exam-cell exam-cell-done");
    expect(cellClass("missed")).toBe("exam-cell exam-cell-miss");
    expect(cellClass("blank")).toBe("exam-cell exam-cell-blank");
  });

  it("never gives a blank the amber class, whole word", () => {
    // `toContain` on a class string would pass on `exam-cell-missed-x`, and
    // the rule here is about the class the stylesheet actually paints amber.
    const classes = cellClass("blank").split(" ");
    expect(classes).not.toContain("exam-cell-miss");
    expect(classes).toContain("exam-cell-blank");
    // The other two are what they are, checked the same way.
    expect(cellClass("missed").split(" ")).toContain("exam-cell-miss");
    expect(cellClass("correct").split(" ")).not.toContain("exam-cell-miss");
  });

  it("puts the amber on the wrong answers and nothing else", () => {
    const rows = resultRows(paper, scoreOf([2, 7], [4, 9, 11]));
    const amber = rows.filter((r) =>
      cellClass(r.state).split(" ").includes("exam-cell-miss"),
    );
    // Two wrong, three never reached: two ambers.
    expect(amber.map((r) => r.n)).toEqual([3, 8]);
  });

  it("says the number and the verdict", () => {
    const rows = resultRows(paper, scoreOf([2], [4]));
    expect(cellLabel(rows[0])).toBe("Question 1, correct");
    expect(cellLabel(rows[2])).toBe("Question 3, missed");
    expect(cellLabel(rows[4])).toBe("Question 5, not answered");
  });
});

describe("the fold", () => {
  it("opens the paper only on the one spelling", () => {
    expect(readAll("1")).toBe(true);
    // Anything else is the folded page. A query string is a thing a reader
    // can type, and one spelling is what makes the link a URL worth keeping.
    for (const wrong of ["yes", "true", "", "0", undefined, null, ["1"], 1])
      expect(readAll(wrong)).toBe(false);
  });

  it("opens ten, which is fewer than the paper", () => {
    expect(OPEN_BLOCKS).toBe(10);
    expect(OPEN_BLOCKS).toBeLessThan(paper.length);
  });

  it("says the verdict in one set of words, wherever it is said", () => {
    expect(verdict("correct")).toBe("correct");
    expect(verdict("missed")).toBe("missed");
    expect(verdict("blank")).toBe("not answered");
    // The cell label is built from the same function, so the grid and the
    // folded row cannot come to call one question two things.
    const rows = resultRows(paper, scoreOf([2], [4]));
    for (const row of rows.slice(0, 6))
      expect(cellLabel(row)).toBe(`Question ${row.n}, ${verdict(row.state)}`);
  });
});

describe("the opening of a stem", () => {
  it("gives a short stem back whole", () => {
    expect(stemLead("Attorney files a motion.")).toBe("Attorney files a motion.");
  });

  it("cuts a long one at a word and closes it", () => {
    const words = "Attorney ".repeat(40);
    const lead = stemLead(words.trim());
    expect(lead.endsWith("\u2026")).toBe(true);
    expect(lead.length).toBeLessThanOrEqual(121);
    // No half word before the ellipsis.
    expect(lead.slice(0, -1).endsWith("Attorney")).toBe(true);
  });

  it("cuts mid word rather than to nothing", () => {
    // One very long word and nowhere sensible to break: better a cut word
    // than a row that says "a…".
    const lead = stemLead("a".repeat(10) + " " + "b".repeat(200));
    expect(lead.length).toBe(121);
    expect(lead.endsWith("b\u2026")).toBe(true);
  });

  it("takes the marks off rather than rendering them", () => {
    expect(stemLead("**Attorney** files a [motion](/x) under `Rule 1.6`.")).toBe(
      "Attorney files a motion under Rule 1.6.",
    );
  });

  it("is one line, whatever the stem is", () => {
    expect(stemLead("First line.\n\nSecond paragraph.")).toBe("First line.");
    expect(stemLead("  spaced   out  \n more ")).toBe("spaced out");
  });

  it("holds for every question on the paper", () => {
    for (const q of paper) {
      const lead = stemLead(q.stem);
      expect(lead.length).toBeGreaterThan(20);
      expect(lead.length).toBeLessThanOrEqual(121);
      expect(lead).not.toContain("\n");
    }
  });

  it("respects a cap it is given", () => {
    expect(stemLead("one two three four five six", 12)).toBe("one two\u2026");
  });
});
