/**
 * Sitting a practice exam, and being graded for it.
 *
 * This is the one run in the app the SERVER scores. A round, a mixed set and
 * a question at the end of a section all mark themselves in the page, because
 * the page was given the answer key with the question. An exam is not: the
 * browser is handed `ExamQuestion`s with no key on them (see
 * `content/exams.ts`), the choices live in `sessions.draft` until the paper
 * is handed in, and `submitExam` is the only thing in the codebase that knows
 * what those choices were worth.
 *
 * Everything reaches the rows through `StudyRepo`, so every rule below is
 * tested against an array. Three of them are worth saying out loud:
 *
 * - A posted session id is not a session until the row says so. It has to be
 *   this reader's, in this course, of kind `exam`, and still open.
 * - A paper is handed in once. A second submit is refused rather than graded
 *   again, so the score kept is the one the sitting earned.
 * - What was posted wins over what was saved. The draft is a safety net for a
 *   browser that closed; the last thing the reader saw on screen is the post.
 *
 * And one rule about when the clock starts (F3-10 in the October audit):
 * LOOKING at a paper writes nothing. `examSitting` is the read a page makes;
 * `startExam` is the write, and only the reader pressing "Start the clock"
 * reaches it. A sitting whose time ran out while nobody was watching is not
 * handed in on arrival either: the reader is asked, and may hand it in as it
 * stands (`submitExam`, marked over time) or discard it (`discardExam`).
 */

import { listCourses, loadManifest } from "@/lib/content/course";
import { EXAM_MINUTES, getExam, getExams } from "@/lib/content/exams";
import { chapterNo } from "@/lib/content/questions";
import {
  DAILY_EXAM_SITTING_CAP,
  DAILY_LIMIT_REASON,
  underDailyCap,
  utcDayStart,
} from "./daily-cap";
import { withStudyLock, type NewAttempt, type Session, type StudyRepo } from "./repo";
import { finishSession } from "./sessions";

/** The clock, in seconds: 120 minutes. */
export const EXAM_LIMIT_SECONDS = EXAM_MINUTES * 60;

/**
 * How long past the clock a paper may still be handed in without being called
 * late. Two minutes: the browser posts at 0:00 by itself, and the round trip,
 * a sleeping laptop's last tick and a slow network all land inside that. Past
 * it, the reader was still typing, and the score says so rather than
 * pretending the paper was sat to time.
 */
export const EXAM_GRACE_SECONDS = 120;

/** The four letters, and nothing else, ever. */
const LETTERS = ["A", "B", "C", "D"];

/** One subject's row of the score: the manifest's index, and the tally. */
export type SubjectScore = { subject: number; correct: number; of: number };

/**
 * What a sitting was worth. Written into `sessions.score` as `jsonb` and read
 * back by the results screen, the hub and Progress.
 *
 * `total` is the paper's own length rather than a literal 60, for the
 * reason `RunScore.total` is the run's length: the number printed beside a
 * score has to be the number of questions that were actually graded. Every
 * paper this course ships is 60.
 */
export type ExamScore = {
  exam: number;
  total: number;
  answered: number;
  correct: number;
  /** One row per manifest subject, in manifest order. A subject with nothing
   * on this paper is still a row, with `of` 0 — twelve rows is the shape of
   * the table, and a missing row would read as a subject nobody has looked at. */
  bySubject: SubjectScore[];
  elapsedSeconds: number;
  overtime: boolean;
  /** Every question of the paper, answered or not. `chosen` is null for the
   * ones left blank, and a blank is wrong. */
  byQuestion: Record<string, { chosen: string | null; correct: boolean }>;
};

/** What `submitExam` answers. `reason` is a tag for our logs and tests; no
 * screen ever prints it, and it says no more than that the paper did not go
 * in — never whose session it was or why not. The one a screen acts on is
 * the day's ceiling (`DAILY_LIMIT_REASON`): the runner and the time-ran-out
 * screen then print the sentence the practice screens print. */
export type SubmitResult =
  | { ok: true; score: ExamScore }
  | {
      ok: false;
      reason:
        | "session"
        | "kind"
        | "submitted"
        | "exam"
        | "closed"
        | typeof DAILY_LIMIT_REASON;
    };

