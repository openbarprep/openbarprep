/**
 * The results page as markup: the grid at the top, and what "Missed first"
 * and "Show all 60" do to the page under it.
 *
 * Sixty questions with their explanations open is a page tall enough that
 * nobody scrolls it twice, so the two things that make it navigable have to
 * be right: every cell points at the block it names, and the blocks keep the
 * paper's numbers however they are sorted.
 *
 * Since the fold, a third thing: ten blocks are open and fifty are folded
 * rows, and the counts over the paper are counts over all sixty whichever
 * they are. "50 missed" printed over a page showing ten of them would be the
 * fold quietly rewriting the score.
 */

import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ExamResults } from "@/components/exams/ExamResults";
import { loadManifest } from "@/lib/content/course";
import { getExam } from "@/lib/content/exams";
import type { Question } from "@/lib/content/questions";
import type { ExamScore } from "@/lib/study/exams";
import { stemLead } from "@/components/exams/jump";

const paper: Question[] = getExam("mpre", 1);
const subjects = loadManifest("mpre").subjects;

const wrongLetter = (q: Question) =>
  Object.keys(q.options).find((l) => l !== q.answer)!;

/** A handed-in paper: the indexes named are wrong or left blank. */
function scoreOf(wrong: number[], blank: number[] = []): ExamScore {
  const byQuestion: ExamScore["byQuestion"] = {};
  paper.forEach((q, i) => {
    if (blank.includes(i)) byQuestion[q.id] = { chosen: null, correct: false };
    else if (wrong.includes(i))
      byQuestion[q.id] = { chosen: wrongLetter(q), correct: false };
    else byQuestion[q.id] = { chosen: q.answer, correct: true };
  });
  return {
    exam: 1,
    total: paper.length,
    answered: paper.length - blank.length,
    correct: paper.length - wrong.length - blank.length,
    bySubject: [],
    elapsedSeconds: 4200,
    overtime: false,
    byQuestion,
  };
}

const html = (
  score: ExamScore,
  order: "exam" | "missed" = "exam",
  all = false,
) =>
  renderToStaticMarkup(
    <ExamResults
      name="Practice exam 1"
      score={score}
      questions={paper}
      subjects={subjects}
      minutes={120}
      order={order}
      all={all}
      orderHrefs={{
        exam: "/mpre/exams/1/results",
        missed: "/mpre/exams/1/results?order=missed",
      }}
      allHrefs={{
        all: "/mpre/exams/1/results?all=1",
        some: "/mpre/exams/1/results",
      }}
      againHref="/mpre/exams/1"
      backHref="/mpre/exams"
    />,
  );

/** Every cell of the jump grid, in the order it was drawn. */
const cells = (out: string) =>
  [...out.matchAll(/<a href="#q-(\d+)" class="([^"]+)"/g)].map((m) => ({
    n: Number(m[1]),
    cls: m[2],
  }));

/** The question numbers of the blocks that came back open, in page order. */
const openBlocks = (out: string) =>
  [...out.matchAll(/<article id="q-(\d+)"/g)].map((m) => Number(m[1]));

/**
 * The question numbers of the rows that came back folded, in page order.
 *
 * Read off the anchor in the body rather than off the summary, because that
 * is where the anchor has to be: a browser opens a closed `<details>` on its
 * way to a target INSIDE it, and does nothing at all for a target that is the
 * summary, since a summary was never hidden.
 */
