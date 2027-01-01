/**
 * A dated plan started again starts clean (December audit, report 03, claim
 * 4). Ticks are kept by plan, day and row with no date on them, so a second
 * go at the 14-day plan used to open with last time's ticks on day 1. Only
 * that reader's ticks, of that plan, in that course; the form says so before
 * the save.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { memoryRepo, type StudyRepo } from "@/lib/study/repo";
import { drizzleRepo } from "@/lib/study/repo-drizzle";
import { setEnrollment } from "@/lib/study/enrollment";
import { enrollments, planProgress } from "@/lib/db/schema";
import { t } from "@/lib/messages";
import type { PlanId } from "@/lib/content/plans";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const C = "mpre";

let plan: string | null = null;
vi.mock("@/lib/supabase/server", () => ({
  currentUser: async () => ({ id: ME, email: "reader@example.test" }),
  hasSupabaseSession: () => true,
  supabaseServer: async () => ({}),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/app/(study)/[course]/enrollment-read", () => ({
  readEnrollment: async () => ({
    known: true,
    enrollment: plan ? { examDate: null, plan, planStart: "2026-10-01" } : null,
  }),
  readDisplayName: async () => null,
  readTimezone: async () => "UTC",
}));
const { default: Settings } = await import("@/app/(study)/[course]/settings/page");
const { default: Start } = await import("@/app/(study)/[course]/start/page");

const choose = (repo: StudyRepo, id: PlanId, today: string, examDate: string | null = null) =>
  setEnrollment(repo, ME, C, { examDate, plan: id, today });

describe("starting a plan again", () => {
  let repo: StudyRepo;
  beforeEach(async () => {
    repo = memoryRepo();
    await choose(repo, "14-day", "2026-10-01");
    await repo.tickRow(ME, C, "14-day", 1, 0);
    await repo.tickRow(ME, C, "14-day", 3, 2);
  });

  it("clears that plan's old ticks, and counts from today", async () => {
    await choose(repo, "7-day", "2026-11-01");
    // Leaving the plan clears nothing: it is starting it again that does.
    expect(await repo.tickedRows(ME, C, "14-day")).toHaveLength(2);
    await repo.tickRow(ME, C, "7-day", 1, 0);
    await choose(repo, "14-day", "2027-01-05");
    expect(await repo.tickedRows(ME, C, "14-day")).toEqual([]);
    expect((await repo.getEnrollment(ME, C))?.planStart).toBe("2027-01-05");
    // The plan just left keeps its own until it is started again.
    expect(await repo.tickedRows(ME, C, "7-day")).toHaveLength(1);
  });

  it("clears nothing when only the exam date moves", async () => {
    await choose(repo, "14-day", "2026-10-04", "2026-11-20");
    expect(await repo.tickedRows(ME, C, "14-day")).toHaveLength(2);
    expect((await repo.getEnrollment(ME, C))?.planStart).toBe("2026-10-01");
  });

  it("leaves other readers, other courses, answers, exams, cards and sections alone", async () => {
    await repo.tickRow(OTHER, C, "14-day", 1, 0);
    await repo.tickRow(ME, "other", "14-day", 1, 0);
    await repo.insertAttempt({
      userId: ME, courseId: C, questionId: "bank-0001", chosen: "A", correct: true, mode: "round", sessionId: null,
    } as Parameters<StudyRepo["insertAttempt"]>[0]);
    const { id } = await repo.insertSession({ userId: ME, courseId: C, kind: "exam", ref: "1" });
    await repo.markRead(ME, C, 1, "1.1.1");
    await choose(repo, "self-paced", "2026-11-01");
    await choose(repo, "14-day", "2026-11-02");
    expect(await repo.tickedRows(ME, C, "14-day")).toEqual([]);
    expect(await repo.tickedRows(OTHER, C, "14-day")).toHaveLength(1);
    expect(await repo.tickedRows(ME, "other", "14-day")).toHaveLength(1);
    expect(await repo.attemptsFor(ME, C)).toHaveLength(1);
    expect((await repo.findSession(ME, C, id))?.ref).toBe("1");
    expect(await repo.sectionsRead(ME, C)).toHaveLength(1);
  });
});

describe("the real repository's startPlan", () => {
  it("deletes this reader's ticks of this course and plan, then writes the row, in one transaction", async () => {
    const did: unknown[] = [];
    const tx = {
      delete: (table: unknown) => ({
        where: async (cond: SQL) => {
          const { sql, params } = new PgDialect().sqlToQuery(cond);
          did.push(["delete", table === planProgress, sql, params]);
        },
      }),
      insert: (table: unknown) => ({
        values: (v: unknown) => ({
          onConflictDoUpdate: async () => void did.push(["insert", table === enrollments, v]),
        }),
      }),
    };
    // Nothing but `transaction`: a statement outside it would throw here.
    const db = { transaction: async (run: (t: typeof tx) => Promise<void>) => run(tx) };
    const row = { examDate: null, plan: "14-day", planStart: "2027-01-05" };
    await drizzleRepo(db as unknown as Parameters<typeof drizzleRepo>[0]).startPlan(ME, C, row);
    expect(did).toEqual([
      [
        "delete",
        true,
        '("app"."plan_progress"."user_id" = $1 and "app"."plan_progress"."course_id" = $2 and "app"."plan_progress"."plan" = $3)',
        [ME, C, "14-day"],
      ],
      ["insert", true, { userId: ME, courseId: C, ...row }],
    ]);
  });
});

describe("the warning line", () => {
  const params = Promise.resolve({ course: C });
  const NOTE = `<p class="plannote">${t("plan.changeNote")}</p>`;

  it("is on both copies of the form for a reader who has a plan, above the button", async () => {
    plan = "14-day";
    for (const page of [Settings, Start]) {
      const html = renderToStaticMarkup(await page({ params }));
      expect(html).toContain(NOTE);
      expect(html.indexOf(NOTE)).toBeLessThan(html.lastIndexOf('class="planact"'));
      expect(html).not.toContain("Nothing you have done is lost");
    }
  });

  it("is not on a new reader's first form, where there is nothing to clear", async () => {
    plan = null;
    expect(renderToStaticMarkup(await Start({ params }))).not.toContain("plannote");
  });
});