/** A sitting, as the runner is handed it. */
export type StartedExam = {
  sessionId: string;
  /** The row's own `started_at`, as an ISO string — the clock the browser
   * counts down from. Never the browser's own idea of when it began. */
  startedAt: string;
  draft: Record<string, string>;
};

/** One paper's standing for one reader, as the hub prints it. */
export type ExamSummary = {
  n: number;
  /** The newest handed-in sitting's score, or null before there is one. */
  latest: ExamScore | null;
  /** The sitting `latest` came from, so a row can link to its results. */
  sessionId: string | null;
  /** A sitting of this paper is open — started and not handed in. */
  open: boolean;
  /**
   * When the open sitting started, ISO, or null when none is open. The hub
   * works out from it whether the sitting is still on the clock ("in
   * progress", with the minutes left) or ran out while nobody was watching
   * ("time ran out"). The newest open one, the same row `findOpenSession`
   * would hand the paper page.
   */
  openStartedAt: string | null;
};

/**
 * Where one reader stands on one paper, as the paper's own page needs it.
 *
 * - `none`: nothing open. The page shows the start screen, and nothing has
 *   been written by showing it.
 * - `open`: a sitting still on the clock. The page shows the runner and the
 *   clock carries on from the row's `started_at`.
 * - `expired`: a sitting whose two hours and the grace after them are gone.
 *   The page asks: hand it in as it stands, or discard it. `answered` is how
 *   many questions the saved draft has a letter for, which is the one fact
 *   the reader needs to choose between the two. The draft itself is not
 *   handed out: the screen has no paper on it to show it against.
 */
export type ExamSitting =
  | { state: "none" }
  | {
      state: "open";
      sessionId: string;
      startedAt: string;
      draft: Record<string, string>;
    }
  | { state: "expired"; sessionId: string; startedAt: string; answered: number };

/** What `discardExam` answers. A tag for logs and tests, the way
 * `SubmitResult.reason` is: no screen prints it. `time` is a sitting still on
 * the clock, which is not discarded from here. */
export type DiscardResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "session"
        | "kind"
        | "paper"
        | "submitted"
        | "time"
        | "filed"
        | "closed";
    };

/** What `handInSitting` answers: `submitExam`'s answers, and two of its own
 * for a post that names the wrong paper or a sitting already discarded. */
export type HandInResult =
  | SubmitResult
  | { ok: false; reason: "paper" | "discarded" };

/**
 * What a discarded sitting carries in `sessions.score`.
 *
 * Closing the row rather than deleting it, so the history is kept: the row
 * still says a sitting was opened and when. `submitted_at` is set, so the
 * sitting is no longer open anywhere; and this is not a score, so every
 * reader that asks `asExamScore` (the hub, the results screen, Progress) or
 * `isDiscarded` (the plan's exam row) passes over it as if it had never been
 * handed in. Nothing is filed in `question_attempts` for it either, so
 * the misses queue, mastery and chapter counts never see it — and that is
 * held from both sides: `discardExam` refuses a sitting with answers already
 * on file (a hand-in that filed and then failed to close), and a hand-in
 * that files its answers and then finds a discard got to the close first
 * takes the row back with its score (`claimDiscarded`). Either way, a
 * sitting with answers on file is a sitting with a score.
 *
 * The old `submitted_at` column has to carry it, not a new one: a schema
 * change is a migration on the live database, and this needs none.
 */
export const DISCARDED_SCORE = { discarded: true } as const;

/** Is this `sessions.score` the mark of a discarded sitting? */
export function isDiscarded(value: unknown): boolean {
  return (
    !!value &&
    typeof value === "object" &&
    (value as Record<string, unknown>).discarded === true
  );
}

/**
 * Has this sitting's time run out while nobody was watching?
 *
 * The clock plus the grace, the same line `submitExam` draws for `overtime`:
 * inside it the runner is still the right screen (at 0:00 it hands the paper
 * in by itself, on time); past it, the reader was not there when the clock
 * ran out, and is asked what to do rather than having it done for them.
 */
