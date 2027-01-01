/**
 * The Drizzle half of `StudyRepo` — the one that touches Postgres.
 *
 * Split out of `repo.ts` so the interface, the types and `memoryRepo()` can
 * be read on their own: the rules are tested against the array, and this file
 * is the thin translation of the same methods into statements. Every method is
 * one statement, and every statement carries `eq(table.userId, userId)`. A
 * user id always comes from `currentUser()` on the server; a request never
 * supplies one.
 *
 * `repo.ts` re-exports `drizzleRepo`, so callers import it from either.
 */

import { and, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { getDb } from "@/lib/db";
import {
  cardReviews,
  entitlements,
  enrollments,
  planProgress,
  profiles,
  questionAttempts,
  readProgress,
  sessions,
} from "@/lib/db/schema";
import type { CardState, Rating } from "@/lib/engine/types";
import { EMPTY_PROFILE } from "./profile";
import type { CardReview, Enrollment, StudyRepo } from "./repo";

/** The client `getDb()` builds. Taken from its return type so this file does
 * not import the module itself — a unit test may import `memoryRepo` without
 * dragging a Postgres driver in behind it. */
type Db = ReturnType<typeof getDb>;

/**
 * `jsonb` comes back from Postgres as `unknown` — nothing stops a row from
 * being hand-edited or written by a future migration into a shape ts-fsrs
 * cannot read. This checks only that the numeric fields the engine actually
 * reads are numbers (or, for `last`, `null`); it does not check ranges. A
 * row that fails is skipped rather than handed to the scheduler to throw on.
 */
function isValidCardState(value: unknown): value is CardState {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.due === "number" &&
    typeof s.stability === "number" &&
    typeof s.difficulty === "number" &&
    typeof s.reps === "number" &&
    typeof s.lapses === "number" &&
    (s.last === null || typeof s.last === "number")
  );
}

/** The columns a `Session` is made of, so the three reads of the table
 * cannot drift apart — one of them forgetting `draft` would be an exam that
 * silently reopens empty. */
const SESSION_COLUMNS = {
  id: sessions.id,
  kind: sessions.kind,
  ref: sessions.ref,
  startedAt: sessions.startedAt,
  submittedAt: sessions.submittedAt,
  score: sessions.score,
  draft: sessions.draft,
};

/**
 * What a second copy of an answer already on file conflicts with.
 *
 * `question_attempts_session_question` (migration 0006) is a PARTIAL unique
 * index — one answer per question per sitting, and no rule at all for the
 * rows with no sitting on them. Postgres only infers a partial index when the
 * conflict target repeats its predicate, which is what the `where` here is;
 * without it the statement would fail to match any index and error instead.
 *
 * So the clause needs no guard of its own: a row with no `session_id` is not
 * in the index, cannot conflict, and is inserted as it always was. A row that
 * IS in a sitting and is already on file is skipped — which is what makes a
 * retried hand-in (a flaky connection, a second press) a no-op rather than a
 * second copy of the whole paper counted in every number read off the table.
 */
const ONE_PER_SITTING = {
  target: [questionAttempts.sessionId, questionAttempts.questionId],
  where: sql`${questionAttempts.sessionId} is not null`,
};

/** Write the reader's one row for a course, on its own or inside a transaction. */
async function writeEnrollment(
  on: Pick<Db, "insert">,
  userId: string,
  courseId: string,
  e: Enrollment,
): Promise<void> {
  await on
    .insert(enrollments)
    .values({
      userId,
      courseId,
      examDate: e.examDate,
      plan: e.plan,
      planStart: e.planStart,
    })
    .onConflictDoUpdate({
      target: [enrollments.userId, enrollments.courseId],
      set: { examDate: e.examDate, plan: e.plan, planStart: e.planStart },
    });
}

/**
 * The real repository. Not covered by the unit tests — there is no database
 * in them — so it is kept to one statement per method (`deleteUser`,
 * `startPlan` and `insertAttemptIfNew` excepted, for the reasons given on them) and checked live in Task 2, where a
 * real row is written and read back.
 */
