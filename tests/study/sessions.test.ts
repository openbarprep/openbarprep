import { describe, it, expect } from "vitest";
import { memoryRepo } from "@/lib/study/repo";
import {
  startSession,
  restartSession,
  finishSession,
  finishedPasses,
  sessionAnswers,
  sessionPosition,
  sessionAcceptsAttempt,
  sessionTouched,
} from "@/lib/study/sessions";

const U = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const C = "mpre";
/** The question ids a run is over. `restartSession` needs them to ask whether
 * the open run has been answered at all. */
const RUN = ["q1", "q2", "q3", "q4"];

/** One answer filed under a run, so the run is no longer untouched. */
async function answer(
  repo: ReturnType<typeof memoryRepo>,
  sessionId: string,
  questionId = "q1",
) {
  await repo.insertAttempt({
    userId: U,
    courseId: C,
    questionId,
    chosen: "A",
    correct: true,
    mode: "round",
    sessionId,
  });
}

describe("startSession", () => {
  it("opens a session and hands back its id", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    expect(typeof id).toBe("string");
    expect(id).not.toHaveLength(0);
  });

  it("picks up the unfinished session for the same round", async () => {
    const repo = memoryRepo();
    const first = await startSession(repo, U, C, "round", "3");
    expect(await startSession(repo, U, C, "round", "3")).toBe(first);
  });

  it("starts a fresh one for another round, kind or user", async () => {
    const repo = memoryRepo();
    const round3 = await startSession(repo, U, C, "round", "3");
    expect(await startSession(repo, U, C, "round", "4")).not.toBe(round3);
    expect(await startSession(repo, U, C, "mixed", "3")).not.toBe(round3);
    expect(await startSession(repo, OTHER, C, "round", "3")).not.toBe(round3);
  });

  it("starts a fresh one once the last was submitted", async () => {
    const repo = memoryRepo();
    const first = await startSession(repo, U, C, "round", "3");
    await finishSession(repo, U, C, first, { answered: 10, correct: 7 });
    expect(await startSession(repo, U, C, "round", "3")).not.toBe(first);
  });
});

describe("finishSession", () => {
  it("stamps the session submitted and keeps the score", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    await finishSession(repo, U, C, id, { answered: 10, correct: 7 });
    const open = await repo.findOpenSession(U, C, "round", "3");
    expect(open).toBeNull();
  });

  it("cannot finish another user's session", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    expect(await finishSession(repo, OTHER, C, id, { answered: 1, correct: 1 })).toBe(false);
    expect(await repo.findOpenSession(U, C, "round", "3")).not.toBeNull();
  });

  it("cannot finish a session of another course, or one that is not a session", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    expect(
      await finishSession(repo, U, "other-course", id, { answered: 1, correct: 1 }),
    ).toBe(false);
    expect(
      await finishSession(repo, U, C, "session-nope", { answered: 1, correct: 1 }),
    ).toBe(false);
    expect(await repo.findOpenSession(U, C, "round", "3")).not.toBeNull();
  });

  // Twice would overwrite the first score with the second, and a run that is
  // over is over: the second call is the one to refuse, not the first.
  it("refuses a run that is already finished", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    expect(await finishSession(repo, U, C, id, { answered: 10, correct: 7 })).toBe(true);
    expect(await finishSession(repo, U, C, id, { answered: 10, correct: 0 })).toBe(false);
    expect((await repo.findSession(U, C, id))!.score).toEqual({
      answered: 10,
      correct: 7,
    });
  });

  // The practice action passes one: it asks the files how long the run named
  // on the row really is, so a post cannot claim its own length.
  it("asks the caller's question of the row before closing it", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    const seen: { kind: string; ref: string }[] = [];
    const no = await finishSession(repo, U, C, id, { answered: 1, correct: 1 }, (run) => {
      seen.push({ kind: run.kind, ref: run.ref });
      return false;
    });
    expect(no).toBe(false);
    // It was asked about THIS run, and the run is still open.
    expect(seen).toEqual([{ kind: "round", ref: "3" }]);
    expect(await repo.findOpenSession(U, C, "round", "3")).not.toBeNull();

    expect(
      await finishSession(repo, U, C, id, { answered: 1, correct: 1 }, () => true),
    ).toBe(true);
  });

  it("is not asked at all about a run that was never this reader's", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    let asked = false;
    expect(
      await finishSession(repo, OTHER, C, id, { answered: 1, correct: 1 }, () => {
        asked = true;
        return true;
      }),
    ).toBe(false);
    expect(asked).toBe(false);
  });
});

