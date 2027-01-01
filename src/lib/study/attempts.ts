/**
 * What a pile of saved answers means: the latest answer to each question, the
 * misses queue, a chapter's progress.
 *
 * Everything here goes through `StudyRepo`, so the rules are unit tested
 * against an array (`memoryRepo()`); the server passes `drizzleRepo(getDb())`
 * and a `userId` that came from `currentUser()`.
 *
 * Attempts are append-only. Nothing in this file updates or deletes a row:
 * answering again writes another row, and "where you stand" is always read
 * off the newest one.
 */

import { questionsById } from "@/lib/content/loaders";
import type { Attempt, AttemptMode, StudyRepo } from "./repo";

/** One answer as a screen reads it: the letter, whether it was right, when. */
export type LatestAttempt = { chosen: string; correct: boolean; at: Date };

/** What the player sends up once a question is answered. */
export type AttemptInput = {
  questionId: string;
  chosen: string;
  correct: boolean;
  mode: AttemptMode;
  sessionId?: string | null;
};

/**
 * Save one answer. `correct` is worked out on the server from the course
 * files before this is called — see `validateAttemptInput` — never taken
 * from the browser.
 */
export async function recordAttempt(
  repo: StudyRepo,
  userId: string,
  course: string,
  input: AttemptInput,
): Promise<void> {
  await repo.insertAttempt({
    userId,
    courseId: course,
    questionId: input.questionId,
    chosen: input.chosen,
    correct: input.correct,
    mode: input.mode,
    sessionId: input.sessionId ?? null,
  });
}

/**
 * The newest attempt on each question, keyed by question id.
 *
 * The repository answers newest first, so the first row seen for a question
 * is the one that counts and every later row on it is history.
 */
function newestByQuestion(rows: Attempt[]): Map<string, Attempt> {
  const out = new Map<string, Attempt>();
  for (const row of rows) if (!out.has(row.questionId)) out.set(row.questionId, row);
  return out;
}

/**
 * How these questions stand for this user: `{ [questionId]: { chosen,
 * correct, at } }`, with unanswered questions simply absent. This is what a
 * section page hands the player so a reload shows the answers again.
 */
export async function latestAttempts(
  repo: StudyRepo,
  userId: string,
  course: string,
  questionIds: string[],
): Promise<Record<string, LatestAttempt>> {
  if (!questionIds.length) return {};
  const rows = await repo.attemptsFor(userId, course, questionIds);
  const out: Record<string, LatestAttempt> = {};
  for (const [id, row] of newestByQuestion(rows))
    out[id] = { chosen: row.chosen, correct: row.correct, at: row.at };
  return out;
}

/**
 * What a miss is, in one sentence, for every screen that uses the word.
 *
 * It lives beside the function that computes one so the two cannot drift: the
 * hub and the misses page each had their own wording, which left a reader
 * working out whether they were describing the same thing.
 */
export const MISS_IS =
  "A miss is a question you answered wrong the last time you tried it.";

/**
 * Every question whose latest attempt is wrong, the most recently missed
 * first. Answering one right takes it off the list, because the right answer
 * is then the latest attempt.
 *
 * Tier-blind on purpose: this is the whole of what the reader is currently
 * getting wrong, exam questions included. It is what `missedRulesFor` wants,
 * because a rule shaken on a practice exam is as shaky as one shaken in a
 * round and the card queue should float it either way.
 *
 * It is NOT what a screen should print. See `practiceMisses`.
 */
export async function listMisses(
  repo: StudyRepo,
  userId: string,
  course: string,
): Promise<string[]> {
  const rows = await repo.attemptsFor(userId, course);
  // The rows arrive newest first, so walking them keeps that order.
  return [...newestByQuestion(rows).values()]
    .filter((row) => !row.correct)
    .map((row) => row.questionId);
}

/**
 * The misses queue as a reader can actually work through it: `listMisses`
 * keeping only the questions the misses page can serve.
 *
 * `questionsById` holds the chapter-end and bank tiers, which are the two a
 * practice screen serves; the exam tier is deliberately absent from it and is
 * answered through its own gated path. So a question missed on a practice
 * exam is a real miss and is not a row in this queue, and the misses page has
 * always dropped it when turning ids back into questions.
 *
 * What it had not done was tell anybody else. Today printed "Misses to fix:
 * 22" and Progress printed "Misses 22" off the unfiltered list, over a link to
 * a page that listed 18 — the four the reader had missed on two papers. A
 * count a reader cannot act on is not a count of anything they can do, so
 * every screen that prints the number now prints the number of rows the queue
 * will show them.
 *
 * The filter lives here, beside the list it filters, so the four screens share
 * one definition rather than four. It reads the course files, which is why
 * this is the one function in this file that is not pure over `StudyRepo`;
 * a question that is not in the files is not answerable, and that is a fact
 * about the files, not about the rows.
 */
export async function practiceMisses(
  repo: StudyRepo,
  userId: string,
  course: string,
): Promise<string[]> {
  const answerable = questionsById(course);
  return (await listMisses(repo, userId, course)).filter((id) =>
    answerable.has(id),
  );
}

/** A chapter line on the map: how many of its questions are answered, and how
 * many of those stand right. */
export type ChapterProgress = { answered: number; correct: number };

/**
 * Progress over a fixed list of question ids — a chapter's ten, say.
 * `answered` counts distinct questions with any attempt; `correct` counts
 * those whose latest attempt is right, so a question answered right and then
 * wrong is answered but not correct.
 */
export async function chapterProgress(
  repo: StudyRepo,
  userId: string,
  course: string,
  questionIds: string[],
): Promise<ChapterProgress> {
  if (!questionIds.length) return { answered: 0, correct: 0 };
  const latest = newestByQuestion(
    await repo.attemptsFor(userId, course, questionIds),
  );
  let correct = 0;
  for (const row of latest.values()) if (row.correct) correct++;
  return { answered: latest.size, correct };
}

/**
 * The same reading as `chapterProgress`, for many chapters at once and in one
 * read of the attempts table.
 *
 * The chapter map asks about twenty-four chapters on one screen. Calling
 * `chapterProgress` per chapter would be twenty-four round trips for one
 * page; this asks for every chapter-end id in the course once and buckets the
 * newest answer on each question back into the chapter it came from. Chapters
 * with no answers on file come back at zero rather than absent, so a caller
 * never has to tell "no answers" from "no such chapter".
 */
export async function chapterProgressAll(
  repo: StudyRepo,
  userId: string,
  course: string,
  idsByChapter: Map<number, string[]>,
): Promise<Map<number, ChapterProgress>> {
  const out = new Map<number, ChapterProgress>();
  for (const no of idsByChapter.keys()) out.set(no, { answered: 0, correct: 0 });

  const all = [...idsByChapter.values()].flat();
  if (!all.length) return out;

  const latest = newestByQuestion(await repo.attemptsFor(userId, course, all));
  for (const [no, ids] of idsByChapter) {
    let answered = 0;
    let correct = 0;
    for (const id of ids) {
      const row = latest.get(id);
      if (!row) continue;
      answered++;
      if (row.correct) correct++;
    }
    out.set(no, { answered, correct });
  }
  return out;
}
