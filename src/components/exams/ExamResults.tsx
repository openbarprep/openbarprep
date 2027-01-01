import Link from "next/link";
import { Explanation } from "@/components/practice/Explanation";
import { InlineMarkdown, Markdown } from "@/lib/content/markdown";
import type { Subject } from "@/lib/content/course";
import type { Question } from "@/lib/content/questions";
import type { ExamScore } from "@/lib/study/exams";
import {
  blockClass,
  cellClass,
  cellLabel,
  inOrder,
  OPEN_BLOCKS,
  resultRows,
  stemLead,
  verdict,
  type ResultOrder,
  type ResultRow,
} from "./jump";
import { clockLong } from "./keys";

/**
 * A handed-in paper, read back.
 *
 * Three things in order, because that is the order a reader wants them in:
 * the score, where it came from by subject, and then the questions with their
 * four-way explanations open. The explanations are the whole point of sitting
 * a practice exam — the schedules give the day after each exam to reading
 * them — so the ones a reader came for are open when the page arrives.
 *
 * THE FIRST TEN, AND THE FOLD. Sixty of those blocks is sixty questions'
 * worth of markdown parsed on every load: the stem, four choices and four
 * explanations each, and measured on this machine it was 95% of the render
 * (43 ms, 191 KB of markup, before the framework has serialised any of it).
 * On the worker that page cost about 900 ms of CPU, an order of magnitude
 * above every other route on the site, and it had no headroom left in bytes
 * either. So `OPEN_BLOCKS` of them are open and the rest are folded: a row
 * with the question's number, the opening of its stem, how it went, and a
 * "Show" that opens the question and its choices. A native `<details>`, so
 * the fold costs no JavaScript and works on a page that never hydrates.
 *
 * The four explanations are not inside the fold. They are the half of the
 * cost this exists to avoid, and a reader who wants all sixty of them has two
 * one-click routes to them: "Missed first", which puts the ones worth reading
 * INTO the open ten, and "Show all 60", which is the page as it was. Every
 * folded row carries the second of those as a link of its own, so the
 * explanation for one question is one click from the row that names it.
 *
 * The `Explanation` component is phase 3's, unchanged: the reason C is right
 * and the reasons A, B and D are not is the same paragraph whether it is read
 * at the end of a section, in a round, or here. What this screen adds is the
 * amber edge down the ones that were missed, so a reader can go down the
 * paper reading only those.
 *
 * And the two ways of finding them, because sixty of those blocks is a page
 * tall enough that scrolling it is a journey. The grid under the score is the
 * runner's own sixty-cell strip, read back: ink for what was got right, the
 * amber edge for what was not, and every cell an anchor into the block it
 * names. "Missed first" is the other way through — a link, not a control,
 * because the reorder happens on the server and the URL is then the thing a
 * reader can keep. The grid itself never reorders: it is the paper, and the
 * paper's order is the one fact on this screen that cannot move.
 *
 * A server component: nothing on it moves, and the fold moves without it.
 */

export type ExamResultsProps = {
  /** `Practice exam 1`. */
  name: string;
  score: ExamScore;
  /** The paper, whole and in order — the server's copy, with the answers. */
  questions: Question[];
  /** The manifest's subjects, in the order `score.bySubject` indexes them. */
  subjects: Subject[];
  /** How long the paper was meant to take, for the line under the score. */
  minutes: number;
  /** Which order the question blocks come in. The grid ignores it. */
  order: ResultOrder;
  /** `?all=1`: every block open, which is the page as phase 4 shipped it. */
  all: boolean;
  /** This same page in each order, with whatever else was in the URL kept. */
  orderHrefs: { exam: string; missed: string };
  /**
   * This same page with every block open, and the same page folded again —
   * the order and the sitting kept in both.
   */
  allHrefs: { all: string; some: string };
  /** `/mpre/exams/1` — a fresh sitting, because the last one is closed. */
  againHref: string;
  backHref: string;
};

/** The letter's row, marked the way the question player marks a checked one. */
function rowClass(question: Question, letter: string, chosen: string): string {
  if (letter === question.answer) return "qp-row qp-row-correct";
  if (letter === chosen) return "qp-row qp-row-chosen-wrong";
  return "qp-row qp-row-out";
}

function markFor(question: Question, letter: string, chosen: string): string {
  if (letter === question.answer)
    return letter === chosen ? "Your answer · correct" : "Correct";
  return letter === chosen ? "Your answer" : "";
}

/**
 * One question, whole: the label line, the stem, the four choices marked, and
 * the four-way explanation. What the page has always printed sixty of.
 */