describe("restartSession", () => {
  it("opens a second run of the same ref, without touching the first", async () => {
    const repo = memoryRepo();
    const first = await startSession(repo, U, C, "round", "3");
    await finishSession(repo, U, C, first, { answered: 10, correct: 7 });
    const second = await restartSession(repo, U, C, "round", "3", RUN);
    expect(second).not.toBe(first);
    // The finished run is still there, with its score.
    expect((await repo.findSession(U, C, first))!.submittedAt).not.toBeNull();
    expect((await repo.findOpenSession(U, C, "round", "3"))!.id).toBe(second);
  });

  // Unlike `startSession`, which is how a reader picks a round up again.
  it("opens a new run when the open one has been answered", async () => {
    const repo = memoryRepo();
    const open = await startSession(repo, U, C, "round", "3");
    await answer(repo, open);
    const second = await restartSession(repo, U, C, "round", "3", RUN);
    expect(second).not.toBe(open);
    // The newest open run is the one a reader now carries on with.
    expect((await repo.findOpenSession(U, C, "round", "3"))!.id).toBe(second);
  });

  it("refuses when the open run has no answers in it", async () => {
    const repo = memoryRepo();
    const open = await startSession(repo, U, C, "round", "3");
    expect(await restartSession(repo, U, C, "round", "3", RUN)).toBeNull();
    // And no row was written: the run they are in is still the only one.
    expect((await repo.findOpenSession(U, C, "round", "3"))!.id).toBe(open);
  });

  it("presses ten times and writes no rows", async () => {
    const repo = memoryRepo();
    const open = await startSession(repo, U, C, "round", "3");
    for (let i = 0; i < 10; i++)
      expect(await restartSession(repo, U, C, "round", "3", RUN)).toBeNull();
    expect((await repo.findOpenSession(U, C, "round", "3"))!.id).toBe(open);
  });

  it("counts only this run's answers, not an earlier pass's", async () => {
    const repo = memoryRepo();
    const first = await startSession(repo, U, C, "round", "3");
    await answer(repo, first);
    await finishSession(repo, U, C, first, { answered: 1, correct: 1 });
    // A second run, opened and untouched — the first run's answer is on the
    // same question and must not make this one look started.
    const second = await restartSession(repo, U, C, "round", "3", RUN);
    expect(second).not.toBeNull();
    expect(await restartSession(repo, U, C, "round", "3", RUN)).toBeNull();
  });

  it("is not fooled by an answer to a question this run does not hold", async () => {
    const repo = memoryRepo();
    const open = await startSession(repo, U, C, "round", "3");
    await answer(repo, open, "somebody-elses-question");
    expect(await restartSession(repo, U, C, "round", "3", RUN)).toBeNull();
  });

  it("opens the first run of a ref with nothing open at all", async () => {
    const repo = memoryRepo();
    const id = await restartSession(repo, U, C, "round", "3", RUN);
    expect(id).not.toBeNull();
  });

  // One read, narrowed to the run's own questions, and it stops at the first
  // row that belongs to the run rather than counting them all.
  it("reads the attempts once and no more", async () => {
    const repo = memoryRepo();
    const open = await startSession(repo, U, C, "round", "3");
    await answer(repo, open);
    let reads = 0;
    const counted = {
      ...repo,
      async attemptsFor(userId: string, courseId: string, ids?: string[]) {
        reads++;
        // Narrowed, never the whole table.
        expect(ids).toEqual(RUN);
        return repo.attemptsFor(userId, courseId, ids);
      },
    };
    expect(await restartSession(counted, U, C, "round", "3", RUN)).not.toBeNull();
    expect(reads).toBe(1);
  });
});

