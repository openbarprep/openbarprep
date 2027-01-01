/**
 * The one place study writes touch the database.
 *
 * `attempts.ts` and `sessions.ts` hold the rules ("a miss is a question whose
 * latest attempt is wrong") and reach the rows only through `StudyRepo`, so
 * those rules can be tested against `memoryRepo()` — an array — with no
 * Postgres anywhere near them. `drizzleRepo(getDb())` is the real one, and it
 * stays deliberately thin: every method is one statement, and every statement
 * carries `eq(table.userId, userId)`. A user id always comes from
 * `currentUser()` on the server; a request never supplies one.
 */

import type { CardState, Rating } from "@/lib/engine/types";
import { EMPTY_PROFILE } from "./profile";
import type { Profile } from "./profile";

/**
 * `Profile` and `EMPTY_PROFILE` live in `./profile`, a leaf both halves of the
 * repository can import without importing each other. The type is re-exported
 * here because callers have always read it from this module.
 */
export type { Profile } from "./profile";
export { EMPTY_PROFILE } from "./profile";

/** The four values of the `attempt_mode` enum. Exams are phase 4. */
export type AttemptMode = "inline" | "round" | "mixed" | "exam";

/** The modes a visitor can answer in today. `exam` is not one of them. */
export const PRACTICE_MODES = ["inline", "round", "mixed"] as const;

export type PracticeMode = (typeof PRACTICE_MODES)[number];

/** The three values of the `session_kind` enum. */
export type SessionKind = "round" | "mixed" | "exam";

/** The kinds of run that can be started from practice. */
export const SESSION_KINDS = ["round", "mixed"] as const;

export type StartableKind = (typeof SESSION_KINDS)[number];

/** One saved answer, as the logic reads it back. */
export type Attempt = {
  questionId: string;
  chosen: string;
  correct: boolean;
  mode: AttemptMode;
  sessionId: string | null;
  at: Date;
};

/**
 * One answer on its way in. `at` exists for tests and a backfill; the app
 * leaves it off and the database stamps the row itself.
 */
export type NewAttempt = {
  userId: string;
  courseId: string;
  questionId: string;
  chosen: string;
  correct: boolean;
  mode: AttemptMode;
  sessionId?: string | null;
  at?: Date;
};

/** A run of questions — a round, a mixed set, an exam. */
export type Session = {
  id: string;
  kind: SessionKind;
  ref: string;
  startedAt: Date;
  submittedAt: Date | null;
  score: unknown;
  /**
   * The choices made so far in a run that has not been handed in. `jsonb`,
   * so it is `unknown` until something that knows the shape reads it — the
   * exam does; nothing else touches it.
   */
  draft: unknown;
};

export type NewSession = {
  userId: string;
  courseId: string;
  kind: SessionKind;
  ref: string;
};

/**
 * One flashcard's standing: the scheduler's state, the calendar day it comes
 * back, the last rating given, and when that rating was given. One row per
 * card per user per course — a card's history is not kept, only where it
 * stands.
 *
 * `reviewedAt` is on the row already (the table has always stamped it); it is
 * read back because the streak counts a day the reader only turned cards over,
 * and there is no other row that would say so. It is the LAST review, so a
 * card rated twice contributes one day, the later one.
 */
export type CardReview = {
  state: CardState;
  due: string;
  rating: Rating;
  reviewedAt: Date;
};

/**
 * What a reader chose when they started: the day they sit the exam, the plan
 * they are following, and the day that plan's day 1 was. One row per reader
 * per course. Every field is nullable because the form can be half answered —
 * a reader with no date yet still has a plan to be on.
 */
export type Enrollment = {
  examDate: string | null;
  plan: string | null;
  planStart: string | null;
};

