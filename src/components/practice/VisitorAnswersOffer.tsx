"use client";

import { useState, useSyncExternalStore } from "react";
import {
  forgetVisitorAnswers,
  visitorAnswersFor,
  type VisitorAnswer,
} from "@/lib/visitor-answers";
import { DAILY_LIMIT_MESSAGE, DAILY_LIMIT_REASON } from "@/lib/study/daily-cap";

/**
 * "Add the 40 answers you gave before signing up?" (F3-08 in the October
 * audit).
 *
 * Mounted by the study layout for a signed-in reader only. It reads the
 * answers this browser kept while the reader was signed out
 * (`visitor-answers.ts`) only in the browser, through React's
 * `useSyncExternalStore`: none on the server and while the page hydrates, so
 * the server's markup and the client's agree, and the browser's count
 * straight after. With none kept, or storage blocked, it shows nothing.
 *
 * Two choices, and either one clears what was kept:
 *
 * - Add: each answer goes through the existing record action, one question
 *   at a time, with `onlyIfNew` so a question already on the account is left
 *   as the account has it. Each answer is cleared once it is filed or left
 *   out. One that could not be sent stays, and the line says so with the
 *   same two choices for what is left.
 * - No thanks: everything kept for this course is cleared, and nothing is
 *   sent.
 *
 * Timestamps: an added answer is filed at the moment it is added (the
 * server's clock, as every answer is), not at the moment it was given. A
 * browser does not get to say when an answer happened.
 */

/** What the record action answers; declared here so the action's module (and
 * the database client behind it) is never reachable from the browser bundle. */
type RecordResult =
  | { ok: true; correct: boolean; skipped?: true }
  | { ok: false; needsAccount?: true; reason?: string };

export type AddAnswerFn = (input: {
  course: string;
  questionId: string;
  chosen: string;
  mode: string;
  onlyIfNew: true;
}) => Promise<RecordResult>;

/** How many go to the server at once: quick, without a burst of requests. */
const AT_ONCE = 4;

type Phase =
  | { kind: "none" }
  | { kind: "offer"; count: number; failed?: number }
  | { kind: "adding"; done: number; of: number }
  | { kind: "added"; added: number; skipped: number }
  | { kind: "signedOut" }
  | { kind: "dailyLimit" };

/**
 * Nothing to listen to: the answers are kept by the signed-out pages, never
 * while this offer is on screen, so the count is read as each render runs.
 */
function noChanges(): () => void {
  return () => {};
}

/** On the server, and while the page hydrates: nothing kept yet. */
function noneYet(): number {
  return 0;
}

function answers(n: number): string {
  return n === 1 ? "1 answer" : `${n} answers`;
}

export function VisitorAnswersOffer({
  course,
  record,
}: {
  course: string;
  record: AddAnswerFn;
}) {
  // How many answers this browser kept for the course: the offer's opening
  // line, until the reader does something with it.
  const kept = useSyncExternalStore(
    noChanges,
    () => visitorAnswersFor(course).length,
    noneYet,
  );
  // What the reader has done since, for this course. A new course starts
  // again from what this browser kept for it, as the old effect did.
  const [moved, setMoved] = useState<{ course: string; phase: Phase } | null>(null);
  const setPhase = (next: Phase) => setMoved({ course, phase: next });
  const phase: Phase =
    moved && moved.course === course
      ? moved.phase
      : kept
        ? { kind: "offer", count: kept }
        : { kind: "none" };

  async function add() {
    const kept = visitorAnswersFor(course);
    if (!kept.length) {
      setPhase({ kind: "none" });
      return;
    }
    setPhase({ kind: "adding", done: 0, of: kept.length });
    let added = 0;
    let skipped = 0;
    let failed = 0;
    let signedOut = false;
    // The account reached the day's limit (F5-14): stop sending, and keep
    // every answer not yet added. They are offered again on the next visit
    // (the next page that mounts this), which may still be the same day.
    let limited = false;
    let done = 0;
    const queue: VisitorAnswer[] = [...kept];

    async function one(a: VisitorAnswer) {
      const res = await record({
        course: a.course,
        questionId: a.questionId,
        chosen: a.chosen,
        mode: a.mode,
        onlyIfNew: true,
      }).catch(() => ({ ok: false as const }));
      if (res.ok) {
        if (res.skipped) skipped++;
        else added++;
        forgetVisitorAnswers(course, [a.questionId]);
      } else if ("needsAccount" in res && res.needsAccount) {
        signedOut = true;
        failed++;
      } else if ("reason" in res && res.reason === DAILY_LIMIT_REASON) {
        // Kept, not forgotten: the next branch would drop it as unfileable.
        limited = true;
        failed++;
      } else if ("reason" in res && res.reason && res.reason !== "save") {
        // A question the course no longer has, or a malformed entry: it can
        // never be filed, so it is not kept to fail again.
        forgetVisitorAnswers(course, [a.questionId]);
        skipped++;
      } else {
        failed++;
      }
      done++;
      setPhase({ kind: "adding", done, of: kept.length });
    }

    async function worker() {
      while (queue.length && !signedOut && !limited) {
        const next = queue.shift();
        if (next) await one(next);
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, worker));

    if (signedOut) {
      setPhase({ kind: "signedOut" });
      return;
    }
    if (limited) {
      setPhase({ kind: "dailyLimit" });
      return;
    }
    const left = visitorAnswersFor(course).length;
    if (failed > 0 && left > 0) {
      setPhase({ kind: "offer", count: left, failed });
      return;
    }
    setPhase({ kind: "added", added, skipped });
  }

  function noThanks() {
    forgetVisitorAnswers(course);
    setPhase({ kind: "none" });
  }

  if (phase.kind === "none") return null;

  return (
    <section className="vaoffer" aria-label="Answers from before you signed up">
      {phase.kind === "offer" && (
        <>
          <p className="vaoffer-line" role="status">
            {phase.failed
              ? `Could not add ${answers(phase.failed)}. Try again?`
              : `Add the ${answers(phase.count)} you gave before signing up?`}
          </p>
          <div className="vaoffer-act">
            <button type="button" className="vaoffer-btn vaoffer-add" onClick={add}>
              Add
            </button>
            <button type="button" className="vaoffer-btn" onClick={noThanks}>
              No thanks
            </button>
          </div>
        </>
      )}
      {phase.kind === "adding" && (
        <p className="vaoffer-line" role="status">
          Adding {phase.done} of {phase.of}
        </p>
      )}
      {phase.kind === "added" && (
        <>
          <p className="vaoffer-line" role="status">
            {phase.added > 0 ? `Added ${answers(phase.added)} to your account.` : "Nothing new to add."}
            {phase.skipped > 0 &&
              ` ${phase.skipped === 1 ? "1 was" : `${phase.skipped} were`} already on your account.`}
            {/* A visitor's round opened where they left it; the account's
                own round has not been begun, so it opens at the top. */}
            {phase.added > 0 && " A round you had begun starts from question 1."}
          </p>
          <div className="vaoffer-act">
            <button
              type="button"
              className="vaoffer-btn"
              onClick={() => setPhase({ kind: "none" })}
            >
              Close
            </button>
          </div>
        </>
      )}
      {phase.kind === "signedOut" && (
        <p className="vaoffer-line" role="status">
          You have been signed out. Sign in again to add the rest.
        </p>
      )}
      {phase.kind === "dailyLimit" && (
        <p className="vaoffer-line" role="status">
          {DAILY_LIMIT_MESSAGE} The rest stay in this browser and are offered again on your next visit.
        </p>
      )}
    </section>
  );
}