export function timeRanOut(startedAt: Date, now: number): boolean {
  return (
    now - startedAt.getTime() > (EXAM_LIMIT_SECONDS + EXAM_GRACE_SECONDS) * 1000
  );
}

/**
 * Whole minutes left on a sitting's clock, rounded up, and never below zero:
 * "1 min left" is printed until the last second has gone, the way a reader
 * reading a clock counts.
 */
export function minutesLeft(startedAt: Date, now: number): number {
  const ms = startedAt.getTime() + EXAM_LIMIT_SECONDS * 1000 - now;
  return Math.max(0, Math.ceil(ms / 60_000));
}

/* ── what a browser posts ──────────────────────────────────────────────── */

/**
 * The posted choices, cut down to what this paper could possibly have.
 *
 * Unknown ids and letters that are not A–D are DROPPED, not refused. This is
 * the only place the exam's own ids are known — the action above it has a
 * session id and nothing else — and refusing the whole paper because one
 * stale id rode in with it would throw away two hours of somebody's
 * work over a question that was going to be ignored anyway. The shape of the
 * post (an object of short string keys and A–D values) is checked one layer
 * up, in `validateExamPost`; this is the check that needs the course files.
 */
export function cleanExamAnswers(
  course: string,
  n: number,
  value: unknown,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  const ids = new Set(getExam(course, n).map((q) => q.id));
  for (const [id, letter] of Object.entries(value as Record<string, unknown>)) {
    if (!ids.has(id)) continue;
    if (typeof letter !== "string" || !LETTERS.includes(letter)) continue;
    out[id] = letter;
  }
  return out;
}

/* ── the subject each question belongs to ──────────────────────────────── */

/**
 * The manifest subject of every chapter, as an index into `subjects`.
 *
 * Built once per grading rather than asked per question: a paper is sixty
 * questions and the manifest is twelve subjects, and `findIndex` sixty times
 * over an array of arrays is work nobody needs done.
 */
function subjectOfChapter(course: string): Map<number, number> {
  const out = new Map<number, number>();
  loadManifest(course).subjects.forEach((subject, i) => {
    for (const chapter of subject.chapters) out.set(chapter, i);
  });
  return out;
}

/* ── reading a score back out of jsonb ─────────────────────────────────── */

/**
 * `sessions.score` is `jsonb`, so it is `unknown` until something checks it.
 * A row written by an older build, or by hand, must not reach a screen that
 * will then read `.bySubject.length` off undefined. Only the fields a screen
 * prints are checked, and a row that fails is treated as no score at all.
 */
export function asExamScore(value: unknown): ExamScore | null {
  if (!value || typeof value !== "object") return null;
  const s = value as Record<string, unknown>;
  const nums = ["exam", "total", "answered", "correct", "elapsedSeconds"];
  for (const key of nums) if (!Number.isFinite(s[key])) return null;
  if (typeof s.overtime !== "boolean") return null;
  if (!Array.isArray(s.bySubject)) return null;
  for (const row of s.bySubject) {
    if (!row || typeof row !== "object") return null;
    const r = row as Record<string, unknown>;
    if (
      !Number.isFinite(r.subject) ||
      !Number.isFinite(r.correct) ||
      !Number.isFinite(r.of)
    )
      return null;
  }
  if (!s.byQuestion || typeof s.byQuestion !== "object") return null;
  return s as ExamScore;
}

/* ── sitting one ───────────────────────────────────────────────────────── */

/**
 * Where this reader stands on paper `n`, read and nothing written.
 *
 * This is what the paper's page asks on every visit, and the reason a visit
 * no longer starts a clock: before F3-10 the page opened a sitting just by
 * being looked at, so a mistaken tap on a phone was two hours gone. `now` is
 * passed in for the reason `submitExam` takes it: the clock is one decision,
 * made by the caller.
 */
export async function examSitting(
  repo: StudyRepo,
  userId: string,
  course: string,
  n: number,
  now: number,
): Promise<ExamSitting> {
  const open = await repo.findOpenSession(userId, course, "exam", String(n));
  if (!open) return { state: "none" };
  const draft = cleanExamAnswers(course, n, open.draft);
  const startedAt = open.startedAt.toISOString();
  if (timeRanOut(open.startedAt, now))
    return {
      state: "expired",
      sessionId: open.id,
      startedAt,
      answered: Object.keys(draft).length,
    };
  return { state: "open", sessionId: open.id, startedAt, draft };
}