function QuestionBlock({
  row,
  total,
  chosen,
}: {
  row: ResultRow;
  total: number;
  chosen: string;
}) {
  const { q, n, state } = row;
  return (
    <article
      // The paper's number, not this list's: an anchor that moved with the
      // ordering would send the grid somewhere else every time a reader
      // pressed "Missed first".
      id={`q-${n}`}
      className={blockClass(state)}
    >
      <p className="qp-lab">
        Question {n} of {total}
        {q.primary_rule && (
          <>
            <span className="qp-sep"> · </span>Rule {q.primary_rule}
          </>
        )}
        <span className="qp-sep"> · </span>
        {verdict(state)}
      </p>
      <div className="qp-stem">
        <Markdown md={q.stem} />
      </div>
      <Choices q={q} chosen={chosen} />
      <Explanation question={q} chosen={chosen} />
    </article>
  );
}

/** The four choices, marked the way the question player marks a checked one. */
function Choices({ q, chosen }: { q: Question; chosen: string }) {
  return (
    <div className="qp-choices">
      {Object.keys(q.options).map((letter) => (
        <div key={letter} className={rowClass(q, letter, chosen)}>
          <span className="qp-ltr">{letter}</span>
          <span className="qp-txt">
            <InlineMarkdown md={q.options[letter] ?? ""} />
          </span>
          <span className="qp-mk">
            {letter === q.answer && (
              <span aria-hidden="true" className="qp-tick">
                ✓{" "}
              </span>
            )}
            {markFor(q, letter, chosen)}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * One question, folded.
 *
 * The summary is the row a reader scans: the number, how it went, and enough
 * of the stem to know which question it is. Open, it prints the stem and the
 * four choices with the answer and the reader's letter marked.
 *
 * WHERE THE ANCHOR GOES, and it is not obvious. A browser asked to scroll to a
 * target that is inside a closed `<details>` opens the `<details>` on the way,
 * which is what makes a jump from the grid work with no JavaScript in it. A
 * target that is the SUMMARY does not: the summary is never hidden, so there
 * is nothing for the browser to open, and the row is left folded with the
 * reader looking at it. Measured in Chromium on 2026-09-17, all three
 * placements: `#summary` leaves it shut, `#details` leaves it shut, and an id
 * on an element in the body opens it. So `q-N` is on the body, and the body
 * carries scroll margin enough for the shell header, the sticky grid and the
 * summary row above it, so the row that names the question stays on screen.
 *
 * The four explanations are not here: they are half the cost of this page, and
 * the link at the foot of the row opens this same question with all sixty
 * blocks open.
 */
function FoldedRow({
  row,
  total,
  chosen,
  allHref,
}: {
  row: ResultRow;
  total: number;
  chosen: string;
  allHref: string;
}) {
  const { q, n, state } = row;
  return (
    <details className={`${blockClass(state)} group`}>
      {/* The classes are utilities rather than a rule in `exams.css`: the fold
          is new markup and the stylesheets belong to another hand this week.
          `exres-fold` and `exres-fold-body` carry no rule today and are the
          hooks for one.

          `list-none` and the webkit marker: a `<summary>` set to `flex` drops
          its own triangle in Chrome, and Safari needs telling. "Show" is the
          affordance either way, and it is the word the row promises. */}
      <summary className="exres-fold flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1 [&::-webkit-details-marker]:hidden">
        <span className="font-mono text-11 text-g600">
          Question {n} of {total}
          <span className="qp-sep"> · </span>
          {verdict(state)}
        </span>
        <span className="min-w-0 flex-1 text-15 text-g700">
          {stemLead(q.stem)}
        </span>
        {/* The word the row promises, and the word it promises once it is
            open. `group-open:` is the `[open]` attribute on the `<details>`
            above, so the swap is the cascade and not a listener. */}
        <span className="ml-auto font-mono text-11 text-g600 underline decoration-g400 underline-offset-2">
          <span className="group-open:hidden">Show</span>
          <span className="hidden group-open:inline">Hide</span>
        </span>
      </summary>
      {/* `scroll-mt-*` is `.exres-q`'s own `scroll-margin-top` with the summary
          row added to it: 80px of sticky shell header becomes 128, and the
          176 that clears the sticky jump grid from 1180 up becomes 224, so
          the row that names the question is still on screen under them. */}
      <div
        id={`q-${n}`}
        className="exres-fold-body mt-5 scroll-mt-32 [@media(min-width:1180px)]:scroll-mt-56"
      >
        <div className="qp-stem">
          <Markdown md={q.stem} />
        </div>
        <Choices q={q} chosen={chosen} />
        <p className="qp-lab mt-4">
          <Link className="exres-order" href={`${allHref}#q-${n}`}>
            Read why, with every question open
          </Link>
        </p>
      </div>
    </details>
  );
}

export function ExamResults({
  name,
  score,
  questions,
  subjects,
  minutes,
  order,
  all,
  orderHrefs,
  allHrefs,
  againHref,
  backHref,
}: ExamResultsProps) {
  // The paper in its own order, once: the grid reads it, the blocks are it
  // rearranged, and the count of missed cells is read off the same list — so
  // the three of them cannot disagree about what happened.
  const rows = resultRows(questions, score);
  const shown = inOrder(rows, order);
  // Counted the way the cells are drawn: a miss is a question answered and got
  // wrong, and a blank is its own thing said in its own words — the same split
  // the line above the grid makes ("47 left blank"). Folding the two together
  // would print "48 missed" over a grid with one amber cell on it.
  const missed = rows.filter((r) => r.state === "missed").length;
  const blank = rows.filter((r) => r.state === "blank").length;
  // The first ten OF THE ORDER ASKED FOR, so "Missed first" puts the misses in
  // the open ten. `?all=1` opens the lot, and a paper with ten questions or
  // fewer has nothing to fold and is never offered the link.
  const open = all ? shown.length : Math.min(OPEN_BLOCKS, shown.length);
  const folds = shown.length - open;

  return (
    <div className="exres">
      <p className="label">Results</p>
      <h1 className="exres-h">
        {name} <span aria-hidden="true">·</span>{" "}
        <b className="exres-n">{score.correct}</b> of {score.total}
      </h1>
      <p className="exres-time">
        {/* Both halves in the same shape, hours and all. `1:44 of 100
            minutes` was two units in one sentence and read as an hour and
            three quarters against a hundred minutes.

            A paper handed in over time says so in place of the clock. Since
            Stage 4a a sitting left to run out can be handed in from the
            time-ran-out screen days later, and "49:12:30 of 2:00:00" is
            true and reads as broken. The minutes past the clock were never
            the reader's working time anyway. */}
        {score.overtime ? (
          <>
            handed in <b className="exres-over">over time</b>
          </>
        ) : (
          <>
            {clockLong(score.elapsedSeconds)} of {clockLong(minutes * 60)}
          </>
        )}
        {/* `blank`, not `score.total - score.answered`: the same number this
            screen prints under the grid, off the same row scan. Two counts of
            one thing is two chances to disagree. */}
        {blank > 0 && (
          <>
            <span className="qp-sep"> · </span>
            {blank} left blank
          </>
        )}
      </p>

      <nav className="exres-jump" aria-label="Questions">
        <div className="exam-strip">
          {rows.map((r) => (
            <a
              key={r.q.id}
              href={`#q-${r.n}`}
              className={cellClass(r.state)}
              aria-label={cellLabel(r)}
            >
              <span aria-hidden="true">{r.n}</span>
            </a>
          ))}
        </div>
        <p className="exres-jump-l">
          {missed === 0 && blank === 0
            ? "nothing missed"
            : [
                missed > 0 ? `${missed} missed` : null,
                blank > 0 ? `${blank} left blank` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
          <span className="qp-sep"> · </span>
          <Link
            className="exres-order"
            href={order === "missed" ? orderHrefs.exam : orderHrefs.missed}
          >
            {order === "missed" ? "Paper order" : "Missed first"}
          </Link>
        </p>
      </nav>

      <section className="exres-blk" aria-labelledby="exres-subjects">
        <h2 className="subj-h">
          <span id="exres-subjects">By subject</span>
          <span className="subj-band">what this paper asked, and how it went</span>
        </h2>
        {score.bySubject.map((row) => {
          const subject = subjects[row.subject];
          if (!subject) return null;
          return (
            <div className="exres-row" key={subject.name}>
              <span className="exres-subj">{subject.name}</span>
              <span className="prac-m">{subject.band} of the exam</span>
              <span className="prac-m exres-score">
                {row.of === 0 ? (
                  <i>not on this paper</i>
                ) : (
                  <>
                    {row.correct} of {row.of}
                  </>
                )}
              </span>
            </div>
          );
        })}
      </section>

      <section className="exres-blk" aria-labelledby="exres-questions">
        <h2 className="subj-h">
          <span id="exres-questions">Every question</span>
          <span className="subj-band">
            {order === "missed"
              ? "missed first, then the ones left blank"
              : "the ones still owed carry the amber edge"}
          </span>
        </h2>
        {folds > 0 || all ? (
          <p className="qp-lab exres-open-l mt-4">
            {all
              ? `All ${score.total} open.`
              : `The first ${open} are open; ${folds} are folded.`}
            <span className="qp-sep"> · </span>
            <Link
              className="exres-order"
              href={all ? allHrefs.some : allHrefs.all}
            >
              {all ? `Fold back to ${OPEN_BLOCKS}` : `Show all ${score.total}`}
            </Link>
          </p>
        ) : null}
        {shown.slice(0, open).map((row) => (
          <QuestionBlock
            key={row.q.id}
            row={row}
            total={score.total}
            chosen={score.byQuestion[row.q.id]?.chosen ?? ""}
          />
        ))}
        {shown.slice(open).map((row) => (
          <FoldedRow
            key={row.q.id}
            row={row}
            total={score.total}
            chosen={score.byQuestion[row.q.id]?.chosen ?? ""}
            allHref={allHrefs.all}
          />
        ))}
      </section>

      <div className="run-outs exres-outs">
        <Link className="run-out run-out-lead" href={againHref}>
          Sit it again
        </Link>
        <Link className="run-out run-out-quiet" href={backHref}>
          Back to the exams
        </Link>
      </div>
    </div>
  );
}
