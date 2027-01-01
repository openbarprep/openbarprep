import { describe, it, expect } from "vitest";
import { memoryRepo, type StudyRepo } from "@/lib/study/repo";
import {
  recordAttempt,
  latestAttempts,
  listMisses,
  practiceMisses,
  chapterProgress,
} from "@/lib/study/attempts";

const U = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const C = "mpre";

/** A timestamp a few minutes into the hour — the tests order by these. */
const at = (minute: number) => new Date(Date.UTC(2026, 8, 13, 10, minute));

type Row = {
  questionId: string;
  chosen: string;
  correct: boolean;
  at: Date;
  mode?: "inline" | "round" | "mixed" | "exam";
  sessionId?: string | null;
  userId?: string;
  courseId?: string;
};

async function seed(repo: StudyRepo, rows: Row[]) {
  for (const r of rows)
    await repo.insertAttempt({
      userId: r.userId ?? U,
      courseId: r.courseId ?? C,
      questionId: r.questionId,
      chosen: r.chosen,
      correct: r.correct,
      mode: r.mode ?? "inline",
      sessionId: r.sessionId ?? null,
      at: r.at,
    });
}

describe("recordAttempt", () => {
  it("appends a row for that user and course", async () => {
    const repo = memoryRepo();
    await recordAttempt(repo, U, C, {
      questionId: "ch01-e01",
      chosen: "B",
      correct: true,
      mode: "inline",
    });
    const rows = await repo.attemptsFor(U, C);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      questionId: "ch01-e01",
      chosen: "B",
      correct: true,
      mode: "inline",
      sessionId: null,
    });
    expect(rows[0].at).toBeInstanceOf(Date);
  });

  it("keeps the session id when the answer belongs to a run", async () => {
    const repo = memoryRepo();
    await recordAttempt(repo, U, C, {
      questionId: "mpre-b1-004",
      chosen: "C",
      correct: false,
      mode: "round",
      sessionId: "33333333-3333-4333-8333-333333333333",
    });
    const rows = await repo.attemptsFor(U, C);
    expect(rows[0].sessionId).toBe("33333333-3333-4333-8333-333333333333");
  });

  it("never overwrites: a second answer to the same question is a second row", async () => {
    const repo = memoryRepo();
    const input = {
      questionId: "ch01-e01",
      chosen: "A",
      correct: false,
      mode: "inline" as const,
    };
    await recordAttempt(repo, U, C, input);
    await recordAttempt(repo, U, C, { ...input, chosen: "B", correct: true });
    expect(await repo.attemptsFor(U, C)).toHaveLength(2);
  });

  it("does not reach another user's rows", async () => {
    const repo = memoryRepo();
    await recordAttempt(repo, U, C, {
      questionId: "ch01-e01",
      chosen: "B",
      correct: true,
      mode: "inline",
    });
    expect(await repo.attemptsFor(OTHER, C)).toEqual([]);
  });
});

describe("latestAttempts", () => {
  it("answers with the newest attempt on each question asked for", async () => {
    const repo = memoryRepo();
    await seed(repo, [
      { questionId: "ch01-e01", chosen: "A", correct: false, at: at(1) },
      { questionId: "ch01-e01", chosen: "B", correct: true, at: at(9) },
      { questionId: "ch01-e02", chosen: "D", correct: false, at: at(3) },
    ]);
    const out = await latestAttempts(repo, U, C, ["ch01-e01", "ch01-e02"]);
    expect(out["ch01-e01"]).toEqual({ chosen: "B", correct: true, at: at(9) });
    expect(out["ch01-e02"]).toEqual({ chosen: "D", correct: false, at: at(3) });
  });

  it("leaves an unanswered question out of the record", async () => {
    const repo = memoryRepo();
    await seed(repo, [
      { questionId: "ch01-e01", chosen: "A", correct: false, at: at(1) },
    ]);
    const out = await latestAttempts(repo, U, C, ["ch01-e01", "ch01-e03"]);
    expect(Object.keys(out)).toEqual(["ch01-e01"]);
  });

  it("is empty when nothing was asked for", async () => {
    const repo = memoryRepo();
    await seed(repo, [
      { questionId: "ch01-e01", chosen: "A", correct: false, at: at(1) },
    ]);
    expect(await latestAttempts(repo, U, C, [])).toEqual({});
  });

  it("keeps courses apart", async () => {
    const repo = memoryRepo();
    await seed(repo, [
      { questionId: "ch01-e01", chosen: "A", correct: false, at: at(1), courseId: "other" },
    ]);
    expect(await latestAttempts(repo, U, C, ["ch01-e01"])).toEqual({});
  });
});

