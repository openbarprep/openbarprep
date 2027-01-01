import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getTableColumns } from "drizzle-orm";
import * as s from "@/lib/db/schema";

describe("schema", () => {
  it("every progress table carries course_id and user_id", () => {
    for (const t of [s.enrollments, s.readProgress, s.questionAttempts, s.sessions, s.cardReviews, s.planProgress, s.entitlements]) {
      const cols = getTableColumns(t); expect(cols.courseId).toBeDefined(); expect(cols.userId).toBeDefined();
    }
  });
  it("calendar dates stay strings, never JS Date objects", () => {
    const cols = [
      getTableColumns(s.enrollments).examDate,
      getTableColumns(s.enrollments).planStart,
      getTableColumns(s.cardReviews).due,
      getTableColumns(s.entitlements).expires,
      getTableColumns(s.corrections).publishedAt,
    ];
    for (const c of cols) {
      expect(c.getSQLType()).toBe("date");
      expect(c.dataType).toBe("string");
    }
  });
});

describe("migration 0005", () => {
  const sql = readFileSync(
    join(__dirname, "..", "..", "drizzle", "0005_phase4.sql"),
    "utf8",
  );

  it("adds the reader's zone and the exam draft, both nullable", () => {
    expect(getTableColumns(s.profiles).timezone.notNull).toBe(false);
    expect(getTableColumns(s.sessions).draft.notNull).toBe(false);
    expect(sql).toMatch(/ALTER TABLE "app"\."profiles" ADD COLUMN "timezone" text/);
    expect(sql).toMatch(/ALTER TABLE "app"\."sessions" ADD COLUMN "draft" jsonb/);
  });

  // Every read of sessions is "this user, this course, one kind, newest
  // first"; without this each is a scan of every run ever opened.
  it("indexes the runs the way every query reads them", () => {
    expect(sql).toMatch(
      /CREATE INDEX "sessions_user_course_kind_started" ON "app"\."sessions" USING btree \("user_id","course_id","kind","started_at" DESC NULLS LAST\)/,
    );
  });

  it("adds columns and nothing else: no DROP, TRUNCATE or DELETE", () => {
    for (const forbidden of [/\bDROP\b/i, /\bTRUNCATE\b/i, /\bDELETE\s+FROM\b/i]) {
      expect(sql).not.toMatch(forbidden);
    }
  });
});

describe("migration 0006", () => {
  const sql = readFileSync(
    join(__dirname, "..", "..", "drizzle", "0006_attempts_unique.sql"),
    "utf8",
  );

  // One answer per question per sitting. A handed-in paper files up to sixty
  // rows in one statement, and a retried post used to file the whole paper
  // twice — every number read off the attempts table then counted it twice.
  it("makes (session_id, question_id) unique inside a sitting", () => {
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX (IF NOT EXISTS )?"question_attempts_session_question" ON "app"\."question_attempts" USING btree \("session_id","question_id"\)/,
    );
  });

  // Partial, because an answer made outside a sitting has no session id: the
  // same inline question answered three times is three real answers.
  it("holds only the rows that are in a sitting", () => {
    expect(sql).toMatch(/WHERE .*"session_id" is not null/i);
  });

  it("adds an index and nothing else: no DROP, TRUNCATE or DELETE", () => {
    for (const forbidden of [/\bDROP\b/i, /\bTRUNCATE\b/i, /\bDELETE\s+FROM\b/i]) {
      expect(sql).not.toMatch(forbidden);
    }
  });
});
