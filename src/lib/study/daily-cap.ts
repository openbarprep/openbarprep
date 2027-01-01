/**
 * A ceiling on how many answers one account can save in a day (F5-14 in the
 * October audit).
 *
 * Every saved answer is a new row, and nothing else stops a script with one
 * account from posting valid answers all day long and filling the database.
 * 2,000 a day is far beyond what a person answers in a day (the practice
 * bank is 602 questions), so a reader should never meet it, and a script
 * stops there.
 *
 * The day is the UTC day: it starts at 00:00 UTC, the same moment for every
 * reader, so the count cannot be stretched by claiming a time zone. For a
 * reader in India that is 05:30 in the morning; in New York, 8 pm (7 pm in
 * winter). So the message names the reset as "midnight UTC", which is true in
 * every time zone; "until tomorrow" was not (in New York the count starts
 * again the same evening; check round 2, finding 4).
 *
 * Every answer row on the account counts, in every course, exam answers
 * included (a handed-in paper files up to sixty). What is REFUSED over the
 * limit:
 *
 * - a practice answer: `recordAttemptAction`, which both the practice
 *   screens and "Add the answers you gave before signing up" go through;
 * - since December 2026 (audit finding BE-08), the exams too: a NEW sitting
 *   is not opened, and a paper's answers are not filed (`startExam` and
 *   `submitExam` in `exams.ts`). Before that a paper could always be handed
 *   in, so one account could start and hand in papers in a loop, sixty rows
 *   a time, with no stop. A sitting refused at hand-in stays open with what
 *   was marked, and can be handed in after the reset.
 *
 * No migration: the count reads `question_attempts_user_course_at`
 * (user, course, newest first), one short index range per course.
 *
 * Imported by the browser for the message and the reason tag, so nothing here
 * may reach for the database; the repository comes in as a parameter.
 */

import type { StudyRepo } from "./repo";

/** Saved answers per account per UTC day. */
export const DAILY_ANSWER_CAP = 2000;

/**
 * New exam sittings per account per UTC day. Above the 34 full 60-question
 * papers needed to hit DAILY_ANSWER_CAP, while preventing a loop of blank or
 * discarded sittings from inserting unlimited app.sessions rows.
 */
export const DAILY_EXAM_SITTING_CAP = 40;

/** The tag `recordAttemptAction` and the exam actions answer with when the day's limit is reached. */
export const DAILY_LIMIT_REASON = "daily-limit";

/** What the reader is told, under the answer they just gave. The exam
 * screens print it too, each with one short sentence of its own after it. */
export const DAILY_LIMIT_MESSAGE =
  "You have reached the daily limit of 2,000 saved answers, so answers from now on are not saved until it resets at midnight UTC.";

/** 00:00 UTC on the day `now` falls on. */
export function utcDayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * True when this account may save one more answer today: fewer than
 * `DAILY_ANSWER_CAP` are on file since 00:00 UTC, across `courses`.
 *
 * Two answers sent at the same moment by a reader at 1,999 can both pass and
 * land at 2,001. That is fine: the ceiling is there to stop a flood, not to
 * count exactly. The same holds for exams, in larger steps: papers handed in
 * at the same instant can each pass and each file up to sixty.
 */
export async function underDailyCap(
  repo: StudyRepo,
  userId: string,
  courses: string[],
  now: Date = new Date(),
): Promise<boolean> {
  const saved = await repo.countAttemptsSince(userId, courses, utcDayStart(now));
  return saved < DAILY_ANSWER_CAP;
}

/** Run `fn` under the repository's per-user lock when available. */
export function withStudyLock<T>(
  repo: StudyRepo,
  userId: string,
  fn: (lockedRepo: StudyRepo) => Promise<T>,
): Promise<T> {
  return repo.withUserLock ? repo.withUserLock(userId, fn) : fn(repo);
}