describe("listMisses", () => {
  it("is the questions whose latest attempt is wrong, newest first", async () => {
    const repo = memoryRepo();
    await seed(repo, [
      // wrong, then right: fixed, so not a miss.
      { questionId: "fixed", chosen: "A", correct: false, at: at(1) },
      { questionId: "fixed", chosen: "B", correct: true, at: at(2) },
      // right, then wrong: a miss again.
      { questionId: "slipped", chosen: "B", correct: true, at: at(3) },
      { questionId: "slipped", chosen: "C", correct: false, at: at(8) },
      // wrong once.
      { questionId: "wrong", chosen: "D", correct: false, at: at(5) },
    ]);
    expect(await listMisses(repo, U, C)).toEqual(["slipped", "wrong"]);
  });

  it("is empty for a user with nothing saved", async () => {
    expect(await listMisses(memoryRepo(), U, C)).toEqual([]);
  });

  it("does not count another user's misses", async () => {
    const repo = memoryRepo();
    await seed(repo, [
      { questionId: "wrong", chosen: "D", correct: false, at: at(5), userId: OTHER },
    ]);
    expect(await listMisses(repo, U, C)).toEqual([]);
  });
});

describe("chapterProgress", () => {
  const ids = ["ch07-e01", "ch07-e02", "ch07-e03", "ch07-e04"];

  it("counts distinct questions answered and those whose latest is right", async () => {
    const repo = memoryRepo();
    await seed(repo, [
      { questionId: "ch07-e01", chosen: "A", correct: false, at: at(1) },
      { questionId: "ch07-e01", chosen: "B", correct: true, at: at(2) },
      { questionId: "ch07-e02", chosen: "C", correct: true, at: at(3) },
      { questionId: "ch07-e03", chosen: "D", correct: true, at: at(4) },
      { questionId: "ch07-e03", chosen: "A", correct: false, at: at(5) },
    ]);
    expect(await chapterProgress(repo, U, C, ids)).toEqual({
      answered: 3,
      correct: 2,
    });
  });

  it("ignores answers to questions outside the chapter", async () => {
    const repo = memoryRepo();
    await seed(repo, [
      { questionId: "ch08-e01", chosen: "A", correct: true, at: at(1) },
    ]);
    expect(await chapterProgress(repo, U, C, ids)).toEqual({
      answered: 0,
      correct: 0,
    });
  });

  it("is zero for a chapter with no questions", async () => {
    expect(await chapterProgress(memoryRepo(), U, C, [])).toEqual({
      answered: 0,
      correct: 0,
    });
  });
});

/**
 * The two misses lists, and why there are two.
 *
 * `listMisses` is every question whose latest answer is wrong, exam questions
 * included: that is what the card queue wants, because a rule shaken on a
 * paper is as shaky as one shaken in a round. `practiceMisses` is the subset
 * a reader can actually work through, which is what every screen that prints
 * the number links to.
 *
 * The ids are the course files' own — `bank-0001` is the first bank question
 * and `sim1-01` the first question of paper 1 — because the whole difference
 * between the two functions is which tier an id came from, and a made-up id
 * belongs to no tier at all.
 */
describe("practiceMisses against listMisses", () => {
  const BANK = "bank-0001";
  const SIM = "sim1-01";
  const CHAPTER_END = "ch01-e01";

  it("drops the exam miss and keeps the bank one", async () => {
    const repo = memoryRepo();
    await seed(repo, [
      { questionId: BANK, chosen: "A", correct: false, at: at(1), mode: "round" },
      { questionId: SIM, chosen: "A", correct: false, at: at(2), mode: "exam" },
    ]);

    expect(await listMisses(repo, U, C)).toHaveLength(2);
    expect(await practiceMisses(repo, U, C)).toEqual([BANK]);
  });

  it("keeps a chapter-end miss, which is the other tier a screen serves", async () => {
    const repo = memoryRepo();
    await seed(repo, [
      { questionId: CHAPTER_END, chosen: "A", correct: false, at: at(1) },
      { questionId: SIM, chosen: "A", correct: false, at: at(2), mode: "exam" },
    ]);

    expect(await practiceMisses(repo, U, C)).toEqual([CHAPTER_END]);
  });

  it("keeps the newest-first order the queue is listed in", async () => {
    const repo = memoryRepo();
    await seed(repo, [
      { questionId: "bank-0001", chosen: "A", correct: false, at: at(1) },
      { questionId: SIM, chosen: "A", correct: false, at: at(2), mode: "exam" },
      { questionId: "bank-0002", chosen: "A", correct: false, at: at(3) },
    ]);

    expect(await practiceMisses(repo, U, C)).toEqual(["bank-0002", "bank-0001"]);
  });

  it("drops an id the files no longer carry at all", async () => {
    const repo = memoryRepo();
    await seed(repo, [
      { questionId: "bank-9999-withdrawn", chosen: "A", correct: false, at: at(1) },
    ]);

    expect(await listMisses(repo, U, C)).toHaveLength(1);
    expect(await practiceMisses(repo, U, C)).toEqual([]);
  });

  it("takes a question off the queue when it is answered right", async () => {
    const repo = memoryRepo();
    await seed(repo, [
      { questionId: BANK, chosen: "A", correct: false, at: at(1) },
      { questionId: BANK, chosen: "B", correct: true, at: at(2) },
    ]);

    expect(await practiceMisses(repo, U, C)).toEqual([]);
  });
});
