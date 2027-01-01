/**
 * `progressSummary` over `memoryRepo()` and the real course files.
 *
 * The counts are the course's own — 24 chapters, 10 rounds, 4 papers, 342
 * cards — so a fixture would only test the fixture. What is set up here is
 * the reader: rows read, runs finished, papers handed in, cards rated,
 * answers saved.
 */

import { describe, it, expect } from "vitest";
import { memoryRepo, type StudyRepo } from "@/lib/study/repo";
import { getPlan } from "@/lib/content/plans";
import { getChapterList, getScreenIds } from "@/lib/content/loaders";
import { getCards, getRound } from "@/lib/content/practice";
import { emptyCard } from "@/lib/engine/scheduling";
import type { ExamScore } from "@/lib/study/exams";
import {
  MASTERY_SHOWN_FROM,
  progressSummary,
  weakestSubject,
  type ProgressDeps,
} from "@/lib/study/progress";
import type { SubjectMastery } from "@/lib/study/mastery";

const U = "11111111-1111-4111-8111-111111111111";
const C = "mpre";
const TODAY = "2026-09-16";
const IST = "Asia/Kolkata";

const SEVEN = getPlan(C, "7-day")!;
const SELF = getPlan(C, "self-paced")!;

const deps = (repo: StudyRepo, over: Partial<ProgressDeps> = {}): ProgressDeps => ({
  repo,
  tz: "UTC",
  plan: SELF,
  examDate: null,
  ...over,
});

/* ── setting a reader up ───────────────────────────────────────────────── */

/** Read every section of every chapter, the way the beacon does. */
async function readEverything(repo: StudyRepo) {
  for (const c of getChapterList(C))
    for (const id of getScreenIds(C, c.no)) await repo.markRead(U, C, c.no, id);
}

/** Run one round to the end and hand it in. */
async function finishRound(repo: StudyRepo, n: number) {
  const id = (await repo.insertSession({
    userId: U,
    courseId: C,
    kind: "round",
    ref: String(n),
  })).id;
  for (const q of getRound(C, n))
    await repo.insertAttempt({
      userId: U,
      courseId: C,
      questionId: q.id,
      chosen: q.answer,
      correct: true,
      mode: "round",
      sessionId: id,
    });
  await repo.finishSession(U, id, { answered: 1, correct: 1, total: 1 });
}

/** A paper handed in, scored `correct` out of sixty. */
async function sitExam(repo: StudyRepo, n: number, correct: number) {
  const id = (await repo.insertSession({
    userId: U,
    courseId: C,
    kind: "exam",
    ref: String(n),
  })).id;
  const score: ExamScore = {
    exam: n,
    total: 60,
    answered: 60,
    correct,
    bySubject: [],
    elapsedSeconds: 3600,
    overtime: false,
    byQuestion: {},
  };
  await repo.finishSession(U, id, score);
}

/** One answer, stamped. */
async function answer(
  repo: StudyRepo,
  questionId: string,
  correct: boolean,
  at?: Date,
) {
  await repo.insertAttempt({
    userId: U,
    courseId: C,
    questionId,
    chosen: correct ? "A" : "B",
    correct,
    mode: "inline",
    at,
  });
}

/** One card rated, stamped. */
async function rate(repo: StudyRepo, cardId: string, due: string, at?: Date) {
  await repo.upsertCardReview(U, C, cardId, 3, emptyCard(0), due, at);
}

/* ── the counts ────────────────────────────────────────────────────────── */