describe("sessionTouched", () => {
  it("is false for a run with nothing answered in it", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    expect(await sessionTouched(repo, U, C, id, RUN)).toBe(false);
  });

  it("is true on the first answer, whichever question it was", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    await answer(repo, id, "q4");
    expect(await sessionTouched(repo, U, C, id, RUN)).toBe(true);
  });

  it("does not count another run's answer to the same question", async () => {
    const repo = memoryRepo();
    const first = await startSession(repo, U, C, "round", "3");
    await answer(repo, first);
    await finishSession(repo, U, C, first, { answered: 1, correct: 1 });
    const second = (await restartSession(repo, U, C, "round", "3", RUN))!;
    expect(await sessionTouched(repo, U, C, second, RUN)).toBe(false);
    expect(await sessionTouched(repo, U, C, first, RUN)).toBe(true);
  });

  it("does not count an answer to a question this run does not hold", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    await answer(repo, id, "somebody-elses-question");
    expect(await sessionTouched(repo, U, C, id, RUN)).toBe(false);
  });

  it("asks nothing at all of a run with no questions", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    let asked = false;
    const counted = {
      ...repo,
      async attemptsFor(userId: string, courseId: string, ids?: string[]) {
        asked = true;
        return repo.attemptsFor(userId, courseId, ids);
      },
    };
    expect(await sessionTouched(counted, U, C, id, [])).toBe(false);
    expect(asked).toBe(false);
  });
});

describe("finishedPasses", () => {
  it("counts the finished runs of this ref, and nothing else", async () => {
    const repo = memoryRepo();
    expect(await finishedPasses(repo, U, C, "round", "3")).toBe(0);

    const first = await startSession(repo, U, C, "round", "3");
    // Open, so not a pass yet.
    expect(await finishedPasses(repo, U, C, "round", "3")).toBe(0);
    await finishSession(repo, U, C, first, { answered: 61, correct: 48 });
    expect(await finishedPasses(repo, U, C, "round", "3")).toBe(1);

    const second = (await restartSession(repo, U, C, "round", "3", RUN))!;
    await finishSession(repo, U, C, second, { answered: 61, correct: 55 });
    expect(await finishedPasses(repo, U, C, "round", "3")).toBe(2);

    // Another round, another kind, another user, another course.
    expect(await finishedPasses(repo, U, C, "round", "4")).toBe(0);
    expect(await finishedPasses(repo, U, C, "mixed", "3")).toBe(0);
    expect(await finishedPasses(repo, OTHER, C, "round", "3")).toBe(0);
    expect(await finishedPasses(repo, U, "other-course", "round", "3")).toBe(0);
  });
});