export function drizzleRepo(db: Db): StudyRepo {
  return {
    async insertAttempt(a) {
      await db
        .insert(questionAttempts)
        .values({
          userId: a.userId,
          courseId: a.courseId,
          questionId: a.questionId,
          chosen: a.chosen,
          correct: a.correct,
          mode: a.mode,
          sessionId: a.sessionId ?? null,
          ...(a.at ? { at: a.at } : {}),
        })
        .onConflictDoNothing(ONE_PER_SITTING);
    },

    async insertAttempts(rows) {
      // Nothing to write is not a statement worth sending, and Drizzle will
      // not take a `values([])` anyway.
      if (!rows.length) return;
      await db
        .insert(questionAttempts)
        .values(
          rows.map((a) => ({
            userId: a.userId,
            courseId: a.courseId,
            questionId: a.questionId,
            chosen: a.chosen,
            correct: a.correct,
            mode: a.mode,
            sessionId: a.sessionId ?? null,
            ...(a.at ? { at: a.at } : {}),
          })),
        )
        .onConflictDoNothing(ONE_PER_SITTING);
    },

    /**
     * Not one statement, on purpose. A single `insert ... where not exists`
     * does not close the race: under Postgres's default isolation two such
     * statements started together both look before either has written, and
     * both write. So this is a short transaction that first locks this
     * reader's own `profiles` row (`select ... for update`, released when the
     * transaction ends), then looks, then writes. A second tab's Add waits on
     * that row lock, and when it looks it sees the first tab's row.
     *
     * A row lock and not `pg_advisory_xact_lock`: the live site reaches the
     * database through Cloudflare Hyperdrive, whose docs list advisory locks
     * as unsupported; an ordinary `for update` inside a transaction is plain
     * SQL any pooler passes through. The insert before it makes sure the row
     * is there to lock (the sign-up trigger writes it, as in `setTimezone`;
     * this covers a reader whose row predates the trigger). Saving a name or a
     * time zone may wait the length of one Add on the same reader; ordinary
     * answers never touch this row, so they never wait on it.
     */
    async insertAttemptIfNew(a) {
      return db.transaction(async (tx) => {
        await tx.insert(profiles).values({ userId: a.userId }).onConflictDoNothing();
        await tx
          .select({ userId: profiles.userId })
          .from(profiles)
          .where(eq(profiles.userId, a.userId))
          .for("update");
        const onFile = await tx
          .select({ id: questionAttempts.id })
          .from(questionAttempts)
          .where(
            and(
              eq(questionAttempts.userId, a.userId),
              eq(questionAttempts.courseId, a.courseId),
              eq(questionAttempts.questionId, a.questionId),
            ),
          )
          .limit(1);
        if (onFile.length > 0) return false;
        await tx
          .insert(questionAttempts)
          .values({
            userId: a.userId,
            courseId: a.courseId,
            questionId: a.questionId,
            chosen: a.chosen,
            correct: a.correct,
            mode: a.mode,
            sessionId: a.sessionId ?? null,
            ...(a.at ? { at: a.at } : {}),
          })
          .onConflictDoNothing(ONE_PER_SITTING);
        return true;
      });
    },

    async countAttemptsSince(userId, courseIds, since) {
      // No course, nothing to count, and `inArray` will not take an empty list.
      if (!courseIds.length) return 0;
      // `user_id = ? and course_id in (...) and at >= ?` is a range on the
      // (user, course, at) index for each course: it reads today's rows and
      // nothing older, however long the account's history is.
      const [row] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(questionAttempts)
        .where(
          and(
            eq(questionAttempts.userId, userId),
            inArray(questionAttempts.courseId, courseIds),
            gte(questionAttempts.at, since),
          ),
        );
      return Number(row?.n ?? 0);
    },

    async countSessionsSince(userId, courseIds, since, kind) {
      if (!courseIds.length) return 0;
      const [row] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(sessions)
        .where(
          and(
            eq(sessions.userId, userId),
            inArray(sessions.courseId, courseIds),
            gte(sessions.startedAt, since),
            ...(kind ? [eq(sessions.kind, kind)] : []),
          ),
        );
      return Number(row?.n ?? 0);
    },

    async withUserLock(userId, fn) {
      return db.transaction(async (tx) => {
        await tx.insert(profiles).values({ userId }).onConflictDoNothing();
        await tx
          .select({ userId: profiles.userId })
          .from(profiles)
          .where(eq(profiles.userId, userId))
          .for("update");
        return fn(drizzleRepo(tx as unknown as Db));
      });
    },

    async attemptsFor(userId, courseId, questionIds) {
      // `inArray` with nothing in it is not a query worth sending.
      if (questionIds && questionIds.length === 0) return [];
      const rows = await db
        .select({
          questionId: questionAttempts.questionId,
          chosen: questionAttempts.chosen,
          correct: questionAttempts.correct,
          mode: questionAttempts.mode,
          sessionId: questionAttempts.sessionId,
          at: questionAttempts.at,
        })
        .from(questionAttempts)
        .where(
          and(
            eq(questionAttempts.userId, userId),
            eq(questionAttempts.courseId, courseId),
            ...(questionIds
              ? [inArray(questionAttempts.questionId, questionIds)]
              : []),
          ),
        )
        // `at` alone leaves two answers stamped in the same millisecond in
        // whatever order Postgres felt like; the id settles it, so "the
        // latest attempt" is one row and the same row on every read.
        // `memoryRepo` breaks the same tie by insertion order.
        .orderBy(desc(questionAttempts.at), desc(questionAttempts.id));
      return rows;
    },

    async findOpenSession(userId, courseId, kind, ref) {
      const rows = await db
        .select(SESSION_COLUMNS)
        .from(sessions)
        .where(
          and(
            eq(sessions.userId, userId),
            eq(sessions.courseId, courseId),
            eq(sessions.kind, kind),
            eq(sessions.ref, ref),
            isNull(sessions.submittedAt),
          ),
        )
        // Newest first, because "Start again" leaves the run it restarted
        // open beside the new one: the run a reader carries on with is the
        // one they started last. Served by the
        // sessions(user_id, course_id, kind, started_at desc) index in
        // migration 0005. The id breaks a tie, the way it does for
        // `listSessions` and for attempts: two runs opened in the same
        // millisecond must still resolve to one definite row, and the same
        // one on every read.
        .orderBy(desc(sessions.startedAt), desc(sessions.id))
        .limit(1);
      return rows[0] ?? null;
    },

    async findSession(userId, courseId, id) {
      const rows = await db
        .select(SESSION_COLUMNS)
        .from(sessions)
        .where(
          and(
            eq(sessions.id, id),
            eq(sessions.userId, userId),
            eq(sessions.courseId, courseId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    async finishedRefs(userId, courseId, kind) {
      const rows = await db
        .select({ ref: sessions.ref })
        .from(sessions)
        .where(
          and(
            eq(sessions.userId, userId),
            eq(sessions.courseId, courseId),
            eq(sessions.kind, kind),
            isNotNull(sessions.submittedAt),
          ),
        );
      return rows.map((r) => r.ref);
    },

    async insertSession(s) {
      const rows = await db
        .insert(sessions)
        .values({
          userId: s.userId,
          courseId: s.courseId,
          kind: s.kind,
          ref: s.ref,
        })
        // `started_at` is the database's own stamp, and an exam's clock runs
        // from it. Returning it here is what saves the caller a second read
        // of the row it just wrote.
        .returning({ id: sessions.id, startedAt: sessions.startedAt });
      return rows[0];
    },

    async finishSession(userId, id, score) {
      // `isNull(submitted_at)` is the lock. Without it a second post would
      // overwrite the score of the sitting the first one graded, and both
      // callers would be told they had closed it.
      const rows = await db
        .update(sessions)
        .set({ submittedAt: new Date(), score })
        .where(
          and(
            eq(sessions.id, id),
            eq(sessions.userId, userId),
            isNull(sessions.submittedAt),
          ),
        )
        .returning({ id: sessions.id });
      return rows.length > 0;
    },

    async claimDiscarded(userId, id, score) {
      // `score ->> 'discarded' = 'true'` is the lock, the way
      // `submitted_at IS NULL` is in `finishSession`: only a row still
      // wearing the discard mark matches, so a graded sitting is never
      // written over and two hand-ins cannot both claim one row.
      const rows = await db
        .update(sessions)
        .set({ score })
        .where(
          and(
            eq(sessions.id, id),
            eq(sessions.userId, userId),
            isNotNull(sessions.submittedAt),
            sql`${sessions.score} ->> 'discarded' = 'true'`,
          ),
        )
        .returning({ id: sessions.id });
      return rows.length > 0;
    },

    async cardStates(userId, courseId) {
      const rows = await db
        .select({
          cardId: cardReviews.cardId,
          rating: cardReviews.rating,
          due: cardReviews.due,
          state: cardReviews.state,
          reviewedAt: cardReviews.reviewedAt,
        })
        .from(cardReviews)
        .where(
          and(
            eq(cardReviews.userId, userId),
            eq(cardReviews.courseId, courseId),
          ),
        );
      const out: Record<string, CardReview> = {};
      for (const row of rows) {
        if (!isValidCardState(row.state)) continue;
        out[row.cardId] = {
          state: row.state,
          due: row.due,
          rating: row.rating as Rating,
          reviewedAt: row.reviewedAt,
        };
      }
      return out;
    },

    async cardState(userId, courseId, cardId) {
      const rows = await db
        .select({
          rating: cardReviews.rating,
          due: cardReviews.due,
          state: cardReviews.state,
          reviewedAt: cardReviews.reviewedAt,
        })
        .from(cardReviews)
        .where(
          and(
            eq(cardReviews.userId, userId),
            eq(cardReviews.courseId, courseId),
            eq(cardReviews.cardId, cardId),
          ),
        )
        .limit(1);
      const row = rows[0];
      if (!row || !isValidCardState(row.state)) return null;
      return {
        state: row.state,
        due: row.due,
        rating: row.rating as Rating,
        reviewedAt: row.reviewedAt,
      };
    },

    async upsertCardReview(userId, courseId, cardId, rating, state, due, at) {
      const reviewedAt = at ?? new Date();
      await db
        .insert(cardReviews)
        .values({ userId, courseId, cardId, rating, due, state, reviewedAt })
        .onConflictDoUpdate({
          target: [cardReviews.userId, cardReviews.courseId, cardReviews.cardId],
          set: { rating, due, state, reviewedAt },
        });
    },

    async listSessions(userId, courseId, kind) {
      return db
        .select(SESSION_COLUMNS)
        .from(sessions)
        .where(
          and(
            eq(sessions.userId, userId),
            eq(sessions.courseId, courseId),
            eq(sessions.kind, kind),
          ),
        )
        // Served whole by sessions(user_id, course_id, kind, started_at desc)
        // in migration 0005. The id breaks a tie the way it does for
        // attempts, so the order is the same order on every read.
        .orderBy(desc(sessions.startedAt), desc(sessions.id));
    },

    async saveDraft(userId, sessionId, draft) {
      // The three conditions are the permission check, and they are in the
      // WHERE rather than in a read before the write: a run that is not this
      // user's, or is already handed in, matches no row and nothing happens.
      await db
        .update(sessions)
        // `draft ?? null`, never `draft`: an `undefined` in a Drizzle `set`
        // is dropped from the statement, and a `set` with nothing left in it
        // is not an UPDATE Postgres will take.
        .set({ draft: draft ?? null })
        .where(
          and(
            eq(sessions.id, sessionId),
            eq(sessions.userId, userId),
            isNull(sessions.submittedAt),
          ),
        );
    },

    async getEnrollment(userId, courseId) {
      const rows = await db
        .select({
          examDate: enrollments.examDate,
          plan: enrollments.plan,
          planStart: enrollments.planStart,
        })
        .from(enrollments)
        .where(
          and(
            eq(enrollments.userId, userId),
            eq(enrollments.courseId, courseId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    async upsertEnrollment(userId, courseId, e) {
      await writeEnrollment(db, userId, courseId, e);
    },

    // Two statements in one transaction, so a save that fails halfway leaves the reader's old
    // plan and every tick where they were: "The plan did not save" is true.
    async startPlan(userId, courseId, e) {
      await db.transaction(async (tx) => {
        if (e.plan !== null)
          await tx
            .delete(planProgress)
            .where(
              and(
                eq(planProgress.userId, userId),
                eq(planProgress.courseId, courseId),
                eq(planProgress.plan, e.plan),
              ),
            );
        await writeEnrollment(tx, userId, courseId, e);
      });
    },

    async getProfile(userId) {
      const rows = await db
        .select({
          timezone: profiles.timezone,
          displayName: profiles.displayName,
        })
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);
      return rows[0] ?? EMPTY_PROFILE;
    },

    async setTimezone(userId, tz) {
      // The sign-up trigger writes the profile row, so this is an update in
      // practice; the insert is what keeps a reader whose row predates the
      // trigger — or was removed — from silently saving nothing.
      await db
        .insert(profiles)
        .values({ userId, timezone: tz })
        .onConflictDoUpdate({
          target: profiles.userId,
          set: { timezone: tz },
        });
    },

    // The same shape as `setTimezone`, and for the same reason: the row is
    // the trigger's in practice, and the insert is only there for a reader
    // whose row predates it. `set` names the one column, so saving a name
    // does not blank the zone beside it.
    async setDisplayName(userId, name) {
      await db
        .insert(profiles)
        .values({ userId, displayName: name })
        .onConflictDoUpdate({
          target: profiles.userId,
          set: { displayName: name },
        });
    },

    async markRead(userId, courseId, chapter, section) {
      await db
        .insert(readProgress)
        .values({ userId, courseId, chapter, section })
        // Read again is still read once: the first time stands, and `done_at`
        // stays the day it was first finished. The target is named rather
        // than left to the planner: untargeted, the clause swallows a
        // conflict on ANY constraint the table grows later, and a write that
        // silently does nothing is the hardest kind of bug to see.
        .onConflictDoNothing({
          target: [readProgress.userId, readProgress.courseId, readProgress.section],
        });
    },

    async sectionsRead(userId, courseId) {
      return db
        .select({
          chapter: readProgress.chapter,
          section: readProgress.section,
        })
        .from(readProgress)
        .where(
          and(
            eq(readProgress.userId, userId),
            eq(readProgress.courseId, courseId),
          ),
        );
    },

    async tickedRows(userId, courseId, plan) {
      return db
        .select({ day: planProgress.day, row: planProgress.row })
        .from(planProgress)
        .where(
          and(
            eq(planProgress.userId, userId),
            eq(planProgress.courseId, courseId),
            eq(planProgress.plan, plan),
          ),
        );
    },

    async tickRow(userId, courseId, plan, day, row) {
      await db
        .insert(planProgress)
        .values({ userId, courseId, plan, day, row })
        // Ticking a row twice is ticking it once. Named target, for the
        // reason `markRead` gives.
        .onConflictDoNothing({
          target: [
            planProgress.userId,
            planProgress.courseId,
            planProgress.plan,
            planProgress.day,
            planProgress.row,
          ],
        });
    },

    async untickRow(userId, courseId, plan, day, row) {
      // The row's whole primary key, so one tick and never more than one.
      await db
        .delete(planProgress)
        .where(
          and(
            eq(planProgress.userId, userId),
            eq(planProgress.courseId, courseId),
            eq(planProgress.plan, plan),
            eq(planProgress.day, day),
            eq(planProgress.row, row),
          ),
        );
    },

    /**
     * "Delete my account" — the one method here that is not one statement.
     *
     * None of the eight tables in `app` carries a foreign key to
     * `auth.users` (see `schema.ts`), so Postgres will not cascade a delete
     * of the auth row into any of them on its own; each has to be cleared by
     * hand, and the transaction is what makes the whole removal one success
     * or one failure rather than a reader half-erased by a connection that
     * dropped partway through.
     *
     * The auth row goes LAST, deliberately: `currentUser()` reads it to
     * answer every `eq(table.userId, userId)` above. Removing it first would
     * leave the eight tables' rows orphaned with no session left to prove
     * they were ever this user's, in the one step a retry could not repeat.
     *
     * The app connects as `obr_app` (migration 0007), which cannot reach the
     * `auth` schema at all, so the auth row goes through
     * `app.delete_auth_user`: a locked function that runs that one delete
     * with its owner's rights, which only `obr_app` may call. It runs inside
     * this transaction, so a failure there undoes the eight deletes too.
     * There is no service-role key here, so this function is the only path.
     * Until 0007 is applied to a database, this call fails there and the
     * whole delete is refused (nothing is removed).
     *
     * The `profiles` delete must stay before that call: the function refuses
     * while the reader's profile row still exists (0007), so a bare call
     * cannot remove an account on its own.
     */
    async deleteUser(userId) {
      await db.transaction(async (tx) => {
        await tx.delete(questionAttempts).where(eq(questionAttempts.userId, userId));
        await tx.delete(sessions).where(eq(sessions.userId, userId));
        await tx.delete(cardReviews).where(eq(cardReviews.userId, userId));
        await tx.delete(readProgress).where(eq(readProgress.userId, userId));
        await tx.delete(planProgress).where(eq(planProgress.userId, userId));
        await tx.delete(enrollments).where(eq(enrollments.userId, userId));
        await tx.delete(entitlements).where(eq(entitlements.userId, userId));
        await tx.delete(profiles).where(eq(profiles.userId, userId));
        await tx.execute(sql`select app.delete_auth_user(${userId}::uuid)`);
      });
    },
  };
}
