/**
 * The phase-4 rows, against the in-memory repository.
 *
 * `memoryRepo()` is the one that can be tested without Postgres, so it is
 * where the shape of each new method is pinned down: what "on conflict do
 * nothing" means, what order `listSessions` hands rows back in, and which
 * rows a second user can reach (none). The Drizzle repository is written to
 * the same contract and checked live against the database.
 */

import { describe, it, expect } from "vitest";
import { memoryRepo, shareReads, type StudyRepo } from "@/lib/study/repo";

const U = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const C = "mpre";

/**
 * "Add the answers you gave before signing up" (F3-08): file an answer only
 * when the question has none on the account, as one step, so two tabs
 * pressing Add at once file it once.
 */
describe("insertAttemptIfNew", () => {
  const row = (questionId: string, userId = U, chosen = "A") => ({
    userId,
    courseId: C,
    questionId,
    chosen,
    correct: true,
    mode: "round" as const,
    sessionId: null,
  });

  it("files a new question, and leaves out one already on file", async () => {
    const repo = memoryRepo();
    expect(await repo.insertAttemptIfNew(row("q1"))).toBe(true);
    expect(await repo.insertAttemptIfNew(row("q1", U, "B"))).toBe(false);
    const rows = await repo.attemptsFor(U, C, ["q1"]);
    expect(rows).toHaveLength(1);
    expect(rows[0].chosen).toBe("A");
  });

  it("files once when two calls start together", async () => {
    const repo = memoryRepo();
    const both = await Promise.all([
      repo.insertAttemptIfNew(row("q1")),
      repo.insertAttemptIfNew(row("q1")),
    ]);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await repo.attemptsFor(U, C, ["q1"])).toHaveLength(1);
  });

  it("looks only at this user's answers", async () => {
    const repo = memoryRepo();
    await repo.insertAttempt(row("q1", OTHER));
    expect(await repo.insertAttemptIfNew(row("q1"))).toBe(true);
  });
});

/**
 * One answer per question per sitting — migration 0006's partial unique index,
 * mirrored over the array.
 *
 * The rule exists because a handed-in paper files up to sixty rows in ONE
 * statement, and a post that is retried used to file the whole paper twice:
 * every number read off the attempts table then counted the sitting twice.
 * The array has to drop the second copy the same way Postgres does, or the
 * exam tests below would be passing against a repository that cannot fail.
 */
describe("one attempt per question per sitting", () => {
  const S = "33333333-3333-4333-8333-333333333333";
  const row = (questionId: string, sessionId: string | null, chosen = "A") => ({
    userId: U,
    courseId: C,
    questionId,
    chosen,
    correct: true,
    mode: "exam" as const,
    sessionId,
  });

  it("ignores a second insert of the same question in the same sitting", async () => {
    const repo = memoryRepo();
    await repo.insertAttempt(row("ch01-e01", S));
    await repo.insertAttempt(row("ch01-e01", S, "B"));
    const rows = await repo.attemptsFor(U, C);
    expect(rows).toHaveLength(1);
    // The FIRST answer stands, which is what `on conflict do nothing` means.
    expect(rows[0].chosen).toBe("A");
  });

  it("ignores a whole batch filed a second time", async () => {
    const repo = memoryRepo();
    const paper = [row("ch01-e01", S), row("ch02-e01", S), row("ch03-e01", S)];
    await repo.insertAttempts(paper);
    await repo.insertAttempts(paper);
    expect(await repo.attemptsFor(U, C)).toHaveLength(3);
  });

  it("keeps the rows of two different sittings apart", async () => {
    const repo = memoryRepo();
    const other = "44444444-4444-4444-8444-444444444444";
    await repo.insertAttempts([row("ch01-e01", S)]);
    await repo.insertAttempts([row("ch01-e01", other)]);
    expect(await repo.attemptsFor(U, C)).toHaveLength(2);
  });

  it("does not touch an attempt made outside a sitting", async () => {
    const repo = memoryRepo();
    // The index is partial: no session id, no rule. A reader answering the
    // same inline question three times has answered it three times.
    await repo.insertAttempt({ ...row("ch01-e01", null), mode: "inline" });
    await repo.insertAttempt({ ...row("ch01-e01", null), mode: "inline" });
    await repo.insertAttempt({ ...row("ch01-e01", null), mode: "inline" });
    expect(await repo.attemptsFor(U, C)).toHaveLength(3);
  });
});