describe("sessionPosition", () => {
  const ids = ["q1", "q2", "q3", "q4"];
  const at = (m: number) => new Date(Date.UTC(2026, 8, 13, 10, m));

  it("is the number of this run's questions already answered", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    for (const [i, q] of ["q1", "q2"].entries())
      await repo.insertAttempt({
        userId: U,
        courseId: C,
        questionId: q,
        chosen: "A",
        correct: true,
        mode: "round",
        sessionId: id,
        at: at(i),
      });
    expect(await sessionPosition(repo, U, C, id, ids)).toBe(2);
  });

  it("starts at zero on a run with nothing answered", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    expect(await sessionPosition(repo, U, C, id, ids)).toBe(0);
  });

  it("does not count answers from another run or from inline reading", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    const other = await startSession(repo, U, C, "round", "4");
    await repo.insertAttempt({
      userId: U, courseId: C, questionId: "q1", chosen: "A", correct: true,
      mode: "round", sessionId: other, at: at(1),
    });
    await repo.insertAttempt({
      userId: U, courseId: C, questionId: "q2", chosen: "A", correct: true,
      mode: "inline", sessionId: null, at: at(2),
    });
    expect(await sessionPosition(repo, U, C, id, ids)).toBe(0);
  });

  // What "Start again" turns on: the second run of the same round counts its
  // own answers, so it opens at the first question rather than at the score.
  it("counts only the run it was asked about when a round is run twice", async () => {
    const repo = memoryRepo();
    const first = await startSession(repo, U, C, "round", "3");
    for (const [i, q] of ["q1", "q2"].entries())
      await repo.insertAttempt({
        userId: U, courseId: C, questionId: q, chosen: "A", correct: true,
        mode: "round", sessionId: first, at: at(i),
      });
    await finishSession(repo, U, C, first, { answered: 2, correct: 2 });
    const second = (await restartSession(repo, U, C, "round", "3", RUN))!;
    expect(await sessionPosition(repo, U, C, second, ids)).toBe(0);
    expect(await sessionPosition(repo, U, C, first, ids)).toBe(2);
  });

  it("counts a question once however often it was answered", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    for (const m of [1, 2])
      await repo.insertAttempt({
        userId: U, courseId: C, questionId: "q1", chosen: "A", correct: false,
        mode: "round", sessionId: id, at: at(m),
      });
    expect(await sessionPosition(repo, U, C, id, ids)).toBe(1);
  });
});

describe("sessionAnswers", () => {
  const ids = ["q1", "q2", "q3"];
  const at = (m: number) => new Date(Date.UTC(2026, 8, 13, 10, m));

  it("hands back what this run answered, and how it went", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    await repo.insertAttempt({
      userId: U, courseId: C, questionId: "q1", chosen: "A", correct: true,
      mode: "round", sessionId: id, at: at(1),
    });
    await repo.insertAttempt({
      userId: U, courseId: C, questionId: "q2", chosen: "B", correct: false,
      mode: "round", sessionId: id, at: at(2),
    });
    expect(await sessionAnswers(repo, U, C, id, ids)).toEqual({
      q1: { chosen: "A", correct: true },
      q2: { chosen: "B", correct: false },
    });
  });

  // This is what makes "Start again" a fresh run rather than a round that is
  // already marked up: the answers a reader sees are the ones this run saved.
  it("leaves out answers from an earlier run of the same round", async () => {
    const repo = memoryRepo();
    const first = await startSession(repo, U, C, "round", "3");
    await repo.insertAttempt({
      userId: U, courseId: C, questionId: "q1", chosen: "A", correct: true,
      mode: "round", sessionId: first, at: at(1),
    });
    await finishSession(repo, U, C, first, { answered: 1, correct: 1 });
    const second = (await restartSession(repo, U, C, "round", "3", RUN))!;
    expect(await sessionAnswers(repo, U, C, second, ids)).toEqual({});
    expect(await sessionAnswers(repo, U, C, first, ids)).toEqual({
      q1: { chosen: "A", correct: true },
    });
  });

  // Since migration 0006 a sitting holds one answer per question and the
  // first one stands: a second write of the same pair is refused by the
  // database and dropped by `memoryRepo` the same way. A reader cannot reach
  // this — the runner restores the answers of the run it picks up, so an
  // answered question comes back answered — so the second write is only ever
  // a post that was retried, carrying the same letter it carried the first
  // time.
  it("keeps the one answer a sitting holds for a question", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    for (const [m, chosen, correct] of [
      [1, "A", false],
      [2, "C", true],
    ] as const)
      await repo.insertAttempt({
        userId: U, courseId: C, questionId: "q1", chosen, correct,
        mode: "round", sessionId: id, at: at(m),
      });
    expect(await repo.attemptsFor(U, C, ids)).toHaveLength(1);
    expect(await sessionAnswers(repo, U, C, id, ids)).toEqual({
      q1: { chosen: "A", correct: false },
    });
  });

  // The rule is the sitting's, not the question's: the same question answered
  // in two different runs is two answers, and each run shows its own.
  it("shows each run its own answer to the same question", async () => {
    const repo = memoryRepo();
    const first = await startSession(repo, U, C, "round", "3");
    await repo.insertAttempt({
      userId: U, courseId: C, questionId: "q1", chosen: "A", correct: false,
      mode: "round", sessionId: first, at: at(1),
    });
    await finishSession(repo, U, C, first, { answered: 1, correct: 0 });
    const second = (await restartSession(repo, U, C, "round", "3", RUN))!;
    await repo.insertAttempt({
      userId: U, courseId: C, questionId: "q1", chosen: "C", correct: true,
      mode: "round", sessionId: second, at: at(2),
    });
    expect(await sessionAnswers(repo, U, C, first, ids)).toEqual({
      q1: { chosen: "A", correct: false },
    });
    expect(await sessionAnswers(repo, U, C, second, ids)).toEqual({
      q1: { chosen: "C", correct: true },
    });
  });

  it("is empty for a run with nothing answered, and for no questions", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    expect(await sessionAnswers(repo, U, C, id, ids)).toEqual({});
    expect(await sessionAnswers(repo, U, C, id, [])).toEqual({});
  });
});

