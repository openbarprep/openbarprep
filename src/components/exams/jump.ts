/**
 * The results screen's jump grid, and the one ordering it offers.
 *
 * Kept out of the component for the reason `keys.ts` is: a handed-in paper is
 * sixty questions with their explanations open, which is a screen tall enough
 * that scrolling it is a journey rather than a gesture. The grid at the top is
 * the map, and "Missed first" is the other way through it — both of them are
 * decisions about a score, and a decision about a score is a pure function.
 *
 * Two rules worth saying out loud, because the screen is wrong if either
 * slips:
 *
 * - A question's NUMBER is where it sits in the paper, always. The grid keeps
 *   the paper's order whatever the list under it is doing, and the anchors it
 *   points at are numbered the same way — so "Missed first" moves the blocks
 *   and moves nothing else.
 * - A blank is not an amber. The edge means "you answered this and got it
 *   wrong", which is a thing to go and read; a question never reached is a
 *   hole in the paper, and on a half-finished sitting there are forty of them
 *   — an amber wall that points at everything and therefore at nothing. So a
 *   blank cell is grey on the page's own ground: plainly not ink, plainly not
 *   a miss to study. See the amber rule in tokens.css.
 */

import type { Question } from "@/lib/content/questions";
import type { ExamScore } from "@/lib/study/exams";

/** How one question went: right, wrong, or never answered. */
export type CellState = "correct" | "missed" | "blank";

/** The two ways the question blocks can be ordered. */
export type ResultOrder = "exam" | "missed";

/** One question of the paper, with its place in it and how it went. */
export type ResultRow = { q: Question; n: number; state: CellState };

/**
 * `?order=` as an order. Anything that is not the one word we understand is
 * the paper's own order — a query string is a thing a reader can type.
 */
export function readOrder(value: unknown): ResultOrder {
  return value === "missed" ? "missed" : "exam";
}

/**
 * How many question blocks the page opens on its own.
 *
 * Sixty blocks with their explanations open is sixty questions' worth of
 * markdown parsed on every load, nine parses each: the stem, the four choices
 * and the four explanations, and it measured as the whole of the render. The
 * ten at the top are the ten a reader is going to read: in `?order=missed` they
 * are the misses themselves, which is the reading the day after an exam is for.
 * The rest fold, and `?all=1` opens the paper the way it used to open.
 */
export const OPEN_BLOCKS = 10;

/**
 * `?all=` as a yes or a no. `1` is the yes; anything else, including nothing,
 * is the folded page. One spelling, so the link the page prints is the URL a
 * reader keeps.
 */
export function readAll(value: unknown): boolean {
  return value === "1";
}

/**
 * The opening of a stem, as one line of plain text.
 *
 * What a folded row prints so the reader knows which question it is. The stems
 * are a single paragraph of 350 to 700 characters, so this is the first
 * sentence or the first `cap` characters of it, cut at a word and closed with
 * an ellipsis. Markdown marks are taken off rather than rendered: a folded row
 * is a label, and running the parser over sixty of them is the cost this whole
 * fold exists to avoid.
 */
export function stemLead(md: string, cap = 120): string {
  const flat = (md.split("\n")[0] ?? "")
    // `[text](target)` keeps its text; `**bold**`, `_em_` and `` `code` `` lose
    // their marks. Nothing else in a stem is markdown.
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (flat.length <= cap) return flat;
  const cut = flat.slice(0, cap);
  // Back up to the last word, unless that would throw away more than half of
  // what was asked for — a stem that is one very long word is better cut mid
  // word than cut to nothing.
  const space = cut.lastIndexOf(" ");
  const kept = space > cap / 2 ? cut.slice(0, space) : cut;
  return `${kept.replace(/[.,;:]$/, "")}\u2026`;
}

/** The paper, in its own order, each question with its number and its state. */
export function resultRows(questions: Question[], score: ExamScore): ResultRow[] {
  return questions.map((q, i) => {
    const answer = score.byQuestion[q.id];
    const state: CellState = answer?.correct
      ? "correct"
      : answer?.chosen
        ? "missed"
        : "blank";
    // `i + 1`, not `q.n`: the paper's own order is this array's order, and the
    // grid, the anchors and the "Question N of 60" line all have to agree.
    return { q, n: i + 1, state };
  });
}

/**
 * The blocks in the order asked for.
 *
 * Three groups, in the order a reader wants to work through them: the ones
 * answered and got wrong, then the ones never reached, then the ones got
 * right. Each group keeps the paper's own order inside itself, so a reader
 * going down the page is still walking the paper forwards.
 *
 * Missed before blank because they are different jobs. A missed question has
 * an explanation that says why the chosen letter was wrong, and that is the
 * reading the day after an exam is for; a blank has nothing to say except
 * that the clock ran out. They are banded differently on the page for the
 * same reason, and grouping them apart is that split kept in the ordering.
 */
export function inOrder(rows: ResultRow[], order: ResultOrder): ResultRow[] {
  if (order !== "missed") return rows;
  return [
    ...rows.filter((r) => r.state === "missed"),
    ...rows.filter((r) => r.state === "blank"),
    ...rows.filter((r) => r.state === "correct"),
  ];
}

/**
 * One cell's classes. The runner's own strip classes, because it is the
 * runner's own strip: a reader who has just sat the paper knows this shape,
 * and giving the same thing a second look would make it a second thing.
 */
export function cellClass(state: CellState): string {
  if (state === "correct") return "exam-cell exam-cell-done";
  // No `exam-cell-miss` here, deliberately: the amber edge is for a question
  // that was answered and got wrong.
  if (state === "blank") return "exam-cell exam-cell-blank";
  return "exam-cell exam-cell-miss";
}

/**
 * One question block's classes, which is the cell's rule said again for the
 * page under the grid: amber down a question answered and got wrong, grey
 * down one never reached, nothing down one got right.
 *
 * The band and the cell used to disagree - the grid gave a blank its own grey
 * and the block gave it the amber edge - so a half-finished paper printed the
 * heading "the ones you missed carry the amber edge" over forty-seven amber
 * bands, only three of which were a miss. One function, so they cannot.
 */
export function blockClass(state: CellState): string {
  if (state === "missed") return "exres-q exres-q-missed";
  if (state === "blank") return "exres-q exres-q-blank";
  return "exres-q";
}

/**
 * How one question went, in the words the page uses for it. One function, so
 * the block's label line, the folded row and the screen reader's cell all say
 * the same word about the same question.
 */
export function verdict(state: CellState): string {
  if (state === "blank") return "not answered";
  if (state === "missed") return "missed";
  return "correct";
}

/** What a screen reader hears on a cell. The number, then the verdict. */
export function cellLabel(row: ResultRow): string {
  return `Question ${row.n}, ${verdict(row.state)}`;
}