export interface StudyRepo {
  /** Append one answer. Attempts are never updated or deleted. */
  insertAttempt(a: NewAttempt): Promise<void>;
  /**
   * Append several answers as ONE statement.
   *
   * A practice exam files up to sixty at once, and sixty round trips is not
   * the cost that matters: they would go in one at a time, so a failure
   * halfway leaves half a paper on file. One statement is one success or one
   * failure. An empty list writes nothing and sends nothing.
   */
  insertAttempts(rows: NewAttempt[]): Promise<void>;
  /**
   * Append one answer only if this user has no answer on this question in
   * this course yet. True when it was filed, false when one was already on
   * file.
   *
   * Used only by "Add the answers you gave before signing up" (F3-08). The
   * offer shows in every signed-in tab, so Add can run in two tabs at the
   * same moment; "is it on file?" and "file it" are one step here, so two
   * tabs cannot both see "not on file" and both file it. Ordinary answers go
   * through `insertAttempt`, unchanged.
   */
  insertAttemptIfNew(a: NewAttempt): Promise<boolean>;
  /**
   * How many answers this user has on file in these courses since `since`
   * (inclusive). The daily limit's count (`daily-cap.ts`); one index range
   * per course on `question_attempts_user_course_at`.
   */
  countAttemptsSince(userId: string, courseIds: string[], since: Date): Promise<number>;
  /**
   * How many sessions this user has opened in these courses since `since`
   * (inclusive), optionally narrowed to one kind. Optional on the interface so
   * minimal test doubles keep compiling while real and memory repos enforce it.
   */
  countSessionsSince?(
    userId: string,
    courseIds: string[],
    since: Date,
    kind?: SessionKind,
  ): Promise<number>;
  /**
   * Run a read-check-write sequence serialized per user (a `profiles` FOR UPDATE
   * row lock in Postgres, or an in-memory promise queue in `memoryRepo`), so
   * concurrent requests cannot race past the daily cap.
   */
  withUserLock?<T>(userId: string, fn: (repo: StudyRepo) => Promise<T>): Promise<T>;
  /**
   * This user's answers in this course, newest first — all of them, or only
   * those on the question ids given.
   */
  attemptsFor(
    userId: string,
    courseId: string,
    questionIds?: string[],
  ): Promise<Attempt[]>;
  /** The newest unsubmitted session with this kind and ref, or null. */
  findOpenSession(
    userId: string,
    courseId: string,
    kind: SessionKind,
    ref: string,
  ): Promise<Session | null>;
  /**
   * One session of this user's, in this course, by id — or null. The lookup
   * is user- and course-scoped on purpose: a session id posted from anywhere
   * is only ever the id of a run the caller owns, and the caller can tell
   * nothing apart from "there is no such run of yours".
   */
  findSession(
    userId: string,
    courseId: string,
    id: string,
  ): Promise<Session | null>;
  /**
   * The ref of every finished run of this kind, one entry per run. Two
   * questions are answered from it: which refs are done (the set of them),
   * and how many times one ref has been finished (how many entries it has),
   * which is the pass a reader is on.
   */
  finishedRefs(
    userId: string,
    courseId: string,
    kind: SessionKind,
  ): Promise<string[]>;
  /**
   * Open a session.
   *
   * The row that was just written comes back — its id and the moment the
   * database stamped it — rather than the id alone. An exam's clock runs from
   * `started_at`, and the caller used to have to read the row a second time
   * to learn it; the insert already knows, so it says.
   */
  insertSession(s: NewSession): Promise<{ id: string; startedAt: Date }>;
  /**
   * Stamp a session submitted and keep its score.
   *
   * The conditions are the permission check and they are in the WHERE, not in
   * a read before the write: a run that is not this user's, or is already
   * handed in, matches no row. The answer is whether a row was actually
   * closed, which is what makes "the first post home wins" true rather than
   * hopeful — of two posts racing each other, exactly one updates a row and
   * the other is told no.
   */
  finishSession(userId: string, id: string, score: unknown): Promise<boolean>;
  /**
   * Put a score on a sitting that was DISCARDED, and on nothing else.
   *
   * The one way a closed row's score is written a second time, and it exists
   * for one race: a hand-in files its answers, a discard closes the sitting
   * in the gap before the hand-in's own close, and the answers are left on
   * file under a sitting with no score. The hand-in then claims the row with
   * this. The condition is in the WHERE again — this user's row, and its
   * score still the discard mark `{ "discarded": true }` — so a row that was
   * really graded is never written over, and of two hand-ins only the first
   * gets it. The answer is whether a row was written.
   */
  claimDiscarded(userId: string, id: string, score: unknown): Promise<boolean>;
  /**
   * Every card this user has rated in this course, keyed by card id. Cards
   * never rated are simply absent, which is what makes a card "new".
   */
  cardStates(
    userId: string,
    courseId: string,
  ): Promise<Record<string, CardReview>>;
  /**
   * One card's standing, or null if it has never been rated. Same row
   * `cardStates` would hand back under this id, but read directly rather
   * than through the whole map — rating a card only ever needs this one row,
   * not this user's entire deck state fetched to pick one entry out of it.
   */
  cardState(
    userId: string,
    courseId: string,
    cardId: string,
  ): Promise<CardReview | null>;
  /**
   * Write where a card now stands, replacing the row if there is one.
   *
   * `at` exists for tests and a backfill, the way `NewAttempt.at` does; the
   * app leaves it off and the row is stamped with the moment of the write.
   */
  upsertCardReview(
    userId: string,
    courseId: string,
    cardId: string,
    rating: Rating,
    state: CardState,
    due: string,
    at?: Date,
  ): Promise<void>;
  /**
   * Every run of one kind, newest first — finished and unfinished alike.
   * The exams page prints this: which of the practice exams have been sat,
   * and what they scored.
   */
  listSessions(
    userId: string,
    courseId: string,
    kind: SessionKind,
  ): Promise<Session[]>;
  /**
   * Keep the choices made so far in a run. The whole draft is written each
   * time, replacing what was there. Silent — and it writes nothing — unless
   * the run is this user's and still open: an exam already handed in is
   * finished, and a draft posted afterwards must not change what was sat.
   */
  saveDraft(userId: string, sessionId: string, draft: unknown): Promise<void>;
  /** What this reader chose for this course, or null before they chose. */
  getEnrollment(userId: string, courseId: string): Promise<Enrollment | null>;
  /** Write the choice, replacing the one row if it is already there. */
  upsertEnrollment(
    userId: string,
    courseId: string,
    e: Enrollment,
  ): Promise<void>;
  /**
   * Start a plan from its first day: the choice is written and the ticks this
   * reader has on file for THAT plan of this course are cleared, both or
   * neither. Ticks have no date on them, so old ones would show on the new
   * day 1. Nothing else of the reader's is touched, their other plans' ticks
   * included.
   */
  startPlan(userId: string, courseId: string, e: Enrollment): Promise<void>;
  /** The profile row's settings. Nulls throughout when there is no row. */
  getProfile(userId: string): Promise<Profile>;
  /** Save the reader's zone, creating the profile row if it is missing. */
  setTimezone(userId: string, tz: string): Promise<void>;
  /** Save what the reader is called, creating the profile row if missing. */
  setDisplayName(userId: string, name: string): Promise<void>;
  /** Mark one section read. Marking it again changes nothing. */
  markRead(
    userId: string,
    courseId: string,
    chapter: number,
    section: string,
  ): Promise<void>;
  /** Every section this reader has marked read in this course. */
  sectionsRead(
    userId: string,
    courseId: string,
  ): Promise<{ chapter: number; section: string }[]>;
  /** The rows of a plan this reader has ticked off. */
  tickedRows(
    userId: string,
    courseId: string,
    plan: string,
  ): Promise<{ day: number; row: number }[]>;
  /** Tick one row of one day. Ticking it again changes nothing. */
  tickRow(
    userId: string,
    courseId: string,
    plan: string,
    day: number,
    row: number,
  ): Promise<void>;
  /**
   * Take one tick back: the "Undo" beside "Marked done." for the few seconds
   * after a press (F3-13). Removing a tick that is not there changes nothing.
   */
  untickRow(
    userId: string,
    courseId: string,
    plan: string,
    day: number,
    row: number,
  ): Promise<void>;
  /**
   * Remove every row this user owns in every app table, and then the auth
   * row itself — "Delete my account".
   *
   * The one method on this interface that is NOT one statement: there are
   * eight app tables and no foreign key ties any of them to `auth.users` (see
   * `repo-drizzle.ts` for why), so nothing cascades and each table has to be
   * cleared on purpose, in order, before the auth row can go.
   */
  deleteUser(userId: string): Promise<void>;
}