/**
 * The day's ceiling on saved answers, as the exams ask it (BE-08 in the
 * December audit; `daily-cap.ts` has the number and the reasons).
 *
 * Until December 2026 the ceiling was asked in one place, saving a practice
 * answer. An exam's answers counted towards it and were never refused, so one
 * account could start a paper and hand it in over and over, sixty rows a
 * time, with nothing to stop it. Now both ends ask: `startExam` before it
 * opens a new sitting, and `submitExam` before it files answers.
 *
 * Every course's answers count, the same count `recordAttemptAction` makes.
 */
export async function examWithinDailyCap(
  repo: StudyRepo,
  userId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const courses = listCourses();
  if (!(await underDailyCap(repo, userId, courses, now))) return false;
  if (repo.countSessionsSince) {
    const opened = await repo.countSessionsSince(
      userId,
      courses,
      utcDayStart(now),
      "exam",
    );
    if (opened >= DAILY_EXAM_SITTING_CAP) return false;
  }
  return true;
}

/**
 * The sitting this reader is on: the open one if there is one, a new one if
 * there is not.
 *
 * This is the write behind "Start the clock", and nothing else reaches it:
 * the paper's page reads `examSitting`, which writes nothing. Picking up the
 * open one rather than opening another is what makes a second press of the
 * button (or the form posted twice) one sitting and not two. An open sitting
 * whose time ran out is handed back as it is, too — the page then shows it as
 * run out, and the reader decides; a new clock never starts over an old one.
 *
 * A handed-in or discarded paper is finished, so once one is closed the next
 * press of the button opens a second sitting beside it — which is exactly
 * what "Sit it again" is.
 *
 * The clock is the ROW's `started_at`, which is why a freshly opened sitting
 * is read back rather than stamped here: the browser counts down from it, and
 * a server that made up its own timestamp would be handing the reader a clock
 * that disagrees with the one the grader uses.
 *
 * `mayOpenNew` is asked only when a NEW sitting would be opened, and a no
 * means none is: the answer is null and nothing is written. The action hands
 * in the day's ceiling on saved answers (`examWithinDailyCap`), so an account
 * past it cannot open sitting after sitting (BE-08 in the December audit). A
 * sitting already open is picked up whatever the count: nothing new is
 * written by that.
 */
export function startExam(
  repo: StudyRepo,
  userId: string,
  course: string,
  n: number,
): Promise<StartedExam>;
export function startExam(
  repo: StudyRepo,
  userId: string,
  course: string,
  n: number,
  mayOpenNew: () => Promise<boolean>,
): Promise<StartedExam | null>;
export async function startExam(
  repo: StudyRepo,
  userId: string,
  course: string,
  n: number,
  mayOpenNew?: () => Promise<boolean>,
): Promise<StartedExam | null> {
  const ref = String(n);
  const open = await repo.findOpenSession(userId, course, "exam", ref);
  if (open)
    return {
      sessionId: open.id,
      startedAt: open.startedAt.toISOString(),
      draft: cleanExamAnswers(course, n, open.draft),
    };

  if (mayOpenNew && !(await mayOpenNew())) return null;

  // The insert hands back the row it wrote, `started_at` and all, so the
  // clock this sitting runs on is the database's stamp without reading the
  // row a second time to learn it.
  const made = await repo.insertSession({
    userId,
    courseId: course,
    kind: "exam",
    ref,
  });
  return {
    sessionId: made.id,
    startedAt: made.startedAt.toISOString(),
    draft: {},
  };
}

/**
 * Keep what has been chosen so far. Silent about everything: a run that is
 * not this reader's own open exam is not written to, and the caller is told
 * nothing it could learn from. The whole draft replaces the old one, so a
 * question un-chosen in the browser is un-chosen on the row.
 */