describe("progressSummary counts", () => {
  it("is all zeros for a reader who has done nothing", async () => {
    const s = await progressSummary(deps(memoryRepo()), U, C, TODAY);
    expect(s.chapters).toEqual({ read: 0, of: 24 });
    expect(s.rounds).toEqual({ done: 0, of: 8 });
    expect(s.exams).toEqual({ sat: 0, of: 4, best: null });
    expect(s.cards).toEqual({ reviewed: 0, due: 0, of: 342 });
    expect(s.misses).toBe(0);
    expect(s.streak).toBe(0);
    expect(s.recentAccuracy).toBe(0);
    expect(s.ready).toBe(false);
  });

  it("gives every subject a row, in manifest order, at the prior", async () => {
    const s = await progressSummary(deps(memoryRepo()), U, C, TODAY);
    expect(s.mastery).toHaveLength(12);
    expect(s.mastery[0].name).toBe("Regulation of the legal profession");
    expect(s.mastery.every((m) => m.mastery === 0.3)).toBe(true);
    expect(s.mastery.every((m) => m.attempts === 0)).toBe(true);
  });

  it("counts chapters read, rounds finished and papers sat", async () => {
    const repo = memoryRepo();
    for (const id of getScreenIds(C, 1)) await repo.markRead(U, C, 1, id);
    for (const id of getScreenIds(C, 2)) await repo.markRead(U, C, 2, id);
    await finishRound(repo, 1);
    await finishRound(repo, 4);
    await sitExam(repo, 1, 41);
    await sitExam(repo, 2, 33);

    const s = await progressSummary(deps(repo), U, C, TODAY);
    expect(s.chapters.read).toBe(2);
    expect(s.rounds.done).toBe(2);
    expect(s.exams.sat).toBe(2);
    expect(s.exams.best).toBe(41);
  });

  // A round run twice is one round done, not two: `finishedRefs` has an entry
  // per run, and the number beside "Rounds" is how many of the ten are behind
  // the reader.
  it("counts a round finished twice once", async () => {
    const repo = memoryRepo();
    await finishRound(repo, 3);
    await finishRound(repo, 3);
    expect((await progressSummary(deps(repo), U, C, TODAY)).rounds.done).toBe(1);
  });

  it("counts cards reviewed and cards owed today", async () => {
    const repo = memoryRepo();
    const deck = getCards(C, 1);
    await rate(repo, deck[0].id, "2026-09-10"); // due, and overdue
    await rate(repo, deck[1].id, TODAY); // due today
    await rate(repo, deck[2].id, "2026-12-01"); // not yet
    const s = await progressSummary(deps(repo), U, C, TODAY);
    expect(s.cards.reviewed).toBe(3);
    expect(s.cards.due).toBe(2);
    expect(s.cards.of).toBe(342);
  });

  it("counts a miss, and drops it once the question comes back right", async () => {
    const repo = memoryRepo();
    await answer(repo, "ch01-e01", false);
    await answer(repo, "ch01-e02", false);
    expect((await progressSummary(deps(repo), U, C, TODAY)).misses).toBe(2);
    await answer(repo, "ch01-e01", true);
    expect((await progressSummary(deps(repo), U, C, TODAY)).misses).toBe(1);
  });

  /**
   * The same rule the misses page applies, now applied where the number is
   * printed: Progress's Misses count links to that page, so it counts the rows
   * that page will show. A question missed on a practice exam is a real miss
   * and belongs to the card queue, but there is no row for it here.
   */
  it("counts only the misses the queue will show, not the exam ones", async () => {
    const repo = memoryRepo();
    for (const [questionId, mode] of [
      ["bank-0001", "round"],
      ["sim1-01", "exam"],
    ] as const)
      await repo.insertAttempt({
        userId: U,
        courseId: C,
        questionId,
        chosen: "A",
        correct: false,
        mode,
      });

    expect((await progressSummary(deps(repo), U, C, TODAY)).misses).toBe(1);
  });
});

/* ── the two derived numbers ───────────────────────────────────────────── */

describe("progressSummary recent accuracy and readiness", () => {
  it("is the share of the last fifty answers, not of all of them", async () => {
    const repo = memoryRepo();
    // Sixty wrong long ago, then fifty right: the window sees only the fifty.
    for (let i = 0; i < 60; i++) await answer(repo, `old-${i}`, false);
    for (let i = 0; i < 50; i++) await answer(repo, `new-${i}`, true);
    const s = await progressSummary(deps(repo), U, C, TODAY);
    expect(s.recentAccuracy).toBe(1);
  });

  it("is a share of what there is when fewer than fifty are on file", async () => {
    const repo = memoryRepo();
    await answer(repo, "ch01-e01", true);
    await answer(repo, "ch01-e02", false);
    await answer(repo, "ch01-e03", true);
    await answer(repo, "ch01-e04", true);
    const s = await progressSummary(deps(repo), U, C, TODAY);
    expect(s.recentAccuracy).toBe(0.75);
  });

  it("prints a whole percent between 0 and 100", async () => {
    const s = await progressSummary(deps(memoryRepo()), U, C, TODAY);
    expect(Number.isInteger(s.readiness)).toBe(true);
    expect(s.readiness).toBeGreaterThanOrEqual(0);
    expect(s.readiness).toBeLessThanOrEqual(100);
  });

  it("rises once the book is read and the answers are right", async () => {
    const bare = await progressSummary(deps(memoryRepo()), U, C, TODAY);
    const repo = memoryRepo();
    await readEverything(repo);
    for (const q of getRound(C, 1))
      await repo.insertAttempt({
        userId: U,
        courseId: C,
        questionId: q.id,
        chosen: q.answer,
        correct: true,
        mode: "round",
      });
    const worked = await progressSummary(deps(repo), U, C, TODAY);
    expect(worked.readiness).toBeGreaterThan(bare.readiness);
  });
});

