/**
 * `deleteUser`, against the in-memory repository.
 *
 * The same posture as `repo.test.ts`: `memoryRepo()` is what can be tested
 * without Postgres, so it is where "every row this user owns, and nobody
 * else's" is pinned down. The Drizzle transaction is written to the same
 * contract and has to be checked live against the database — see the task
 * report for what that still needs.
 */

import { describe, it, expect } from "vitest";
import { memoryRepo, EMPTY_PROFILE } from "@/lib/study/repo";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "mpre";

describe("deleteUser", () => {
  it("removes everything user A owns and leaves user B untouched", async () => {
    const repo = memoryRepo();

    // Seed both users across every store the method has to clear.
    for (const u of [A, B]) {
      await repo.insertAttempt({
        userId: u,
        courseId: C,
        questionId: "ch01-e01",
        chosen: "A",
        correct: true,
        mode: "inline",
      });
      const session = await repo.insertSession({
        userId: u,
        courseId: C,
        kind: "round",
        ref: "1",
      });
      await repo.upsertCardReview(u, C, "card-1", 3, { due: 0, stability: 1, difficulty: 1, reps: 1, lapses: 0, last: null }, "2026-09-20");
      await repo.upsertEnrollment(u, C, {
        examDate: "2026-11-04",
        plan: "7-day",
        planStart: "2026-10-01",
      });
      await repo.setDisplayName(u, `name-${u}`);
      await repo.markRead(u, C, 1, "1.1");
      await repo.tickRow(u, C, "7-day", 1, 0);
      void session;
    }

    await repo.deleteUser(A);

    expect(await repo.attemptsFor(A, C)).toEqual([]);
    expect(await repo.listSessions(A, C, "round")).toEqual([]);
    expect(await repo.cardStates(A, C)).toEqual({});
    expect(await repo.getEnrollment(A, C)).toBeNull();
    expect(await repo.getProfile(A)).toEqual(EMPTY_PROFILE);
    expect(await repo.sectionsRead(A, C)).toEqual([]);
    expect(await repo.tickedRows(A, C, "7-day")).toEqual([]);

    expect(await repo.attemptsFor(B, C)).toHaveLength(1);
    expect(await repo.listSessions(B, C, "round")).toHaveLength(1);
    expect(await repo.cardStates(B, C)).not.toEqual({});
    expect(await repo.getEnrollment(B, C)).not.toBeNull();
    expect(await repo.getProfile(B)).toEqual({
      timezone: null,
      displayName: `name-${B}`,
    });
    expect(await repo.sectionsRead(B, C)).toEqual([{ chapter: 1, section: "1.1" }]);
    expect(await repo.tickedRows(B, C, "7-day")).toEqual([{ day: 1, row: 0 }]);
  });

  it("is silent, not an error, for a user with nothing on file", async () => {
    const repo = memoryRepo();
    await expect(repo.deleteUser(A)).resolves.toBeUndefined();
  });
});