export async function saveExamDraft(
  repo: StudyRepo,
  userId: string,
  course: string,
  sessionId: string,
  draft: Record<string, string>,
): Promise<void> {
  const run = await repo.findSession(userId, course, sessionId);
  if (!run || run.kind !== "exam" || run.submittedAt !== null) return;
  await repo.saveDraft(
    userId,
    sessionId,
    cleanExamAnswers(course, Number(run.ref), draft),
  );
}

/* ── grading ───────────────────────────────────────────────────────────── */

/**
 * Hand the paper in and grade it.
 *
 * `now` is passed in rather than read here so the clock is one decision made
 * by the caller — the action passes `Date.now()`, a test passes a moment.
 *
 * Order matters at the end: the attempts go in first, as ONE statement, and
 * the sitting is closed last. `StudyRepo` exposes no transaction, so the two
 * writes can be interrupted between them, and of the two possible half-states
 * only one is survivable — an open sitting with its attempts already filed
 * can be handed in again, while a CLOSED sitting missing its attempts is a
 * score with no answers behind it and nothing that would ever repair it.
 *
 * Which makes handing in again a thing that really happens: the runner tells
 * a reader whose close failed to press Submit again. So the answers already
 * filed under THIS sitting are read first and skipped, because
 * `question_attempts` has no uniqueness on (session, question) and every
 * count in the app — the misses queue, mastery, a chapter's progress — folds
 * over the rows as they are. A retry that doubled the file would double the
 * weight of that paper in every one of them.
 */
export async function submitExam(
  repo: StudyRepo,
  userId: string,
  course: string,
  sessionId: string,
  posted: Record<string, string>,
  now: number,
): Promise<SubmitResult> {
  const run = await repo.findSession(userId, course, sessionId);
  // Not a run of this reader's, in this course. The answer is the same as for
  // an id that never existed, which is all the caller is told.
  if (!run) return { ok: false, reason: "session" };
  if (run.kind !== "exam") return { ok: false, reason: "kind" };
  if (run.submittedAt !== null) return { ok: false, reason: "submitted" };

  const n = Number(run.ref);
  const questions = getExam(course, n);
  // A sitting whose paper the course no longer ships. Nothing to grade it
  // against, so nothing is written and the row stays open.
  if (!questions.length) return { ok: false, reason: "exam" };

  // The saved draft under what came in with the paper: the post is what was
  // on screen, so it wins wherever the two disagree.
  const answers = {
    ...cleanExamAnswers(course, n, run.draft),
    ...cleanExamAnswers(course, n, posted),
  };

  // What a previous, half-finished hand-in of THIS sitting already filed.
  // Scored again below either way — it was answered, and the score is the
  // paper's — but written once.
  const answeredIds = questions.filter((q) => answers[q.id]).map((q) => q.id);
  const alreadyFiled = new Set<string>();
  for (const row of await repo.attemptsFor(userId, course, answeredIds))
    if (row.sessionId === sessionId) alreadyFiled.add(row.questionId);

  const subjects = loadManifest(course).subjects;
  const ofChapter = subjectOfChapter(course);
  const bySubject: SubjectScore[] = subjects.map((_, i) => ({
    subject: i,
    correct: 0,
    of: 0,
  }));
  const byQuestion: ExamScore["byQuestion"] = {};
  const toFile: NewAttempt[] = [];
  let answered = 0;
  let correct = 0;

  for (const q of questions) {
    const chosen = answers[q.id] ?? null;
    // A blank is not an attempt, and it is not a right answer either: the
    // score is out of the paper, not out of what was reached.
    const isRight = chosen !== null && chosen === q.answer;
    byQuestion[q.id] = { chosen, correct: isRight };
    if (chosen !== null) {
      answered++;
      if (!alreadyFiled.has(q.id))
        toFile.push({
          userId,
          courseId: course,
          questionId: q.id,
          chosen,
          correct: isRight,
          mode: "exam",
          sessionId,
        });
    }
    if (isRight) correct++;
    const subject = ofChapter.get(chapterNo(q.chapter));
    if (subject === undefined) continue;
    bySubject[subject].of++;
    if (isRight) bySubject[subject].correct++;
  }

  const elapsedSeconds = Math.max(
    0,
    Math.round((now - run.startedAt.getTime()) / 1000),
  );

  const score: ExamScore = {
    exam: n,
    total: questions.length,
    answered,
    correct,
    bySubject,
    elapsedSeconds,
    overtime: elapsedSeconds > EXAM_LIMIT_SECONDS + EXAM_GRACE_SECONDS,
    byQuestion,
  };

  // The day's ceiling (BE-08): past it, nothing more is filed today, by this
  // road either. Asked only when there is something to file, so a hand-in
  // whose answers are already on file (the close failed and the reader
  // pressed Submit again) can still be closed. Checked and written under the
  // per-user lock so parallel hand-ins cannot race past the daily cap.
  if (toFile.length) {
    const allowed = await withStudyLock(repo, userId, async (lockedRepo) => {
      if (!(await underDailyCap(lockedRepo, userId, listCourses(), new Date(now))))
        return false;
      await lockedRepo.insertAttempts(toFile);
      return true;
    });
    if (!allowed) return { ok: false, reason: DAILY_LIMIT_REASON };
  }

  // The close carries `submitted_at IS NULL` in its own WHERE, so of two
  // posts racing each other exactly one updates a row. The loser is told
  // `closed` and its score is thrown away: the sitting keeps the score of the
  // post that got home first, and its answers are on file once either way.
  const closed = await finishSession(repo, userId, course, sessionId, score);
  if (closed) return { ok: true, score };
  // The close lost. Usually to another hand-in, whose score stands. But it
  // can be a DISCARD that slipped in between this post's read and its close
  // (the discard looked for answers on file before these went in, found
  // none, and closed the row). The answers above are on file now, and a
  // sitting with answers and no score is the one state nothing may be left
  // in: so this hand-in takes the row back and puts its score on it. A row
  // that was really graded does not match, and the answer stays `closed`.
  if (await repo.claimDiscarded(userId, sessionId, score))
    return { ok: true, score };
  return { ok: false, reason: "closed" };
}

