import { describe, it, expect } from "vitest";
import { memoryRepo } from "@/lib/study/repo";
import { getEnrollment, setEnrollment, planDay } from "@/lib/study/enrollment";
import type { Plan, PlanDay } from "@/lib/content/plans";

const U = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const C = "mpre";

/** A plan of `n` empty days — `planDay` counts rows, it does not read them. */
function plan(id: Plan["id"], n: number): Plan {
  const days: PlanDay[] = Array.from({ length: n }, (_, i) => ({
    day: i + 1,
    blocks: [],
    minutes: 60,
  }));
  return { id, name: id, days, hoursTotal: n, perDay: "1 h 0 m" };
}

const SEVEN = plan("7-day", 7);
const SELF = plan("self-paced", 0);

describe("setEnrollment", () => {
  it("saves the plan, the exam date and today as the start", async () => {
    const repo = memoryRepo();
    await setEnrollment(repo, U, C, {
      examDate: "2026-11-04",
      plan: "7-day",
      today: "2026-10-01",
    });
    expect(await getEnrollment(repo, U, C)).toEqual({
      examDate: "2026-11-04",
      plan: "7-day",
      planStart: "2026-10-01",
    });
  });

  it("keeps planStart when only the exam date changes", async () => {
    const repo = memoryRepo();
    await setEnrollment(repo, U, C, {
      examDate: "2026-11-04",
      plan: "7-day",
      today: "2026-10-01",
    });
    await setEnrollment(repo, U, C, {
      examDate: "2026-11-11",
      plan: "7-day",
      today: "2026-10-05",
    });
    expect(await getEnrollment(repo, U, C)).toEqual({
      examDate: "2026-11-11",
      plan: "7-day",
      planStart: "2026-10-01",
    });
  });

  it("restarts the count when the plan changes", async () => {
    const repo = memoryRepo();
    await setEnrollment(repo, U, C, {
      examDate: "2026-11-04",
      plan: "7-day",
      today: "2026-10-01",
    });
    await setEnrollment(repo, U, C, {
      examDate: "2026-11-04",
      plan: "14-day",
      today: "2026-10-05",
    });
    expect(await getEnrollment(repo, U, C)).toEqual({
      examDate: "2026-11-04",
      plan: "14-day",
      planStart: "2026-10-05",
    });
  });

  it("clears the exam date when it is given as null", async () => {
    const repo = memoryRepo();
    await setEnrollment(repo, U, C, {
      examDate: "2026-11-04",
      plan: "7-day",
      today: "2026-10-01",
    });
    await setEnrollment(repo, U, C, {
      examDate: null,
      plan: "7-day",
      today: "2026-10-05",
    });
    const row = await getEnrollment(repo, U, C);
    expect(row?.examDate).toBeNull();
    expect(row?.planStart).toBe("2026-10-01");
  });

  it("is one row per user per course", async () => {
    const repo = memoryRepo();
    await setEnrollment(repo, U, C, { examDate: null, plan: "7-day", today: "2026-10-01" });
    await setEnrollment(repo, OTHER, C, { examDate: null, plan: "14-day", today: "2026-10-09" });
    expect((await getEnrollment(repo, U, C))?.plan).toBe("7-day");
    expect((await getEnrollment(repo, OTHER, C))?.plan).toBe("14-day");
    expect(await getEnrollment(repo, U, "other-course")).toBeNull();
  });
});

describe("getEnrollment", () => {
  it("is null before anything is chosen", async () => {
    expect(await getEnrollment(memoryRepo(), U, C)).toBeNull();
  });
});

describe("planDay", () => {
  const on = { examDate: null, plan: "7-day", planStart: "2026-10-01" };

  it("has no day count at all for self-paced", () => {
    expect(planDay({ ...on, plan: "self-paced" }, SELF, "2026-10-04")).toEqual({
      day: 0,
      of: 0,
      state: "self-paced",
    });
  });

  it("says before while the start is still ahead", () => {
    expect(planDay(on, SEVEN, "2026-09-28")).toEqual({
      day: 0,
      of: 7,
      state: "before",
    });
  });

  it("counts the start day as day 1", () => {
    expect(planDay(on, SEVEN, "2026-10-01")).toEqual({
      day: 1,
      of: 7,
      state: "on",
    });
  });

  it("counts the days that have passed", () => {
    expect(planDay(on, SEVEN, "2026-10-04")).toEqual({
      day: 4,
      of: 7,
      state: "on",
    });
  });

  it("still calls the last day on", () => {
    expect(planDay(on, SEVEN, "2026-10-07")).toEqual({
      day: 7,
      of: 7,
      state: "on",
    });
  });

  it("says after past the last day, with the day clamped to the last", () => {
    expect(planDay(on, SEVEN, "2026-10-08")).toEqual({
      day: 7,
      of: 7,
      state: "after",
    });
    expect(planDay(on, SEVEN, "2027-01-01")).toEqual({
      day: 7,
      of: 7,
      state: "after",
    });
  });

  it("says before with no enrollment and with no start date", () => {
    expect(planDay(null, SEVEN, "2026-10-04")).toEqual({
      day: 0,
      of: 7,
      state: "before",
    });
    expect(planDay({ ...on, planStart: null }, SEVEN, "2026-10-04")).toEqual({
      day: 0,
      of: 7,
      state: "before",
    });
  });
});
