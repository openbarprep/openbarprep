import Link from "next/link";
import type { Question } from "@/lib/content/questions";

/**
 * One bank round's row on the Practice list, and the two small pieces every
 * row on that page shares.
 *
 * Out of the page's own file so both readers get the same row: the server
 * draws it for a signed-in reader, whose standing it has read, and
 * `VisitorRounds` draws it in the browser for a visitor.
 */

/*
 * Every row is a link NAMED by its number and title, with its facts as
 * the description (F2-19 in the October audit): read whole, a screen reader
 * said "R1 Confidentiality and privilege 61 questions read first: chapter 7
 * Run" for each of ten rows. The word "Run" is left out of both: it says
 * what a link does, which the link already is.
 */

/**
 * The word that says what clicking a row does, with the arrow that appears
 * when the row is under the pointer. Grey enough to stay quiet, dark enough
 * to be read: `--g700` is 8.6:1 on paper where the `--g400` it was is 2.5:1.
 */
export function Go({ word }: { word: string }) {
  return (
    <span className="prac-go">
      {word}
      <span aria-hidden="true" className="prac-go-arw">
        →
      </span>
    </span>
  );
}

/** `400 questions`, `1 question`. */
export function questions(n: number) {
  return `${n} ${n === 1 ? "question" : "questions"}`;
}

/** What the row says about its round. */
export type RoundFacts = { n: number; name: string; count: number; readFirst: number };

/** How the round stands for this reader. */
export type RoundStanding = { answered: number; correct: number; done: boolean };

/**
 * A round's questions as `bank-0001A bank-0002C`: each id with its answer's
 * letter, which is all the Practice list needs to count and mark what a
 * visitor's browser kept. Short, because all ten rounds go out with the page.
 */
export function roundKey(list: Pick<Question, "id" | "answer">[]): string {
  return list.map((q) => q.id + q.answer).join(" ");
}

/** `roundKey`, read back. */
export function readRoundKey(key: string): { id: string; answer: string }[] {
  return key.split(" ").map((s) => ({ id: s.slice(0, -1), answer: s.slice(-1) }));
}

export function RoundRow({
  round,
  base,
  stat,
  inPlan = false,
  late = false,
}: {
  round: RoundFacts;
  /** `/mpre/practice`. */
  base: string;
  stat?: RoundStanding;
  /** Whether the reader has a plan for the round to have a place in. */
  inPlan?: boolean;
  /** The standing arrives after the page is on screen, so the bar takes no
   * height of its own and the rows below stay where they are. */
  late?: boolean;
}) {
  // A reader signed in with nothing answered is told the same thing a
  // visitor is: ten rounds, and their lengths. An `0 of 61` and an
  // empty bar on every row say only that they have not started.
  const standing = stat && (stat.answered > 0 || stat.done) ? stat : null;
  return (
    <Link
      className="prac-row"
      href={`${base}/rounds/${round.n}`}
      aria-labelledby={`prac-r${round.n}-no prac-r${round.n}-t`}
      aria-describedby={`prac-r${round.n}-f`}
    >
      {/* Rounds are R, mixed sets are S. Two blocks of rows both
          numbered from 01 put two different `01`s on one screen, and
          "the first one" then had to mean "the first one in whichever
          block you were looking at". */}
      <span className="prac-no" id={`prac-r${round.n}-no`}>
        R{round.n}
      </span>
      <span className="prac-title" id={`prac-r${round.n}-t`}>
        {round.name}
      </span>
      <span className="prac-meta">
        <span className="prac-facts" id={`prac-r${round.n}-f`}>
          <span className="prac-m prac-f1">{questions(round.count)}</span>
          <span className="prac-m prac-f2">
            {/* Where the round fits in the study plan; the same
                words as the round's own rail. A visitor has no plan,
                so none is mentioned (W11, December audit). */}
            try it after <i>chapter {round.readFirst}</i>
            {inPlan && " in your plan"}
          </span>
          {standing && (
            <span className="prac-m prac-f3">
              {standing.done ? (
                <>
                  <b className="prac-done">done</b>{" "}
                  <span aria-hidden="true">·</span> {standing.correct} of{" "}
                  {round.count} correct
                </>
              ) : (
                <>
                  {standing.answered} of {round.count}{" "}
                  <span aria-hidden="true">·</span> {standing.correct}{" "}
                  correct
                </>
              )}
            </span>
          )}
        </span>
        <span className="prac-act">
          <Go word="Run" />
        </span>
      </span>
      {/* How far through the round this reader is, as the bar the run
          screen itself draws. A number in a cell of a list of ten is
          a number to be compared by reading; a bar is one to be
          compared by looking. Outside the meta so it can take the
          whole width of the row at either layout. */}
      {standing && (
        <span
          className={late ? "prac-prog prac-prog-late" : "prac-prog"}
          role="progressbar"
          aria-label={`${round.name}: answered`}
          aria-valuemin={0}
          aria-valuemax={round.count}
          aria-valuenow={standing.answered}
        >
          <span
            className="prac-prog-fill"
            style={{
              width: `${Math.min(100, (standing.answered / round.count) * 100)}%`,
            }}
          />
        </span>
      )}
    </Link>
  );
}