const foldedRows = (out: string) =>
  [...out.matchAll(/<div id="q-(\d+)" class="exres-fold-body/g)].map((m) =>
    Number(m[1]),
  );

/** Every anchor a block or a row offers, open or folded, in page order. */
const landings = (out: string) =>
  [...out.matchAll(/<(?:article|div) id="q-(\d+)"/g)].map((m) => Number(m[1]));

describe("the jump grid", () => {
  const score = scoreOf([2, 7, 20], [4, 33]);
  const out = html(score);

  it("draws one cell per question, in the paper's order, each an anchor", () => {
    expect(cells(out)).toHaveLength(paper.length);
    expect(cells(out).map((c) => c.n)).toEqual(paper.map((_, i) => i + 1));
  });

  it("edges the answered-and-wrong cells in amber, and only those", () => {
    const amber = cells(out).filter((c) =>
      c.cls.split(" ").includes("exam-cell-miss"),
    );
    expect(amber.map((c) => c.n)).toEqual([3, 8, 21]);
  });

  it("leaves a question never reached grey", () => {
    const blanks = cells(out).filter((c) =>
      c.cls.split(" ").includes("exam-cell-blank"),
    );
    expect(blanks.map((c) => c.n)).toEqual([5, 34]);
    for (const c of blanks)
      expect(c.cls.split(" ")).not.toContain("exam-cell-miss");
  });

  it("fills the questions that were got right with ink and nothing else", () => {
    const ink = cells(out).filter((c) => c.cls.includes("exam-cell-done"));
    expect(ink).toHaveLength(score.correct);
    expect(ink.every((c) => !c.cls.includes("exam-cell-miss"))).toBe(true);
  });

  it("gives every cell somewhere to land, folded or open", () => {
    for (const c of cells(out)) expect(out).toContain(`id="q-${c.n}"`);
    // And exactly once each: a number that is both an open block and a folded
    // row is two elements answering to one anchor.
    expect(landings(out).slice().sort((a, b) => a - b)).toEqual(
      paper.map((_, i) => i + 1),
    );
  });

  it("is a landmark with a name, and counts misses apart from blanks", () => {
    expect(out).toContain('<nav class="exres-jump" aria-label="Questions">');
    expect(out).toContain("3 missed · 2 left blank");
    // The two are never added together: 5 would be the wrong number to print
    // over a grid with three amber cells on it.
    expect(out).not.toContain("5 missed");
  });

  it("says so plainly when a paper was sat clean", () => {
    expect(html(scoreOf([]))).toContain("nothing missed");
  });
});

describe("the order toggle", () => {
  const score = scoreOf([2, 7], [4]);

  it("offers missed-first while the paper is in its own order", () => {
    const out = html(score);
    expect(out).toContain('href="/mpre/exams/1/results?order=missed"');
    expect(out).toContain("Missed first");
  });

  it("offers the way back once it is missed-first", () => {
    const out = html(score, "missed");
    expect(out).toContain("Paper order");
    expect(out).toContain('href="/mpre/exams/1/results"');
  });

  it("moves the blocks and not the grid", () => {
    const out = html(score, "missed");
    // The grid is still the paper: 1, 2, 3, …
    expect(cells(out).map((c) => c.n).slice(0, 4)).toEqual([1, 2, 3, 4]);
    // The blocks are not: the two missed come first, then the blank, and
    // each keeps the number it has in the paper.
    expect(landings(out).slice(0, 3)).toEqual([3, 8, 5]);
    expect(out).toContain("Question 3 of 60");
  });

  it("keeps a named sitting in the link", () => {
    const out = renderToStaticMarkup(
      <ExamResults
        name="Practice exam 1"
        score={score}
        questions={paper}
        subjects={subjects}
        minutes={120}
        order="exam"
        all={false}
        orderHrefs={{
          exam: "/mpre/exams/1/results?session=abc",
          missed: "/mpre/exams/1/results?session=abc&order=missed",
        }}
        allHrefs={{
          all: "/mpre/exams/1/results?session=abc&all=1",
          some: "/mpre/exams/1/results?session=abc",
        }}
        againHref="/mpre/exams/1"
        backHref="/mpre/exams"
      />,
    );
    expect(out).toContain("session=abc&amp;order=missed");
  });
});

describe("a question block", () => {
  it("bands a wrong answer amber and a blank grey, the way the grid does", () => {
    // The blocks and the grid say the same thing now: the amber EDGE is for a
    // question answered and got wrong, and a question never reached takes the
    // grey band. The heading over them ("the ones you missed carry the amber
    // edge") is only true if nothing else carries it.
    const score = scoreOf([2, 7], [4]);
    // Every block open, so this counts the bands over the whole paper rather
    // than over the ten the fold happens to leave open.
    const out = html(score, "missed", true);
    const amber = [...out.matchAll(/class="exres-q exres-q-missed"/g)];
    const grey = [...out.matchAll(/class="exres-q exres-q-blank"/g)];
    expect(amber).toHaveLength(2);
    expect(grey).toHaveLength(1);
    // Everything else is a plain block: sixty questions, three banded.
    expect([...out.matchAll(/class="exres-q"/g)]).toHaveLength(
      score.total - 3,
    );
  });

  it("counts the blanks once, off the rows, for both places it says so", () => {
    const out = html(scoreOf([2, 7], [4]), "exam");
    // The line under the score and the line under the grid are one number.
    expect(out).toContain("1 left blank");
    expect([...out.matchAll(/1 left blank/g)]).toHaveLength(2);
  });

  it("says how each one went, in words that match its state", () => {
    const out = html(scoreOf([2], [4]), "missed", true);
    // The verdict is the last thing in the label line, after the rule cite.
    const verdicts = [
      ...out.matchAll(/<p class="qp-lab">Question (\d+) of 60([\s\S]*?)<\/p>/g),
    ].map((m) => [
      Number(m[1]),
      /(not answered|missed|correct)$/.exec(m[2])?.[1] ?? "",
    ]);
    // `?all=1`: every one of the sixty is an open block with a label line.
    expect(verdicts).toHaveLength(60);
    expect(verdicts.slice(0, 3)).toEqual([
      [3, "missed"],
      [5, "not answered"],
      [1, "correct"],
    ]);
  });

  it("says it again on a folded row, in the same words", () => {
    // Folded, the verdict is in the summary rather than in a label line — and
    // it is the same word, off the same function, for the same question.
    const out = html(scoreOf([2], [4]), "missed");
    const rows = [
      ...out.matchAll(
        /<summary class="exres-fold[\s\S]*?Question \d+ of 60[\s\S]*?<\/span>([a-z ]+)<\/span>/g,
      ),
    ];
    expect(rows).toHaveLength(50);
    // Missed-first put the two that are owed in the open ten, so every folded
    // row on this paper is one that was got right.
    expect(new Set(rows.map((m) => m[1]))).toEqual(new Set(["correct"]));
  });
});

describe("the fold", () => {
  const score = scoreOf([2, 7], [4]);

  it("opens the first ten of the order asked for and folds the rest", () => {
    const out = html(score);
    expect(openBlocks(out)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(foldedRows(out)).toHaveLength(paper.length - 10);
    expect(foldedRows(out)[0]).toBe(11);
  });

  it("puts the misses in the open ten when the order is missed-first", () => {
    const out = html(score, "missed");
    // 3 and 8 were answered and got wrong, 5 was never reached: the three the
    // day after an exam is for, open without a click.
    expect(openBlocks(out).slice(0, 3)).toEqual([3, 8, 5]);
    expect(foldedRows(out)).not.toContain(3);
    expect(foldedRows(out)).not.toContain(8);
    expect(foldedRows(out)).not.toContain(5);
  });

  it("opens every block for ?all=1, which is the page as it was", () => {
    const out = html(score, "exam", true);
    expect(openBlocks(out)).toHaveLength(paper.length);
    expect(foldedRows(out)).toEqual([]);
  });

  it("renders no explanation for a folded question", () => {
    // The whole point. Four explanations are the heaviest half of a question
    // block, and a folded row is a row, not a hidden block: the fifty that are
    // folded are not parsed, not serialised, and not in the response. Counted
    // rather than weighed, because this is the fact the page is folded FOR.
    const out = html(score);
    const explanations = [...out.matchAll(/<div class="qp-expl">/g)];
    expect(explanations).toHaveLength(10);
    expect(explanations).toHaveLength(openBlocks(out).length);
    // And with ?all=1 every one of them is back.
    expect([
      ...html(score, "exam", true).matchAll(/<div class="qp-expl">/g),
    ]).toHaveLength(paper.length);
  });

  it("is lighter than the page it folds", () => {
    // A bound, not a benchmark: the folded page must not somehow grow. The
    // measured figure on this paper is about 74% of the whole.
    expect(html(score).length).toBeLessThan(html(score, "exam", true).length * 0.8);
  });

  it("counts the misses and the blanks over all sixty, folded or not", () => {
    // The count is the paper's, never the page's. "2 missed · 1 left blank"
    // is true of the sitting whichever ten blocks happen to be open.
    for (const out of [html(score), html(score, "missed"), html(score, "exam", true)]) {
      expect(out).toContain("2 missed · 1 left blank");
      expect(out).toContain("1 left blank");
      expect(out).toContain(`<b class="exres-n">${score.correct}</b> of 60`);
    }
  });

  it("offers the way to all sixty, and the way back from it", () => {
    const folded = html(score);
    expect(folded).toContain("Show all 60");
    expect(folded).toContain('href="/mpre/exams/1/results?all=1"');
    expect(folded).toContain("The first 10 are open; 50 are folded.");
    const whole = html(score, "exam", true);
    expect(whole).toContain("Fold back to 10");
    expect(whole).toContain("All 60 open.");
  });

  it("puts the anchor inside the fold, which is what opens it", () => {
    // Measured in Chromium: a jump to `#summary` leaves the row shut and a
    // jump to `#details` leaves it shut. Only a target INSIDE the closed
    // element is opened on the way to it. So the assertion is where the id
    // is, because that placement is the behaviour.
    const out = html(score);
    expect(out).toMatch(/<div id="q-11" class="exres-fold-body/);
    expect(out).not.toMatch(/<summary id="q-\d+"/);
    expect(out).not.toMatch(/<details id="q-\d+"/);
  });

  it("gives every folded row its own way to the explanation", () => {
    const out = html(score);
    for (const n of foldedRows(out))
      expect(out).toContain(`href="/mpre/exams/1/results?all=1#q-${n}"`);
  });

  it("bands a folded row the way the grid bands its cell", () => {
    // Every question is still on the page with its verdict on it, so a reader
    // running down the left edge sees where the paper went wrong whether the
    // block is open or folded.
    const out = html(scoreOf([2, 7, 30, 44], [4, 33]));
    const banded = [
      ...out.matchAll(/<details class="exres-q( exres-q-(missed|blank))? group">/g),
    ].map((m) => m[2] ?? "correct");
    expect(banded.filter((b) => b === "missed")).toHaveLength(2); // 31, 45
    expect(banded.filter((b) => b === "blank")).toHaveLength(1); // 34
  });

  it("names the question and shows the opening of its stem", () => {
    const out = html(score);
    const rows = [...out.matchAll(/<summary class="exres-fold[\s\S]*?<\/summary>/g)];
    const first = rows[0][0];
    expect(first).toContain("Question 11 of 60");
    // Both words are in the markup; which one shows is the `[open]` attribute.
    expect(first).toContain(">Show</span>");
    expect(first).toContain(">Hide</span>");
    // The opening of the stem, as text: the row has to say which question it
    // is, and the parser is the thing the fold exists to avoid running.
    const lead = stemLead(paper[10].stem);
    expect(lead.length).toBeGreaterThan(20);
    // React escapes the apostrophes and ampersands a stem carries, so the row
    // is read back as text before it is compared.
    const text = first
      .replace(/&#x27;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&");
    expect(text).toContain(lead);
    // A label, not a rendering: the parser never ran over it.
    expect(first).not.toContain("<p>");
  });
});

/**
 * The time line. On time it is the clock against the paper's two hours. Over
 * time it says so in place of the clock: since Stage 4a a sitting left to run
 * out can be handed in from the time-ran-out screen days later, and its clock
 * ("49:12:30 of 2:00:00") is true and reads as broken.
 */
describe("the time line", () => {
  const time = (out: string) =>
    /<p class="exres-time">([\s\S]*?)<\/p>/.exec(out)![1].replace(/<[^>]+>/g, "");

  it("prints the clock against the paper's time when it was sat to time", () => {
    expect(time(html(scoreOf([])))).toBe("1:10:00 of 2:00:00");
  });

  it("prints 'handed in over time' and no clock for a paper handed in late", () => {
    const late = { ...scoreOf([], [0, 1]), elapsedSeconds: 177_150, overtime: true };
    const out = time(html(late));
    expect(out).toBe("handed in over time · 2 left blank");
    expect(out).not.toMatch(/\d+:\d\d:\d\d/);
  });
});
