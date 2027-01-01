"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Question } from "@/lib/content/questions";
import { DAILY_LIMIT_REASON } from "@/lib/study/daily-cap";
import { QuestionPlayer, type AnswerResult } from "./QuestionPlayer";

/**
 * What `recordAttemptAction` answers. Declared here rather than imported so
 * the server action's module (and the database client behind it) never has to
 * be reachable from the browser bundle; the page hands the action down.
 */
export type RecordResult =
  | { ok: true; correct: boolean }
  | { ok: false; needsAccount?: true; reason?: string };

export type RecordFn = (input: {
  course: string;
  questionId: string;
  chosen: string;
  mode: string;
}) => Promise<RecordResult>;

export type MissesRunnerProps = {
  course: string;
  /** The missed questions, in the order the queue put them. */
  questions: Question[];
  signedIn: boolean;
  onRecord: RecordFn;
  /** The list of misses, rendered on the server and shown until the run
   * starts. */
  children: React.ReactNode;
};

/**
 * The misses list, and the run through it.
 *
 * The list is what the reader arrives at; one row starts the run and the list
 * gives way to the question player. A miss answered again is recorded as a
 * `mixed` attempt — there is no separate mode for it, and the queue is read
 * back off the attempt that is newest, so answering one right here is what
 * takes it off the list on the next visit.
 */
export function MissesRunner({
  course,
  questions,
  signedIn,
  onRecord,
  children,
}: MissesRunnerProps) {
  const [running, setRunning] = useState(false);
  const router = useRouter();

  async function answer(
    question: Question,
    chosen: string,
  ): Promise<AnswerResult> {
    const result = await onRecord({
      course,
      questionId: question.id,
      chosen,
      mode: "mixed",
    });
    if (!result.ok && result.needsAccount) return { needsAccount: true };
    if (!result.ok && result.reason === DAILY_LIMIT_REASON) return { dailyLimit: true };
    return { ok: result.ok };
  }

  if (!running) {
    return (
      <>
        {children}
        <button
          type="button"
          className="miss-go"
          onClick={() => setRunning(true)}
        >
          <span className="miss-go-word">Work through them</span>
          <span className="miss-go-n">
            {questions.length} {questions.length === 1 ? "question" : "questions"}
          </span>
        </button>
      </>
    );
  }

  return (
    <>
      <QuestionPlayer
        mode="mixed"
        questions={questions}
        signedIn={signedIn}
        onAnswer={answer}
        labelPrefix="Miss"
      />
      <div className="miss-back">
        <button
          type="button"
          className="miss-back-btn"
          onClick={() => {
            setRunning(false);
            // The list was rendered on the server before any of this run's
            // answers existed. A miss answered right here is no longer a
            // miss, so the list the reader comes back to has to be re-read,
            // not the stale one held in this component's children.
            router.refresh();
          }}
        >
          Back to the list
        </button>
      </div>
    </>
  );
}