/* ── one read, many questions ──────────────────────────────────────────── */

/**
 * A repository whose whole-table reads happen once for the life of one page.
 *
 * Progress asks the same five tables between eight and twelve times: the
 * misses, the streak, the twelve subject masteries and the recent accuracy
 * are four readings of ONE answer to "every answer this reader has given",
 * and each of them asks for it separately. That is right for the logic —
 * none of the four should know the other three exist — and wrong for the
 * page, where it is the same query four times over a network.
 *
 * So the reads are memoised for as long as the wrapper lives, which is one
 * request. It is deliberately a wrapper and not a cache inside `drizzleRepo`:
 * a memo with no end is a stale read waiting to happen, and the page that
 * makes one is the page that throws it away.
 *
 * Only the reads that take no narrowing argument beyond their key are held. A
 * read narrowed to a list of question ids is a different query every time it
 * is called and is passed straight through. Nothing that writes is touched —
 * and because nothing here notices a write, this belongs to a page that only
 * reads. Wrapped around a path that writes and then reads back (grading a
 * paper, say), it would answer the read with what was true before the write.
 */
/**
 * `Promise.all`, with every rejection heard.
 *
 * `Promise.all` rejects on the FIRST failure and then stops listening. The
 * other reads are still in flight, and a database that is not answering fails
 * all of them — so the second rejection arrives with no handler on it and Node
 * reports an unhandled rejection, for a page that has already caught the
 * problem and printed "could not be read". Under `--unhandled-rejections=throw`
 * (Node's default since 15) that is the process, not the request.
 *
 * Attaching an empty `catch` to each job marks it handled without changing it:
 * the promises passed to `Promise.all` are the originals, so the first failure
 * still rejects the whole thing exactly as before, and the stragglers no
 * longer escape. The caller decides what a failure means; this only decides
 * that nobody is shouting about it afterwards.
 */