/* ── is there anything to measure ──────────────────────────────────────── */

describe("progressSummary evidence", () => {
  /**
   * The point of the flag. The logistic has an intercept and the mastery
   * prior is 0.3, so a reader who has done nothing at all still comes out of
   * the engine at a real-looking number — and that number is about the curve,
   * not about them. The flag is what lets the screens print words instead.
   */
  it("is false on a brand new account, whatever the number says", async () => {
    const s = await progressSummary(deps(memoryRepo()), U, C, TODAY);
    expect(s.evidence).toBe(false);
    expect(s.readiness).toBeGreaterThan(0);
  });

  it("is true after one answer", async () => {
    const repo = memoryRepo();
    await answer(repo, "ch01-e01", false);
    expect((await progressSummary(deps(repo), U, C, TODAY)).evidence).toBe(true);
  });

  it("is true after one card rated", async () => {
    const repo = memoryRepo();
    await rate(repo, getCards(C, 1)[0].id, "2026-12-01");
    expect((await progressSummary(deps(repo), U, C, TODAY)).evidence).toBe(true);
  });

  it("is true once a chapter has been read", async () => {
    const repo = memoryRepo();
    for (const id of getScreenIds(C, 1)) await repo.markRead(U, C, 1, id);
    const s = await progressSummary(deps(repo), U, C, TODAY);
    expect(s.chapters.read).toBe(1);
    expect(s.evidence).toBe(true);
  });
});

/* ── the streak ────────────────────────────────────────────────────────── */

describe("progressSummary streak", () => {
  /** Late in the UTC evening, which is early the NEXT morning in Kolkata. */
  const evening = (d: string) => new Date(`${d}T20:00:00.000Z`);

  it("counts three days running in the reader's own zone", async () => {
    const repo = memoryRepo();
    // 13th, 14th and 15th late UTC — which is the 14th, 15th and 16th in
    // Kolkata, so the run ends today. A card review counts as a day's work
    // as much as an answer does, so the middle day is cards alone.
    await answer(repo, "ch01-e01", true, evening("2026-09-13"));
    await rate(repo, getCards(C, 1)[0].id, "2026-12-01", evening("2026-09-14"));
    await answer(repo, "ch01-e02", true, evening("2026-09-15"));
    const s = await progressSummary(deps(repo, { tz: IST }), U, C, TODAY);
    expect(s.streak).toBe(3);
  });

  // The same rows, read in UTC, are a run that ended on the 15th — two days
  // before this reader's today, so it is over. That the two answers differ is
  // the whole reason the zone is carried this far down.
  it("reads the same rows differently in another zone", async () => {
    const repo = memoryRepo();
    await answer(repo, "ch01-e01", true, evening("2026-09-12"));
    await answer(repo, "ch01-e02", true, evening("2026-09-13"));
    await answer(repo, "ch01-e03", true, evening("2026-09-14"));
    expect(
      (await progressSummary(deps(repo, { tz: IST }), U, C, TODAY)).streak,
    ).toBe(3);
    expect(
      (await progressSummary(deps(repo, { tz: "UTC" }), U, C, TODAY)).streak,
    ).toBe(0);
  });

  it("still stands on a morning with nothing done yet", async () => {
    const repo = memoryRepo();
    await answer(repo, "ch01-e01", true, evening("2026-09-13"));
    await answer(repo, "ch01-e02", true, evening("2026-09-14"));
    const s = await progressSummary(deps(repo, { tz: IST }), U, C, TODAY);
    expect(s.streak).toBe(2);
  });
});

/* ── ready ─────────────────────────────────────────────────────────────── */

