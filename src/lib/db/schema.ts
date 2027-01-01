import { sql } from "drizzle-orm";
import { pgSchema, uuid, text, date, timestamp, integer, boolean, jsonb, char, index, primaryKey, unique, uniqueIndex } from "drizzle-orm/pg-core";

export const app = pgSchema("app");

export const attemptMode = app.enum("attempt_mode", ["inline", "round", "mixed", "exam"]);
export const sessionKind = app.enum("session_kind", ["round", "mixed", "exam"]);
export const entitlementSource = app.enum("entitlement_source", ["free", "purchase", "code"]);

const userId = () => uuid("user_id").notNull();

export const profiles = app.table("profiles", {
  userId: uuid("user_id").primaryKey(),
  displayName: text("display_name"),
  // The reader's own time zone, as the browser names it ("America/New_York").
  // A plan counts calendar days, so "what day is it" has to be answered in
  // the reader's zone and not the server's — and on a server rendered page
  // the browser is not there to ask, so the answer is kept here. Null until
  // the onboarding form saves one; `todayIn` falls back to UTC.
  timezone: text("timezone"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const enrollments = app.table(
  "enrollments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: userId(),
    courseId: text("course_id").notNull(),
    examDate: date("exam_date"),
    plan: text("plan"),
    planStart: date("plan_start"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.userId, t.courseId)],
);

export const readProgress = app.table(
  "read_progress",
  {
    userId: userId(),
    courseId: text("course_id").notNull(),
    chapter: integer("chapter").notNull(),
    section: text("section").notNull(),
    doneAt: timestamp("done_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.courseId, t.section] })],
);

export const questionAttempts = app.table(
  "question_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: userId(),
    courseId: text("course_id").notNull(),
    questionId: text("question_id").notNull(),
    chosen: char("chosen", { length: 1 }).notNull(),
    correct: boolean("correct").notNull(),
    mode: attemptMode("mode").notNull(),
    sessionId: uuid("session_id"),
    at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    // Every read of this table is "this user, this course, newest first" —
    // the misses queue, the latest answers on a page, a chapter's progress.
    // Without the index each of those is a scan of every attempt ever saved.
    index("question_attempts_user_course_at").on(t.userId, t.courseId, t.at.desc()),
    // One answer per question per sitting. A handed-in paper files up to
    // sixty rows in one statement, and a post that is retried — a flaky
    // connection, a reader pressing Hand in twice — used to file the whole
    // paper a second time and count it twice in every number read off this
    // table. The database refuses the second copy now, so the retry is a
    // no-op rather than a duplicate sitting.
    //
    // Partial, because an attempt outside a sitting has no session id: a
    // reader answering the same inline question three times is three real
    // answers, and NULLs are distinct in Postgres anyway, so this index
    // simply does not hold those rows.
    uniqueIndex("question_attempts_session_question")
      .on(t.sessionId, t.questionId)
      .where(sql`${t.sessionId} is not null`),
  ],
);

export const sessions = app.table(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: userId(),
    courseId: text("course_id").notNull(),
    kind: sessionKind("kind").notNull(),
    ref: text("ref").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    score: jsonb("score"),
    // An exam's answers while it is still being sat. Unlike practice, an
    // exam's choices are not attempts until it is handed in — nothing is
    // marked until then — so they live on the run itself and are replaced
    // whole each time. Null on every run that has saved nothing.
    draft: jsonb("draft"),
  },
  // Every read of this table is "this user, this course, runs of one kind,
  // newest first": the open run of a round, the exams already sat. Without
  // the index each of those is a scan of every run ever opened.
  (t) => [
    index("sessions_user_course_kind_started").on(
      t.userId,
      t.courseId,
      t.kind,
      t.startedAt.desc(),
    ),
  ],
);

export const cardReviews = app.table(
  "card_reviews",
  {
    userId: userId(),
    courseId: text("course_id").notNull(),
    cardId: text("card_id").notNull(),
    rating: integer("rating").notNull(),
    due: date("due").notNull(),
    state: jsonb("state").notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.courseId, t.cardId] })],
);

export const planProgress = app.table(
  "plan_progress",
  {
    userId: userId(),
    courseId: text("course_id").notNull(),
    plan: text("plan").notNull(),
    day: integer("day").notNull(),
    row: integer("row").notNull(),
    doneAt: timestamp("done_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.courseId, t.plan, t.day, t.row] })],
);

// The course is free and no page reads this table, but it has to stay: the
// sign-up trigger (`drizzle/0003_signup_trigger_conflict.sql`) still writes a
// row here for every new account, and dropping the table before that trigger is
// rewritten would make every sign-up fail.
// One row per person per course. The unique pair is what lets the sign-up
// trigger say ON CONFLICT DO NOTHING instead of failing the whole sign-up.
export const entitlements = app.table(
  "entitlements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: userId(),
    courseId: text("course_id").notNull(),
    source: entitlementSource("source").notNull(),
    expires: date("expires"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.userId, t.courseId)],
);

export const corrections = app.table("corrections", {
  id: uuid("id").defaultRandom().primaryKey(),
  courseId: text("course_id").notNull(),
  file: text("file").notNull(),
  location: text("location").notNull(),
  text: text("text").notNull(),
  publishedAt: date("published_at").notNull(),
});