/**
 * "Hand it in" from the time-ran-out screen: the sitting the form names,
 * graded on its saved draft.
 *
 * The form posts the paper's number and the sitting's id, and the two have
 * to agree — a post naming paper 1 and a sitting of paper 2 would grade
 * paper 2 and then send the reader to paper 1's results. A sitting already
 * discarded is said so (`discarded`), rather than as `submitted`: the page
 * that posted this was a stale copy of a screen whose sitting is gone, and
 * the reader is told there is nothing to hand in, not shown somebody's
 * results. Everything else is `submitExam`, unchanged.
 */
export async function handInSitting(
  repo: StudyRepo,
  userId: string,
  course: string,
  n: number,
  sessionId: string,
  now: number,
): Promise<HandInResult> {
  const run = await repo.findSession(userId, course, sessionId);
  if (!run) return { ok: false, reason: "session" };
  if (run.kind !== "exam") return { ok: false, reason: "kind" };
  if (run.ref !== String(n)) return { ok: false, reason: "paper" };
  if (run.submittedAt !== null && isDiscarded(run.score))
    return { ok: false, reason: "discarded" };
  return submitExam(repo, userId, course, sessionId, {}, now);
}

/**
 * Is this the reader's own sitting of paper `n`, discarded? The results page
 * asks, so a link to a discarded sitting says so instead of quietly showing
 * the paper's latest graded sitting as if it were this one.
 */
export async function discardedSitting(
  repo: StudyRepo,
  userId: string,
  course: string,
  n: number,
  sessionId: string,
): Promise<boolean> {
  const run = await repo.findSession(userId, course, sessionId);
  return (
    !!run &&
    run.kind === "exam" &&
    run.ref === String(n) &&
    run.submittedAt !== null &&
    isDiscarded(run.score)
  );
}

/* ── letting one go ────────────────────────────────────────────────────── */