describe("markRead", () => {
  it("records the section", async () => {
    const repo = memoryRepo();
    await repo.markRead(U, C, 7, "7.1");
    expect(await repo.sectionsRead(U, C)).toEqual([{ chapter: 7, section: "7.1" }]);
  });

  it("marking the same section twice is one row", async () => {
    const repo = memoryRepo();
    await repo.markRead(U, C, 7, "7.1");
    await repo.markRead(U, C, 7, "7.1");
    expect(await repo.sectionsRead(U, C)).toHaveLength(1);
  });

  it("keeps each user's and each course's rows apart", async () => {
    const repo = memoryRepo();
    await repo.markRead(U, C, 7, "7.1");
    await repo.markRead(OTHER, C, 7, "7.1");
    await repo.markRead(U, "other-course", 7, "7.1");
    expect(await repo.sectionsRead(U, C)).toHaveLength(1);
    expect(await repo.sectionsRead(OTHER, C)).toHaveLength(1);
    expect(await repo.sectionsRead(U, "other-course")).toHaveLength(1);
  });
});

describe("the profile row", () => {
  it("has neither a zone nor a name until one is saved", async () => {
    expect(await memoryRepo().getProfile(U)).toEqual({
      timezone: null,
      displayName: null,
    });
  });

  it("saves and replaces the zone", async () => {
    const repo = memoryRepo();
    await repo.setTimezone(U, "America/New_York");
    expect(await repo.getProfile(U)).toMatchObject({ timezone: "America/New_York" });
    await repo.setTimezone(U, "Asia/Kolkata");
    expect(await repo.getProfile(U)).toMatchObject({ timezone: "Asia/Kolkata" });
    expect(await repo.getProfile(OTHER)).toMatchObject({ timezone: null });
  });

  it("saves and replaces the name", async () => {
    const repo = memoryRepo();
    await repo.setDisplayName(U, "Maya");
    expect(await repo.getProfile(U)).toMatchObject({ displayName: "Maya" });
    await repo.setDisplayName(U, "Maya Ortiz");
    expect(await repo.getProfile(U)).toMatchObject({ displayName: "Maya Ortiz" });
    expect(await repo.getProfile(OTHER)).toMatchObject({ displayName: null });
  });

  it("keeps the two fields apart: saving one leaves the other alone", async () => {
    // One row, two columns. The upsert names the column it is writing, so a
    // reader who saves a name does not lose the zone their days are counted
    // in — and the other way round.
    const repo = memoryRepo();
    await repo.setTimezone(U, "Asia/Kolkata");
    await repo.setDisplayName(U, "Maya");
    expect(await repo.getProfile(U)).toEqual({
      timezone: "Asia/Kolkata",
      displayName: "Maya",
    });
    await repo.setTimezone(U, "America/New_York");
    expect(await repo.getProfile(U)).toEqual({
      timezone: "America/New_York",
      displayName: "Maya",
    });
  });
});

describe("plan ticks", () => {
  it("has no ticks to start with", async () => {
    expect(await memoryRepo().tickedRows(U, C, "7-day")).toEqual([]);
  });

  it("ticks a row, and ticking it twice is one row", async () => {
    const repo = memoryRepo();
    await repo.tickRow(U, C, "7-day", 2, 1);
    await repo.tickRow(U, C, "7-day", 2, 1);
    expect(await repo.tickedRows(U, C, "7-day")).toEqual([{ day: 2, row: 1 }]);
  });

  it("keeps the plans, the courses and the users apart", async () => {
    const repo = memoryRepo();
    await repo.tickRow(U, C, "7-day", 2, 1);
    await repo.tickRow(U, C, "14-day", 2, 1);
    await repo.tickRow(OTHER, C, "7-day", 2, 1);
    expect(await repo.tickedRows(U, C, "7-day")).toEqual([{ day: 2, row: 1 }]);
    expect(await repo.tickedRows(U, C, "14-day")).toEqual([{ day: 2, row: 1 }]);
    expect(await repo.tickedRows(U, "other-course", "7-day")).toEqual([]);
  });

  // F3-13: "Undo" after Done takes back that one tick and nothing else.
  it("unticks one row of one plan for one reader, and nothing beside it", async () => {
    const repo = memoryRepo();
    await repo.tickRow(U, C, "7-day", 2, 1);
    await repo.tickRow(U, C, "7-day", 2, 0);
    await repo.tickRow(U, C, "14-day", 2, 1);
    await repo.tickRow(OTHER, C, "7-day", 2, 1);
    await repo.untickRow(U, C, "7-day", 2, 1);
    expect(await repo.tickedRows(U, C, "7-day")).toEqual([{ day: 2, row: 0 }]);
    expect(await repo.tickedRows(U, C, "14-day")).toEqual([{ day: 2, row: 1 }]);
    expect(await repo.tickedRows(OTHER, C, "7-day")).toEqual([{ day: 2, row: 1 }]);
  });

  it("unticking a row that is not ticked changes nothing", async () => {
    const repo = memoryRepo();
    await repo.untickRow(U, C, "7-day", 3, 0);
    expect(await repo.tickedRows(U, C, "7-day")).toEqual([]);
  });
});