export function allHeard<T extends readonly Promise<unknown>[]>(
  jobs: readonly [...T],
): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
  for (const job of jobs) void job.catch(() => {});
  return Promise.all(jobs) as Promise<{
    -readonly [K in keyof T]: Awaited<T[K]>;
  }>;
}

export function shareReads(repo: StudyRepo): StudyRepo {
  const held = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, make: () => Promise<T>): Promise<T> => {
    const already = held.get(key) as Promise<T> | undefined;
    if (already) return already;
    const fresh = make();
    held.set(key, fresh);
    return fresh;
  };

  return {
    ...repo,
    attemptsFor(userId, courseId, questionIds) {
      if (questionIds) return repo.attemptsFor(userId, courseId, questionIds);
      return once(`attempts::${userId}::${courseId}`, () =>
        repo.attemptsFor(userId, courseId),
      );
    },
    cardStates(userId, courseId) {
      return once(`cards::${userId}::${courseId}`, () =>
        repo.cardStates(userId, courseId),
      );
    },
    sectionsRead(userId, courseId) {
      return once(`read::${userId}::${courseId}`, () =>
        repo.sectionsRead(userId, courseId),
      );
    },
    listSessions(userId, courseId, kind) {
      return once(`sessions::${userId}::${courseId}::${kind}`, () =>
        repo.listSessions(userId, courseId, kind),
      );
    },
    tickedRows(userId, courseId, plan) {
      return once(`ticks::${userId}::${courseId}::${plan}`, () =>
        repo.tickedRows(userId, courseId, plan),
      );
    },
  };
}

/* ── in memory ─────────────────────────────────────────────────────────── */

type MemAttempt = Attempt & { userId: string; courseId: string; seq: number };
type MemSession = Session & { userId: string; courseId: string; seq: number };

/**
 * A `StudyRepo` over two arrays, for the unit tests.
 *
 * It scopes by user and course exactly as the Drizzle one does, so a test
 * that forgets a user id fails here rather than in production. Rows written
 * in the same millisecond come back in the order they went in (newest first),
 * which is what makes "the latest attempt" a definite thing in a test.
 */
