/**
 * F3-12 on the server: the plan form greys out plans that end after the
 * exam, and `setEnrollmentAction` refuses them too, so a hand-made post or a
 * form that has not loaded cannot save one. Over the in-memory repository,
 * with the reader mocked; nothing reaches Supabase or the database.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryRepo, type StudyRepo } from "@/lib/study/repo";
import { addDays, todayIn } from "@/lib/dates";

const ME = "11111111-1111-4111-8111-111111111111";
let repo: StudyRepo = memoryRepo();

vi.mock("@/lib/supabase/server", () => ({
  currentUser: async () => ({ id: ME, email: "reader@example.test" }),
  hasSupabaseSession: () => true,
  supabaseServer: async () => ({}),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/study/repo", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/study/repo")>();
  return { ...actual, drizzleRepo: () => repo };
});
vi.mock("next/navigation", () => ({ redirect: () => {} }));

const { setEnrollmentAction, saveEnrollmentAction } = await import(
  "@/app/(study)/[course]/actions"
);
const { PLAN_MESSAGES } = await import("@/components/plan/form-state");

const today = () => todayIn("UTC");

function form(plan: string, examDate: string | null): FormData {
  const fd = new FormData();
  fd.set("course", "mpre");
  fd.set("plan", plan);
  fd.set("tz", "UTC");
  fd.set("examDate", examDate ?? "");
  return fd;
}

beforeEach(() => {
  repo = memoryRepo();
});

describe("setEnrollmentAction and the exam date", () => {
  it("refuses a plan that ends after the exam, and saves nothing", async () => {
    expect(await setEnrollmentAction(form("14-day", addDays(today(), 10)))).toEqual({
      ok: false,
      reason: "fit",
    });
    expect(await repo.getEnrollment(ME, "mpre")).toBeNull();
  });

  it("refuses a plan whose last day is the exam day", async () => {
    expect(await setEnrollmentAction(form("7-day", addDays(today(), 6)))).toEqual({
      ok: false,
      reason: "fit",
    });
  });

  it("saves a plan whose last day is the day before the exam", async () => {
    expect(await setEnrollmentAction(form("7-day", addDays(today(), 7)))).toEqual({ ok: true });
    expect((await repo.getEnrollment(ME, "mpre"))?.plan).toBe("7-day");
  });

  it("saves any plan with no exam date, and self-paced with any date", async () => {
    expect(await setEnrollmentAction(form("1-month", null))).toEqual({ ok: true });
    expect(await setEnrollmentAction(form("self-paced", addDays(today(), 1)))).toEqual({
      ok: true,
    });
  });

  it("counts the plan already on file from its own start, not from today", async () => {
    // On day 10 of the 14-day plan: five days left, so an exam in six days fits.
    await repo.upsertEnrollment(ME, "mpre", {
      examDate: addDays(today(), 30),
      plan: "14-day",
      planStart: addDays(today(), -9),
    });
    expect(await setEnrollmentAction(form("14-day", addDays(today(), 6)))).toEqual({
      ok: true,
    });
    // The same date with the 14-day plan started afresh would not fit.
    await repo.upsertEnrollment(ME, "mpre", {
      examDate: addDays(today(), 30),
      plan: "7-day",
      planStart: today(),
    });
    expect(await setEnrollmentAction(form("14-day", addDays(today(), 6)))).toEqual({
      ok: false,
      reason: "fit",
    });
  });

  it("says why on the form", async () => {
    expect(await saveEnrollmentAction({}, form("1-month", addDays(today(), 20)))).toEqual({
      error: PLAN_MESSAGES.fit,
    });
  });
});