describe("listSessions", () => {
  it("is empty with nothing opened", async () => {
    expect(await memoryRepo().listSessions(U, C, "exam")).toEqual([]);
  });

  it("hands back the row it wrote — id and the stamped start", async () => {
    const repo = memoryRepo();
    const before = Date.now();
    const made = await repo.insertSession({
      userId: U,
      courseId: C,
      kind: "exam",
      ref: "1",
    });
    expect(typeof made.id).toBe("string");
    expect(made.startedAt).toBeInstanceOf(Date);
    expect(made.startedAt.valueOf()).toBeGreaterThanOrEqual(before);
    // The same moment the row itself carries — this is what saves the caller
    // reading the row back to learn when its clock started.
    const row = await repo.findSession(U, C, made.id);
    expect(row!.startedAt.valueOf()).toBe(made.startedAt.valueOf());
  });

  it("hands back the runs of that kind, newest first", async () => {
    const repo = memoryRepo();
    const first = (await repo.insertSession({ userId: U, courseId: C, kind: "exam", ref: "1" })).id;
    const second = (await repo.insertSession({ userId: U, courseId: C, kind: "exam", ref: "2" })).id;
    await repo.insertSession({ userId: U, courseId: C, kind: "round", ref: "3" });
    await repo.insertSession({ userId: OTHER, courseId: C, kind: "exam", ref: "4" });
    const rows = await repo.listSessions(U, C, "exam");
    expect(rows.map((s) => s.id)).toEqual([second, first]);
  });

  it("lists finished runs too, with their score and draft", async () => {
    const repo = memoryRepo();
    const id = (await repo.insertSession({ userId: U, courseId: C, kind: "exam", ref: "1" })).id;
    await repo.saveDraft(U, id, { "q-1": "B" });
    await repo.finishSession(U, id, { answered: 50, correct: 40, total: 50 });
    const [row] = await repo.listSessions(U, C, "exam");
    expect(row.submittedAt).not.toBeNull();
    expect(row.score).toEqual({ answered: 50, correct: 40, total: 50 });
    expect(row.draft).toEqual({ "q-1": "B" });
  });
});

describe("saveDraft", () => {
  it("is null on a new run", async () => {
    const repo = memoryRepo();
    const id = (await repo.insertSession({ userId: U, courseId: C, kind: "exam", ref: "1" })).id;
    expect((await repo.findSession(U, C, id))?.draft).toBeNull();
  });

  it("saves the choices so far, and replaces them next time", async () => {
    const repo = memoryRepo();
    const id = (await repo.insertSession({ userId: U, courseId: C, kind: "exam", ref: "1" })).id;
    await repo.saveDraft(U, id, { "q-1": "A" });
    await repo.saveDraft(U, id, { "q-1": "A", "q-2": "C" });
    expect((await repo.findSession(U, C, id))?.draft).toEqual({ "q-1": "A", "q-2": "C" });
  });

  it("will not write to another user's run", async () => {
    const repo = memoryRepo();
    const id = (await repo.insertSession({ userId: U, courseId: C, kind: "exam", ref: "1" })).id;
    await repo.saveDraft(OTHER, id, { "q-1": "A" });
    expect((await repo.findSession(U, C, id))?.draft).toBeNull();
  });

  it("will not write to a run that is already submitted", async () => {
    const repo = memoryRepo();
    const id = (await repo.insertSession({ userId: U, courseId: C, kind: "exam", ref: "1" })).id;
    await repo.saveDraft(U, id, { "q-1": "A" });
    await repo.finishSession(U, id, { answered: 1, correct: 1, total: 50 });
    await repo.saveDraft(U, id, { "q-1": "D" });
    expect((await repo.findSession(U, C, id))?.draft).toEqual({ "q-1": "A" });
  });
});

