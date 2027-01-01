/**
 * The `known` flag on a plan read.
 *
 * "No plan" and "we could not read your plan this second" arrive as the same
 * `null`, and Today acts on the first by sending the reader to Start. So the
 * two have to be told apart at the read, and this pins both halves: a repo
 * that answers null is known, a repo that throws is not.
 */

import { describe, it, expect } from "vitest";
import { memoryRepo, type StudyRepo } from "@/lib/study/repo";
import { setEnrollment } from "@/lib/study/enrollment";
import { planRead } from "@/app/(study)/[course]/enrollment-read";

const U = "11111111-1111-4111-8111-111111111111";
const C = "mpre";

/** A repository whose enrollment read fails the way a dropped connection
 * would — everything else on it is never reached. */
function brokenRepo(): StudyRepo {
  return {
    ...memoryRepo(),
    async getEnrollment() {
      throw new Error("connection terminated unexpectedly");
    },
  };
}

describe("planRead", () => {
  it("is known with no plan chosen yet", async () => {
    expect(await planRead(memoryRepo(), U, C)).toEqual({
      enrollment: null,
      known: true,
    });
  });

  it("is known, and carries the row, once a plan is chosen", async () => {
    const repo = memoryRepo();
    await setEnrollment(repo, U, C, {
      examDate: "2026-11-04",
      plan: "7-day",
      today: "2026-09-16",
    });
    expect(await planRead(repo, U, C)).toEqual({
      enrollment: { examDate: "2026-11-04", plan: "7-day", planStart: "2026-09-16" },
      known: true,
    });
  });

  it("is not known when the read throws, and says nothing about the plan", async () => {
    const out = await planRead(brokenRepo(), U, C);
    expect(out.known).toBe(false);
    expect(out.enrollment).toBeNull();
  });
});
