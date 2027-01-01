"use client";

import Link from "next/link";
import { t } from "@/lib/messages";

/** How one question of the run went. There is no third state with a colour:
 * a question never answered is an outline, not an amber. */
export type Mark = "right" | "wrong";

/**
 * The end of a run. Moved out of `Runner.tsx` whole; `Runner.tsx` re-exports
 * it, so the test that renders the score screen on its own still imports it
 * from there.
 */

/**
 * The end of a run: the score, then the three ways on.
 *
 * Its own export so the screen can be rendered and read in a test without
 * answering sixty-one questions to reach it.
 *
 * The one thing a reader can do with a finished run is work on what they got
 * wrong, so that is the filled control. Signed in it is a link to the misses
 * queue, which is the same questions kept across every run; signed out there
 * is nothing kept, so `onDrill` runs the misses of THIS run again, here, and
 * the player's own line goes on offering the account. Beside them, the way
 * back to practice and the offer to run the whole thing again — and, for a
 * reader who missed nothing here, the queue as a quiet control, because a
 * clean run is not a reason for the way to their misses to disappear.
 *
 * Above all of it, the run drawn as a row of marks. What was on this screen
 * was a kicker, a number and three buttons in the top quarter of an empty
 * page; the score is one number about sixty-one questions, and the row is
 * those questions.
 */
export function RunEnd({
  name,
  correct,
  answered,
  total,
  marks,
  signedIn,
  backHref,
  missesHref,
  onDrill,
  onRestart,
}: {
  name: string;
  correct: number;
  /** How many of the run's questions have an answer. The score is measured
   * against this, never against the run's length: a reader who stopped at
   * twelve of sixty-one got nine of twelve, not nine of sixty-one. */
  answered: number;
  total: number;
  /** How each question of the run went, in the run's order. `null` is a
   * question that was never answered. Left off, no row is drawn. */
  marks?: (Mark | null)[];
  signedIn: boolean;
  backHref: string;
  missesHref: string;
  /** Run this run's own misses again, for a reader with nothing on file. */
  onDrill?: () => void;
  /** Run the whole thing again from the first question. */
  onRestart?: () => void;
}) {
  const missed = answered - correct;
  const left = total - answered;
  // "here" earns its place: the number is what THIS run missed, and for a
  // reader with an account the queue behind the link holds every miss on
  // file, which is a different and usually larger number.
  const drill = `Drill the ${missed} you missed here`;
  return (
    <div className="run-end">
      <p className="label run-end-lab">{name} complete</p>
      {marks && marks.length > 0 && (
        // A picture of the two lines below it, so it is not read out as
        // sixty-one list items on the way to the score.
        <ul className="run-ticks" aria-hidden="true">
          {marks.map((mark, i) => (
            <li
              key={i}
              className={mark ? `run-tick run-tick-${mark}` : "run-tick"}
            />
          ))}
        </ul>
      )}
      <p className="run-score">
        <b className="run-score-n">{correct}</b> of{" "}
        <b className="run-score-n">{answered}</b> correct
      </p>
      {missed === 0 && <p className="run-missed">Nothing missed.</p>}
      {left > 0 && (
        <p className="run-missed">
          {left} {left === 1 ? "question" : "questions"} not answered.
        </p>
      )}
      <div className="run-outs">
        {missed > 0 &&
          (signedIn ? (
            <Link className="run-out run-out-lead" href={missesHref}>
              {drill}
            </Link>
          ) : (
            <button type="button" className="run-out run-out-lead" onClick={onDrill}>
              {drill}
            </button>
          ))}
        {/* A reader who missed nothing here still has a queue, and this is
            the screen they are on. The lead control above IS this link when
            there was something to drill, so the two never both appear.
            "Your misses" and not "Add to misses": nothing is added by hand.
            A miss is a question whose latest answer was wrong, worked out
            from the answers themselves, so the only honest word for this
            control is the name of the place it goes. */}
        {missed === 0 && signedIn && (
          <Link className="run-out run-out-quiet" href={missesHref}>
            Your misses
          </Link>
        )}
        {/* With something to drill the drill is the main action; with nothing
            missed, the way back is. One filled button either way. */}
        <Link className={`run-out ${missed > 0 ? "run-out-quiet" : "run-out-lead"}`} href={backHref}>
          Back to practice
        </Link>
        {/* Nothing is deleted by this: signed in it opens a second run beside
            the one just finished, which keeps its score on the hub. */}
        <button type="button" className="run-out run-out-quiet" onClick={onRestart}>
          {t("run.startAgain")}
        </button>
      </div>
    </div>
  );
}