describe("enrollment rows", () => {
  it("is null before anything is saved", async () => {
    expect(await memoryRepo().getEnrollment(U, C)).toBeNull();
  });

  it("replaces the one row rather than adding a second", async () => {
    const repo = memoryRepo();
    await repo.upsertEnrollment(U, C, { examDate: "2026-11-04", plan: "7-day", planStart: "2026-10-01" });
    await repo.upsertEnrollment(U, C, { examDate: null, plan: "14-day", planStart: "2026-10-05" });
    expect(await repo.getEnrollment(U, C)).toEqual({
      examDate: null,
      plan: "14-day",
      planStart: "2026-10-05",
    });
  });

  it("is scoped to the user and the course", async () => {
    const repo = memoryRepo();
    await repo.upsertEnrollment(U, C, { examDate: null, plan: "7-day", planStart: "2026-10-01" });
    expect(await repo.getEnrollment(OTHER, C)).toBeNull();
    expect(await repo.getEnrollment(U, "other-course")).toBeNull();
  });
});

/**
 * `shareReads` is a performance wrapper, and a performance wrapper that has
 * quietly stopped wrapping looks exactly like one that works. So the thing
 * asserted is the count: how many times the real repository was actually
 * asked.
 */
describe("shareReads", () => {
  /** A repository that counts what it was asked, over a real memory one. */
  function counting(): { repo: StudyRepo; calls: Record<string, number> } {
    const inner = memoryRepo();
    const calls: Record<string, number> = {};
    const bump = (k: string) => {
      calls[k] = (calls[k] ?? 0) + 1;
    };
    return {
      calls,
      repo: {
        ...inner,
        attemptsFor(userId, courseId, ids) {
          bump(ids ? "attempts:ids" : "attempts");
          return inner.attemptsFor(userId, courseId, ids);
        },
        cardStates(userId, courseId) {
          bump("cards");
          return inner.cardStates(userId, courseId);
        },
        sectionsRead(userId, courseId) {
          bump("read");
          return inner.sectionsRead(userId, courseId);
        },
        listSessions(userId, courseId, kind) {
          bump(`sessions:${kind}`);
          return inner.listSessions(userId, courseId, kind);
        },
        tickedRows(userId, courseId, plan) {
          bump("ticks");
          return inner.tickedRows(userId, courseId, plan);
        },
      },
    };
  }

  it("asks each whole-table read once, however many times it is called", async () => {
    const { repo, calls } = counting();
    const shared = shareReads(repo);
    await Promise.all([
      shared.attemptsFor(U, C),
      shared.attemptsFor(U, C),
      shared.cardStates(U, C),
      shared.cardStates(U, C),
      shared.sectionsRead(U, C),
      shared.sectionsRead(U, C),
      shared.listSessions(U, C, "round"),
      shared.listSessions(U, C, "round"),
      shared.tickedRows(U, C, "7-day"),
      shared.tickedRows(U, C, "7-day"),
    ]);
    expect(calls).toEqual({
      attempts: 1,
      cards: 1,
      read: 1,
      "sessions:round": 1,
      ticks: 1,
    });
  });

  // The key is the whole argument list, not just the user: two different
  // questions must not be answered with one another's rows.
  it("keeps different users, courses, kinds and plans apart", async () => {
    const { repo, calls } = counting();
    const shared = shareReads(repo);
    await shared.attemptsFor(U, C);
    await shared.attemptsFor(OTHER, C);
    await shared.listSessions(U, C, "round");
    await shared.listSessions(U, C, "exam");
    await shared.tickedRows(U, C, "7-day");
    await shared.tickedRows(U, C, "14-day");
    expect(calls).toEqual({
      attempts: 2,
      "sessions:round": 1,
      "sessions:exam": 1,
      ticks: 2,
    });
  });

  // A read narrowed to a list of ids is a different query every time, and is
  // deliberately passed straight through.
  it("does not hold a read narrowed to question ids", async () => {
    const { repo, calls } = counting();
    const shared = shareReads(repo);
    await shared.attemptsFor(U, C, ["a", "b"]);
    await shared.attemptsFor(U, C, ["a", "b"]);
    expect(calls["attempts:ids"]).toBe(2);
  });
});