describe("findSession", () => {
  it("gives back this user's session in this course", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    const found = await repo.findSession(U, C, id);
    expect(found?.id).toBe(id);
    expect(found?.kind).toBe("round");
    expect(found?.ref).toBe("3");
    expect(found?.submittedAt).toBeNull();
  });

  it("is null for another user, another course, or an id that is not there", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    expect(await repo.findSession(OTHER, C, id)).toBeNull();
    expect(await repo.findSession(U, "other-course", id)).toBeNull();
    expect(await repo.findSession(U, C, "session-nope")).toBeNull();
  });
});

describe("sessionAcceptsAttempt", () => {
  it("accepts this user's own open session of the matching kind", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    expect(await sessionAcceptsAttempt(repo, U, C, id, "round")).toBe(true);
  });

  it("accepts a mixed session for a mixed attempt", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "mixed", "wills");
    expect(await sessionAcceptsAttempt(repo, U, C, id, "mixed")).toBe(true);
  });

  it("rejects a session belonging to somebody else", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, OTHER, C, "round", "3");
    expect(await sessionAcceptsAttempt(repo, U, C, id, "round")).toBe(false);
  });

  it("rejects a session in another course", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, "other-course", "round", "3");
    expect(await sessionAcceptsAttempt(repo, U, C, id, "round")).toBe(false);
  });

  it("rejects a session that has been submitted", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    await finishSession(repo, U, C, id, { answered: 10, correct: 7 });
    expect(await sessionAcceptsAttempt(repo, U, C, id, "round")).toBe(false);
  });

  it("rejects a kind that does not match the attempt's mode", async () => {
    const repo = memoryRepo();
    const round = await startSession(repo, U, C, "round", "3");
    const mixed = await startSession(repo, U, C, "mixed", "wills");
    expect(await sessionAcceptsAttempt(repo, U, C, round, "mixed")).toBe(false);
    expect(await sessionAcceptsAttempt(repo, U, C, mixed, "round")).toBe(false);
  });

  it("rejects a session on an inline attempt: reading carries no run", async () => {
    const repo = memoryRepo();
    const id = await startSession(repo, U, C, "round", "3");
    expect(await sessionAcceptsAttempt(repo, U, C, id, "inline")).toBe(false);
  });

  it("rejects an id that is not a session at all", async () => {
    const repo = memoryRepo();
    expect(await sessionAcceptsAttempt(repo, U, C, "session-nope", "round")).toBe(false);
  });
});
