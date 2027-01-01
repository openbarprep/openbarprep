/**
 * What `tickRowAction` refuses.
 *
 * A server action is a public endpoint: anything can post anything to it, and
 * `plan_progress` has no foreign key to a plan, a day or a row. So the numbers
 * are checked against the schedules on disk before a row is written — a tick
 * against a day the plan does not have, or a row the day does not have, is a
 * row nothing on any screen would ever print again, and a plan rewrite would
 * quietly inherit it.
 *
 * Every case here fails before the database is reached. The last one reaches
 * `currentUser()`, which answers null with no Supabase keys configured (the
 * same behaviour `tests/auth/current-user.test.ts` pins), so the signed-out
 * branch is exercised without a session and without a server.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { tickRowAction, untickRowAction } from "@/app/(study)/[course]/actions";

const KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const saved: Record<string, string | undefined> = {};

beforeAll(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});

afterAll(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

/** Day 1 of the 7-day plan, which has three blocks (rows 0, 1 and 2). */
const good = { course: "mpre", plan: "7-day", day: 1, row: 0 };

describe("tickRowAction", () => {
  it("refuses a course that does not exist", async () => {
    expect(await tickRowAction({ ...good, course: "nysbar" })).toEqual({
      ok: false,
      reason: "course",
    });
  });

  it("refuses a plan this course's manifest does not list", async () => {
    expect(await tickRowAction({ ...good, plan: "3-day" })).toEqual({
      ok: false,
      reason: "plan",
    });
  });

  it("refuses a day the plan does not have", async () => {
    expect(await tickRowAction({ ...good, day: 8 })).toEqual({
      ok: false,
      reason: "day",
    });
    expect(await tickRowAction({ ...good, day: 0 })).toEqual({
      ok: false,
      reason: "day",
    });
  });

  it("refuses a row past the end of the day, and one before its start", async () => {
    // Day 1 is three blocks: 0, 1, 2 exist and 3 does not.
    expect(await tickRowAction({ ...good, row: 3 })).toEqual({
      ok: false,
      reason: "row",
    });
    expect(await tickRowAction({ ...good, row: -1 })).toEqual({
      ok: false,
      reason: "row",
    });
  });

  it("refuses a day or a row that is not a whole number at all", async () => {
    expect(await tickRowAction({ ...good, row: 1.5 })).toEqual({
      ok: false,
      reason: "row",
    });
    expect(
      await tickRowAction({ ...good, day: "1" as unknown as number }),
    ).toEqual({ ok: false, reason: "row" });
  });

  // Self-paced has no days, so it has no rows to file a tick against — its
  // rows go away by themselves when the work behind them is done.
  it("refuses a tick against self-paced, which has no days", async () => {
    expect(await tickRowAction({ ...good, plan: "self-paced" })).toEqual({
      ok: false,
      reason: "day",
    });
  });

  it("asks for an account once the numbers check out and nobody is signed in", async () => {
    expect(await tickRowAction(good)).toEqual({ ok: false, needsAccount: true });
  });
});

/**
 * `untickRowAction` is "Undo" after Done (F3-13). It takes the same checks,
 * so it can only ever remove a tick a real row could carry, and only for the
 * reader who is signed in.
 */
describe("untickRowAction", () => {
  it("refuses what the tick refuses, before the database", async () => {
    expect(await untickRowAction({ ...good, course: "nysbar" })).toEqual({
      ok: false,
      reason: "course",
    });
    expect(await untickRowAction({ ...good, plan: "3-day" })).toEqual({
      ok: false,
      reason: "plan",
    });
    expect(await untickRowAction({ ...good, day: 8 })).toEqual({
      ok: false,
      reason: "day",
    });
    expect(await untickRowAction({ ...good, row: 3 })).toEqual({
      ok: false,
      reason: "row",
    });
    expect(await untickRowAction({ ...good, plan: "self-paced" })).toEqual({
      ok: false,
      reason: "day",
    });
  });

  it("asks for an account once the numbers check out and nobody is signed in", async () => {
    expect(await untickRowAction(good)).toEqual({ ok: false, needsAccount: true });
  });
});