describe("progressSummary ready", () => {
  /**
   * Everything but the plan: the book read, all ten rounds run to the end
   * (the eight topic rounds and the two mixed ones), two papers handed in.
   * `ready` reads off the eight rounds a plan schedules, not the whole bank
   * (see the dedicated test below for the plain eight-only case), so
   * finishing the two mixed rounds here as well is generous, not required.
   */
  async function doTheWork(repo: StudyRepo) {
    await readEverything(repo);
    for (let n = 1; n <= 10; n++) await finishRound(repo, n);
    await sitExam(repo, 1, 41);
    await sitExam(repo, 2, 44);
  }

  it("is false for a self-paced reader still short of the work", async () => {
    const repo = memoryRepo();
    await readEverything(repo);
    for (let n = 1; n <= 7; n++) await finishRound(repo, n);
    // Finishing both mixed rounds doesn't make up for the missing eighth
    // topic round: they aren't scheduled, so they don't move the count.
    await finishRound(repo, 9);
    await finishRound(repo, 10);
    await sitExam(repo, 1, 41);
    await sitExam(repo, 2, 44);
    const s = await progressSummary(deps(repo, { plan: SELF }), U, C, TODAY);
    expect(s.rounds).toEqual({ done: 7, of: 8 });
    expect(s.ready).toBe(false);
  });

  it("is true for a self-paced reader who has done all three things", async () => {
    const repo = memoryRepo();
    await doTheWork(repo);
    const s = await progressSummary(deps(repo, { plan: SELF }), U, C, TODAY);
    expect(s.ready).toBe(true);
  });

  it("is ready on the eight scheduled rounds alone, the two mixed rounds untouched", async () => {
    const repo = memoryRepo();
    await readEverything(repo);
    for (let n = 1; n <= 8; n++) await finishRound(repo, n);
    await sitExam(repo, 1, 41);
    await sitExam(repo, 2, 44);
    const s = await progressSummary(deps(repo, { plan: SELF }), U, C, TODAY);
    expect(s.rounds).toEqual({ done: 8, of: 8 });
    expect(s.ready).toBe(true);
  });

  it("wants two papers, not one", async () => {
    const repo = memoryRepo();
    await readEverything(repo);
    for (let n = 1; n <= 10; n++) await finishRound(repo, n);
    await sitExam(repo, 1, 41);
    expect(
      (await progressSummary(deps(repo, { plan: SELF }), U, C, TODAY)).ready,
    ).toBe(false);
  });

  // On a dated plan the last two days have to be behind the reader as well.
  // Four of those eleven rows are derived by the work above; the rest are the
  // reader's own ticks, and the flag turns over on the last of them.
  it("flips on a dated plan when the last tick lands", async () => {
    const repo = memoryRepo();
    await doTheWork(repo);
    const on = deps(repo, { plan: SEVEN, examDate: "2026-09-20" });

    expect((await progressSummary(on, U, C, TODAY)).ready).toBe(false);

    const ticks: [number, number][] = [
      [6, 3],
      [7, 2],
      [7, 3],
      [7, 4],
      [7, 5],
      [7, 6],
    ];
    const last = ticks.pop()!;
    for (const [day, row] of ticks) await repo.tickRow(U, C, SEVEN.id, day, row);
    expect((await progressSummary(on, U, C, TODAY)).ready).toBe(false);

    await repo.tickRow(U, C, SEVEN.id, last[0], last[1]);
    expect((await progressSummary(on, U, C, TODAY)).ready).toBe(true);
  });
});

/* ── the subject to point at ───────────────────────────────────────────── */

describe("weakestSubject", () => {
  /** A row, named by its index so an assertion reads as one. */
  const row = (subject: number, mastery: number, attempts: number): SubjectMastery => ({
    subject,
    name: `S${subject}`,
    mastery,
    attempts,
  });

  it("is nothing over no rows", () => {
    expect(weakestSubject([])).toBeNull();
  });

  // The floor is per row, not across the twelve: a subject nobody has answered
  // is not the weakest, it is the untouched one, and sending a reader there to
  // "work on their weakest" would be sending them somewhere on no evidence.
  it("is nothing while every row is under the five-attempt floor", () => {
    expect(
      weakestSubject([row(0, 0.1, 4), row(1, 0.05, 1), row(2, 0.3, 0)]),
    ).toBeNull();
  });

  it("ignores a lower row that has not enough answers behind it", () => {
    // Subject 1 is the lowest number on the page and the least evidenced; the
    // answer is subject 2, the weakest of the rows that have earned a number.
    expect(
      weakestSubject([row(0, 0.9, 40), row(1, 0.02, 4), row(2, 0.4, 20)]),
    ).toBe(2);
  });

  it("takes the row at exactly the floor", () => {
    expect(weakestSubject([row(0, 0.9, 40), row(1, 0.2, MASTERY_SHOWN_FROM)])).toBe(1);
  });

  it("picks the lowest mastery of the rows that qualify", () => {
    expect(
      weakestSubject([row(0, 0.8, 30), row(1, 0.31, 12), row(2, 0.55, 9)]),
    ).toBe(1);
  });

  // Same number, less evidence behind it: the weaker of the two, which is
  // `strongestWeakest`'s rule and has to stay one rule.
  it("breaks a tie towards the row with fewer attempts", () => {
    expect(weakestSubject([row(0, 0.4, 30), row(1, 0.4, 7)])).toBe(1);
    // And the other way round, so the answer is not just "the later row".
    expect(weakestSubject([row(0, 0.4, 7), row(1, 0.4, 30)])).toBe(0);
  });

  it("is the first row when mastery and attempts both tie", () => {
    expect(weakestSubject([row(0, 0.4, 9), row(1, 0.4, 9)])).toBe(0);
  });
});
