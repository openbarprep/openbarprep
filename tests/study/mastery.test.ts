import { describe, it, expect } from "vitest";
import { memoryRepo, type StudyRepo } from "@/lib/study/repo";
import { masteryBySubject, strongestWeakest } from "@/lib/study/mastery";
import { COLD_START_BKT, MASTERY_PRIOR } from "@/lib/engine/params";
import { updateMastery } from "@/lib/engine/mastery";

const U = "11111111-1111-4111-8111-111111111111";
const C = "mpre";

// Subject 0 (Regulation of the legal profession): chapters 1-3.
const SUBJECT_0_Q = "ch01-e01";
// Subject 1 (The client-lawyer relationship): chapters 4-5.
const SUBJECT_1_Q = "ch04-e01";

async function answer(
  repo: StudyRepo,
  questionId: string,
  correct: boolean,
  at: Date,
) {
  await repo.insertAttempt({
    userId: U,
    courseId: C,
    questionId,
    chosen: correct ? "right" : "wrong",
    correct,
    mode: "inline",
    at,
  });
}

const at = (minute: number) => new Date(Date.UTC(2026, 8, 13, 10, minute));

describe("masteryBySubject", () => {
  it("returns all 12 subjects at the prior when there are no attempts", async () => {
    const repo = memoryRepo();
    const rows = await masteryBySubject(repo, U, C);
    expect(rows).toHaveLength(12);
    for (const row of rows) {
      expect(row.mastery).toBe(MASTERY_PRIOR);
      expect(row.attempts).toBe(0);
    }
    // Manifest order: subject 0 is "Regulation of the legal profession".
    expect(rows[0].name).toBe("Regulation of the legal profession");
    expect(rows[0].subject).toBe(0);
  });

  it("raises a subject's mastery above the prior after five correct answers", async () => {
    const repo = memoryRepo();
    for (let i = 0; i < 5; i++) await answer(repo, SUBJECT_0_Q, true, at(i));
    const rows = await masteryBySubject(repo, U, C);
    const subject0 = rows[0];
    expect(subject0.attempts).toBe(5);
    expect(subject0.mastery).toBeGreaterThan(MASTERY_PRIOR);
  });

  it("lowers a subject's mastery below the prior after five wrong answers", async () => {
    const repo = memoryRepo();
    for (let i = 0; i < 5; i++) await answer(repo, SUBJECT_0_Q, false, at(i));
    const rows = await masteryBySubject(repo, U, C);
    const subject0 = rows[0];
    expect(subject0.attempts).toBe(5);
    expect(subject0.mastery).toBeLessThan(MASTERY_PRIOR);
  });

  it("keeps subjects independent", async () => {
    const repo = memoryRepo();
    for (let i = 0; i < 5; i++) await answer(repo, SUBJECT_0_Q, true, at(i));
    for (let i = 0; i < 5; i++) await answer(repo, SUBJECT_1_Q, false, at(10 + i));
    const rows = await masteryBySubject(repo, U, C);
    expect(rows[0].mastery).toBeGreaterThan(MASTERY_PRIOR);
    expect(rows[0].attempts).toBe(5);
    expect(rows[1].mastery).toBeLessThan(MASTERY_PRIOR);
    expect(rows[1].attempts).toBe(5);
    // Every other subject is untouched.
    for (const row of rows.slice(2)) {
      expect(row.mastery).toBe(MASTERY_PRIOR);
      expect(row.attempts).toBe(0);
    }
  });

  /**
   * The fold order, pinned.
   *
   * `attemptsFor` answers newest first and BKT is order-dependent, so
   * `masteryBySubject` reverses the rows before it walks them. Nothing above
   * would notice if that reverse were dropped: five right answers raise the
   * number whichever end you start from. These two do — the same two answers
   * in the two orders land in different places, and the expected value is
   * built here by calling `updateMastery` in the order the attempts happened,
   * so the test says what the right order is rather than restating the code.
   */
  it("folds a subject's attempts oldest first", async () => {
    const rightThenWrong = memoryRepo();
    await answer(rightThenWrong, SUBJECT_0_Q, true, at(0));
    await answer(rightThenWrong, SUBJECT_0_Q, false, at(1));

    const wrongThenRight = memoryRepo();
    await answer(wrongThenRight, SUBJECT_0_Q, false, at(0));
    await answer(wrongThenRight, SUBJECT_0_Q, true, at(1));

    const fold = (order: boolean[]) =>
      order.reduce(
        (prior, correct) => updateMastery(prior, correct, COLD_START_BKT),
        MASTERY_PRIOR,
      );

    const a = (await masteryBySubject(rightThenWrong, U, C))[0];
    const b = (await masteryBySubject(wrongThenRight, U, C))[0];

    expect(a.mastery).toBeCloseTo(fold([true, false]), 12);
    expect(b.mastery).toBeCloseTo(fold([false, true]), 12);
    expect(a.attempts).toBe(2);
    expect(b.attempts).toBe(2);

    // The two orders are genuinely different numbers — otherwise the
    // assertions above would hold for a fold that ran the other way. From the
    // 0.3 prior and the cold-start parameters: right then wrong lands near
    // 0.328, wrong then right near 0.547.
    expect(a.mastery).toBeCloseTo(0.328, 3);
    expect(b.mastery).toBeCloseTo(0.547, 3);
    expect(a.mastery).toBeLessThan(b.mastery);
  });

  it("ignores attempts on unknown question ids", async () => {
    const repo = memoryRepo();
    await answer(repo, "no-such-question", true, at(0));
    const rows = await masteryBySubject(repo, U, C);
    for (const row of rows) {
      expect(row.mastery).toBe(MASTERY_PRIOR);
      expect(row.attempts).toBe(0);
    }
  });
});

describe("strongestWeakest", () => {
  it("is null under 20 total attempts", async () => {
    const repo = memoryRepo();
    for (let i = 0; i < 19; i++) await answer(repo, SUBJECT_0_Q, true, at(i));
    const rows = await masteryBySubject(repo, U, C);
    expect(strongestWeakest(rows)).toBeNull();
  });

  it("picks the strongest and weakest once attempts reach 20", async () => {
    const repo = memoryRepo();
    for (let i = 0; i < 15; i++) await answer(repo, SUBJECT_0_Q, true, at(i));
    for (let i = 0; i < 5; i++) await answer(repo, SUBJECT_1_Q, false, at(20 + i));
    const rows = await masteryBySubject(repo, U, C);
    const result = strongestWeakest(rows);
    expect(result).not.toBeNull();
    expect(result!.strongest.subject).toBe(0);
    expect(result!.weakest.subject).toBe(1);
  });
});
