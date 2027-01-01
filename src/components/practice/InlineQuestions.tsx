"use client";

import { useCallback, type ReactNode } from "react";
import type { Question } from "@/lib/content/questions";
import {
  QuestionPlayer,
  type Answered,
  type AnswerResult,
} from "./QuestionPlayer";
import { rememberVisitorAnswer } from "@/lib/visitor-answers";
import { DAILY_LIMIT_REASON } from "@/lib/study/daily-cap";

/**
 * The questions at the end of a section, with recording behind them.
 *
 * The player is a client component and the action that saves an answer is a
 * server action, and a server page cannot hand a client component a closure —
 * only the action itself. This is the one line of glue between the two: the
 * page passes `recordAttemptAction` straight down, and the shape of the call
 * (`mode: "inline"`, and never a session id, because reading a section is not
 * a run) is decided here rather than in the player, which knows nothing about
 * what a course or a mode is.
 *
 * Signed out there is no action to pass and nothing is saved on the server;
 * the answer is kept in this browser instead (F3-08), so the account the
 * player's own line offers can take it over after sign-up.
 */

/** What `recordAttemptAction` answers. Declared here rather than imported so
 * the action's module — and the database client behind it — is never
 * reachable from the browser bundle. */
export type RecordResult =
  | { ok: true; correct: boolean }
  | { ok: false; needsAccount?: true; reason?: string };

export type RecordFn = (input: {
  course: string;
  questionId: string;
  chosen: string;
  mode: string;
}) => Promise<RecordResult>;

export type InlineQuestionsProps = {
  course: string;
  questions: Question[];
  signedIn: boolean;
  /** Answers already on file, so a reload does not hide what was learnt. */
  initialAnswers?: Record<string, Answered>;
  /** The recording action. Absent for a visitor, and absent when the
   * database did not answer. */
  onRecord?: RecordFn;
  /** Passed to the card as they are; the front page's one question uses both. */
  place?: string;
  after?: ReactNode;
};

export function InlineQuestions({
  course,
  questions,
  signedIn,
  initialAnswers,
  onRecord,
  place,
  after,
}: InlineQuestionsProps) {
  const onAnswer = useCallback(
    async (question: Question, chosen: string): Promise<AnswerResult> => {
      if (!signedIn) {
        rememberVisitorAnswer({ course, questionId: question.id, chosen, mode: "inline" });
        return { needsAccount: true };
      }
      if (!onRecord) return { needsAccount: true };
      // No session id: an inline answer belongs to the reading, not to a run,
      // and the server refuses a run that does not check out anyway.
      const result = await onRecord({
        course,
        questionId: question.id,
        chosen,
        mode: "inline",
      });
      if (!result.ok && result.needsAccount) return { needsAccount: true };
      if (!result.ok && result.reason === DAILY_LIMIT_REASON) return { dailyLimit: true };
      return { ok: result.ok };
    },
    [course, onRecord, signedIn],
  );

  return (
    <QuestionPlayer
      mode="inline"
      questions={questions}
      signedIn={signedIn}
      initialAnswers={initialAnswers}
      place={place}
      after={after}
      onAnswer={onRecord || !signedIn ? onAnswer : undefined}
    />
  );
}