/**
 * Close a sitting whose time ran out, without a score.
 *
 * The other answer to "time ran out" beside handing it in. Nothing is graded
 * and nothing is filed in `question_attempts`: the row is closed with
 * `DISCARDED_SCORE`, which no reader of scores takes for one, so the paper's
 * standing is whatever it was before this sitting opened. The row is kept.
 *
 * Only a sitting of this reader's, in this course, of kind `exam`, of paper
 * `n` (the form posts both, and they have to agree), still open, and past
 * its time. One still on the clock is refused (`time`): the runner is the
 * screen for it, and a reader who could throw a live sitting away could also
 * restart a paper's clock as often as they liked.
 *
 * And not one with answers already on file (`filed`). A hand-in writes the
 * answers first and closes the sitting second; if the close failed, the
 * answers are filed and the sitting is still open. Discarding it then would
 * leave up to sixty answers counted in the misses queue and mastery under a
 * sitting with no score. The reader is told part of it was already handed
 * in and to press "Hand it in", which finishes it without filing anything
 * twice. The race the other way round — a hand-in filing after this read and
 * before the close below — is the hand-in's to settle, and it does: see the
 * end of `submitExam`.
 *
 * The close itself goes through `finishSession`, whose WHERE carries
 * `submitted_at IS NULL`, so a discard racing a hand-in that has already
 * closed loses cleanly (`closed`) rather than writing over a score.
 */
export async function discardExam(
  repo: StudyRepo,
  userId: string,
  course: string,
  n: number,
  sessionId: string,
  now: number,
): Promise<DiscardResult> {
  const run = await repo.findSession(userId, course, sessionId);
  if (!run) return { ok: false, reason: "session" };
  if (run.kind !== "exam") return { ok: false, reason: "kind" };
  if (run.ref !== String(n)) return { ok: false, reason: "paper" };
  if (run.submittedAt !== null) return { ok: false, reason: "submitted" };
  if (!timeRanOut(run.startedAt, now)) return { ok: false, reason: "time" };
  const ids = getExam(course, n).map((q) => q.id);
  const filed = await repo.attemptsFor(userId, course, ids);
  if (filed.some((a) => a.sessionId === sessionId))
    return { ok: false, reason: "filed" };
  const closed = await finishSession(
    repo,
    userId,
    course,
    sessionId,
    DISCARDED_SCORE,
  );
  return closed ? { ok: true } : { ok: false, reason: "closed" };
}

/* ── reading it back ───────────────────────────────────────────────────── */

/**
 * The newest handed-in sitting of each ref, and whether one is still open.
 *
 * A discarded sitting is neither: it is closed, so it is not open, and its
 * `score` is `DISCARDED_SCORE`, which `asExamScore` refuses, so it is passed
 * over on the way to the newest sitting that really was graded.
 */
function standing(runs: Session[], ref: string) {
  // `listSessions` answers newest first, so the first match is the newest.
  const mine = runs.filter((r) => r.ref === ref);
  const newestOpen = mine.find((r) => r.submittedAt === null) ?? null;
  const open = newestOpen !== null;
  const openStartedAt = newestOpen ? newestOpen.startedAt.toISOString() : null;
  for (const run of mine) {
    if (run.submittedAt === null) continue;
    const score = asExamScore(run.score);
    if (score) return { latest: score, sessionId: run.id, open, openStartedAt };
  }
  return { latest: null, sessionId: null, open, openStartedAt };
}

/**
 * Every paper this course ships, with where this reader stands on it. One
 * read of the sessions table for all four, because the hub prints all four.
 */
export async function examSummaries(
  repo: StudyRepo,
  userId: string,
  course: string,
): Promise<ExamSummary[]> {
  const runs = await repo.listSessions(userId, course, "exam");
  return getExams(course).map((exam) => ({
    n: exam.n,
    ...standing(runs, String(exam.n)),
  }));
}

/**
 * One sitting's score, or null. Null covers every way this can fail and the
 * caller is not told which: not this reader's, not an exam, not handed in
 * yet, discarded, or a score row nothing can read.
 */
export async function examResult(
  repo: StudyRepo,
  userId: string,
  course: string,
  sessionId: string,
): Promise<ExamScore | null> {
  const run = await repo.findSession(userId, course, sessionId);
  if (!run || run.kind !== "exam" || run.submittedAt === null) return null;
  return asExamScore(run.score);
}