export function memoryRepo(): StudyRepo {
  const attempts: MemAttempt[] = [];
  // The (session, question) pairs already on file — the array's half of the
  // partial unique index. Only sittings are in it; an attempt with no session
  // on it is never a duplicate of anything.
  const filed = new Set<string>();
  const runs: MemSession[] = [];
  // Keyed by the same triple the table's primary key uses.
  const cards = new Map<string, CardReview>();
  // The same again for the phase-4 rows: each Map is keyed by exactly the
  // columns its table's primary (or unique) key names, so "on conflict do
  // nothing" and "replace the row" mean here what they mean in Postgres.
  const enrolled = new Map<string, Enrollment>();
  const profileRows = new Map<string, Profile>();
  const read = new Map<
    string,
    { userId: string; courseId: string; chapter: number; section: string }
  >();
  const ticks = new Map<
    string,
    { userId: string; courseId: string; plan: string; day: number; row: number }
  >();
  const userLocks = new Map<string, Promise<unknown>>();
  let seq = 0;
  let nextId = 0;

  /** The key of a row, from the columns its key is made of. */
  const key = (...parts: (string | number)[]) => JSON.stringify(parts);

  /** One run as the interface hands it back, without the bookkeeping. */
  const asSession = (run: MemSession): Session => ({
    id: run.id,
    kind: run.kind,
    ref: run.ref,
    startedAt: run.startedAt,
    submittedAt: run.submittedAt,
    score: run.score,
    draft: run.draft,
  });

  return {
    async insertAttempts(rows) {
      // One statement in Postgres, and one `on conflict do nothing` over the
      // whole of it; here, row by row through the method that carries the
      // same rule, so a batch with a row already on file drops that row and
      // writes the rest — which is what the statement does.
      for (const a of rows) await this.insertAttempt(a);
    },

    async insertAttemptIfNew(a) {
      // Check and write with no await between them: one step, as the
      // database's locked transaction makes it.
      const onFile = attempts.some(
        (r) =>
          r.userId === a.userId &&
          r.courseId === a.courseId &&
          r.questionId === a.questionId,
      );
      if (onFile) return false;
      await this.insertAttempt(a);
      return true;
    },

    async insertAttempt(a) {
      // The mirror of migration 0006's partial unique index: one answer per
      // question per sitting, and no rule at all for an answer made outside
      // one. A second copy is dropped here exactly as Postgres drops it, so
      // the retried hand-in behaves the same over the array as it does over
      // the database — which is the only place the rule is tested.
      if (a.sessionId != null && filed.has(key(a.sessionId, a.questionId))) return;
      if (a.sessionId != null) filed.add(key(a.sessionId, a.questionId));
      attempts.push({
        userId: a.userId,
        courseId: a.courseId,
        questionId: a.questionId,
        chosen: a.chosen,
        correct: a.correct,
        mode: a.mode,
        sessionId: a.sessionId ?? null,
        at: a.at ?? new Date(),
        seq: seq++,
      });
    },

    async countAttemptsSince(userId, courseIds, since) {
      return attempts.filter(
        (r) =>
          r.userId === userId &&
          courseIds.includes(r.courseId) &&
          r.at.getTime() >= since.getTime(),
      ).length;
    },

    async countSessionsSince(userId, courseIds, since, kind) {
      return runs.filter(
        (s) =>
          s.userId === userId &&
          courseIds.includes(s.courseId) &&
          s.startedAt.getTime() >= since.getTime() &&
          (kind === undefined || s.kind === kind),
      ).length;
    },

    async withUserLock(userId, fn) {
      const prev = userLocks.get(userId) ?? Promise.resolve();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const tail = prev.then(() => gate);
      userLocks.set(userId, tail);
      await prev;
      try {
        return await fn(this);
      } finally {
        release();
        if (userLocks.get(userId) === tail) userLocks.delete(userId);
      }
    },

    async attemptsFor(userId, courseId, questionIds) {
      if (questionIds && questionIds.length === 0) return [];
      const wanted = questionIds ? new Set(questionIds) : null;
      return attempts
        .filter(
          (r) =>
            r.userId === userId &&
            r.courseId === courseId &&
            (!wanted || wanted.has(r.questionId)),
        )
        .sort((a, b) => b.at.getTime() - a.at.getTime() || b.seq - a.seq)
        .map((r) => ({
          questionId: r.questionId,
          chosen: r.chosen,
          correct: r.correct,
          mode: r.mode,
          sessionId: r.sessionId,
          at: r.at,
        }));
    },

    async findOpenSession(userId, courseId, kind, ref) {
      const open = runs
        .filter(
          (s) =>
            s.userId === userId &&
            s.courseId === courseId &&
            s.kind === kind &&
            s.ref === ref &&
            s.submittedAt === null,
        )
        // Newest first, and insertion order breaks a tie: two runs opened in
        // the same millisecond are a test writing them back to back, and
        // "the newest" still has to be one definite row.
        .sort(
          (a, b) => b.startedAt.getTime() - a.startedAt.getTime() || b.seq - a.seq,
        );
      const run = open[0];
      return run ? asSession(run) : null;
    },

    async findSession(userId, courseId, id) {
      const run = runs.find(
        (s) => s.id === id && s.userId === userId && s.courseId === courseId,
      );
      return run ? asSession(run) : null;
    },

    async finishedRefs(userId, courseId, kind) {
      return runs
        .filter(
          (s) =>
            s.userId === userId &&
            s.courseId === courseId &&
            s.kind === kind &&
            s.submittedAt !== null,
        )
        .map((s) => s.ref);
    },

    async insertSession(s) {
      const id = `session-${++nextId}`;
      const startedAt = new Date();
      runs.push({
        id,
        userId: s.userId,
        courseId: s.courseId,
        kind: s.kind,
        ref: s.ref,
        startedAt,
        submittedAt: null,
        score: null,
        draft: null,
        seq: seq++,
      });
      return { id, startedAt };
    },

    async finishSession(userId, id, score) {
      // The same three conditions the UPDATE carries: this user's, and still
      // open. A run already handed in matches nothing and the answer is no.
      const run = runs.find(
        (s) => s.id === id && s.userId === userId && s.submittedAt === null,
      );
      if (!run) return false;
      run.submittedAt = new Date();
      run.score = score;
      return true;
    },

    async claimDiscarded(userId, id, score) {
      // The same conditions the UPDATE carries: this user's, closed, and
      // still wearing the discard mark. Checked by its one field rather than
      // by importing the mark, which lives with the exam rules: this file is
      // the repository and does not import the rules it serves.
      const run = runs.find(
        (s) =>
          s.id === id &&
          s.userId === userId &&
          s.submittedAt !== null &&
          !!s.score &&
          typeof s.score === "object" &&
          (s.score as Record<string, unknown>).discarded === true,
      );
      if (!run) return false;
      run.score = score;
      return true;
    },

    async cardStates(userId, courseId) {
      const out: Record<string, CardReview> = {};
      for (const [key, row] of cards) {
        const [u, c, id] = JSON.parse(key) as [string, string, string];
        if (u !== userId || c !== courseId) continue;
        out[id] = {
          state: row.state,
          due: row.due,
          rating: row.rating,
          reviewedAt: row.reviewedAt,
        };
      }
      return out;
    },

    async cardState(userId, courseId, cardId) {
      return cards.get(JSON.stringify([userId, courseId, cardId])) ?? null;
    },

    async upsertCardReview(userId, courseId, cardId, rating, state, due, at) {
      // The primary key is (user, course, card): rating the same card again
      // replaces the row, exactly as the ON CONFLICT does in Postgres.
      cards.set(JSON.stringify([userId, courseId, cardId]), {
        state,
        due,
        rating,
        reviewedAt: at ?? new Date(),
      });
    },

    async listSessions(userId, courseId, kind) {
      return runs
        .filter(
          (s) =>
            s.userId === userId && s.courseId === courseId && s.kind === kind,
        )
        // Newest first, insertion order breaking a tie — the same order the
        // Drizzle one asks Postgres for, so a test can say "the newest run"
        // and mean one definite row.
        .sort(
          (a, b) =>
            b.startedAt.getTime() - a.startedAt.getTime() || b.seq - a.seq,
        )
        .map(asSession);
    },

    async saveDraft(userId, sessionId, draft) {
      const run = runs.find((s) => s.id === sessionId && s.userId === userId);
      // A handed-in run is finished; what it was sat with does not change.
      if (!run || run.submittedAt !== null) return;
      run.draft = draft;
    },

    async getEnrollment(userId, courseId) {
      return enrolled.get(key(userId, courseId)) ?? null;
    },

    async upsertEnrollment(userId, courseId, e) {
      // Unique on (user, course): choosing again replaces the row.
      enrolled.set(key(userId, courseId), {
        examDate: e.examDate,
        plan: e.plan,
        planStart: e.planStart,
      });
    },

    async startPlan(userId, courseId, e) {
      for (const [k, r] of ticks)
        if (r.userId === userId && r.courseId === courseId && r.plan === e.plan)
          ticks.delete(k);
      enrolled.set(key(userId, courseId), {
        examDate: e.examDate,
        plan: e.plan,
        planStart: e.planStart,
      });
    },

    async getProfile(userId) {
      return profileRows.get(userId) ?? EMPTY_PROFILE;
    },

    // One row per reader with two columns in it: saving either field leaves
    // the other where it was, which is what the `set` on the real upsert
    // names one column and not the whole row for.
    async setTimezone(userId, tz) {
      const held = profileRows.get(userId) ?? EMPTY_PROFILE;
      profileRows.set(userId, { ...held, timezone: tz });
    },

    async setDisplayName(userId, name) {
      const held = profileRows.get(userId) ?? EMPTY_PROFILE;
      profileRows.set(userId, { ...held, displayName: name });
    },

    async markRead(userId, courseId, chapter, section) {
      const k = key(userId, courseId, section);
      // The primary key is (user, course, section) and the insert says ON
      // CONFLICT DO NOTHING: the first read stands, a second changes nothing.
      if (read.has(k)) return;
      read.set(k, { userId, courseId, chapter, section });
    },

    async sectionsRead(userId, courseId) {
      return [...read.values()]
        .filter((r) => r.userId === userId && r.courseId === courseId)
        .map((r) => ({ chapter: r.chapter, section: r.section }));
    },

    async tickedRows(userId, courseId, plan) {
      return [...ticks.values()]
        .filter(
          (r) => r.userId === userId && r.courseId === courseId && r.plan === plan,
        )
        .map((r) => ({ day: r.day, row: r.row }));
    },

    async tickRow(userId, courseId, plan, day, row) {
      ticks.set(key(userId, courseId, plan, day, row), {
        userId,
        courseId,
        plan,
        day,
        row,
      });
    },

    async untickRow(userId, courseId, plan, day, row) {
      ticks.delete(key(userId, courseId, plan, day, row));
    },

    async deleteUser(userId) {
      // Every map and array above, filtered down to what is not this user's.
      // There is no auth table over here to remove a row from — the memory
      // repository has no `auth.users` — so this is the whole of what the
      // real one does minus its last statement. (Order does not matter
      // here; in the real one the profile row must go before the auth row,
      // because app.delete_auth_user refuses while it exists.)
      for (let i = attempts.length - 1; i >= 0; i--) {
        if (attempts[i].userId === userId) attempts.splice(i, 1);
      }
      for (let i = runs.length - 1; i >= 0; i--) {
        if (runs[i].userId === userId) runs.splice(i, 1);
      }
      for (const [k] of cards) {
        const [u] = JSON.parse(k) as [string, string, string];
        if (u === userId) cards.delete(k);
      }
      for (const [k] of enrolled) {
        const [u] = JSON.parse(k) as [string, string];
        if (u === userId) enrolled.delete(k);
      }
      profileRows.delete(userId);
      for (const [k, row] of read) {
        if (row.userId === userId) read.delete(k);
      }
      for (const [k, row] of ticks) {
        if (row.userId === userId) ticks.delete(k);
      }
    },
  };
}

/* ── Drizzle ───────────────────────────────────────────────────────────── */

/**
 * The real repository lives in `repo-drizzle.ts` — it is the half that needs
 * the driver, and it is twice the size of everything above. Re-exported here
 * so every caller goes on importing `drizzleRepo` from `@/lib/study/repo`.
 */
/** Run `fn` under the repository's per-user lock when available. */
export function withStudyLock<T>(
  repo: StudyRepo,
  userId: string,
  fn: (lockedRepo: StudyRepo) => Promise<T>,
): Promise<T> {
  return repo.withUserLock ? repo.withUserLock(userId, fn) : fn(repo);
}

export { drizzleRepo } from "./repo-drizzle";
