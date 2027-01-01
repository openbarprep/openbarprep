import { describe, it, expect } from "vitest";
import { loadManifest } from "@/lib/content/course";
import { getExam } from "@/lib/content/exams";
import { memoryRepo, type StudyRepo } from "@/lib/study/repo";
import {
  asExamScore,
  DISCARDED_SCORE,
  discardedSitting,
  discardExam,
  EXAM_GRACE_SECONDS,
  EXAM_LIMIT_SECONDS,
  examResult,
  examSitting,
  examSummaries,
  handInSitting,
  isDiscarded,
  minutesLeft,
  saveExamDraft,
  startExam,
  submitExam,
  timeRanOut,
} from "@/lib/study/exams";
import { getPlan } from "@/lib/content/plans";
import { progressSummary } from "@/lib/study/progress";

/**
 * Sitting, handing in, and being graded — against an array, with no Postgres
 * and no browser anywhere near it.
 *
 * The exam is the one run in this app whose score the server works out: every
 * other surface marks the answer in the page, because the page already has
 * the key. So the rules that matter here are the ones a browser must not be
 * able to talk its way past — whose session it is, whether it is still open,
 * and what the course files say the answer was.
 */

const COURSE = "mpre";
const ME = "user-1";
const SOMEBODY_ELSE = "user-2";

const paper = () => getExam(COURSE, 1);

/** The letter this question's file calls the answer. */
const right = (i: number) => paper()[i].answer;
/** A letter it does not. */
const wrong = (i: number) =>
  Object.keys(paper()[i].options).find((l) => l !== paper()[i].answer)!;

/** Open a sitting of exam 1 and say when it started. */
async function sit(repo: StudyRepo, userId = ME, n = 1) {
  const run = await startExam(repo, userId, COURSE, n);
  return { ...run, startedMs: Date.parse(run.startedAt) };
}

describe("starting an exam", () => {
  it("opens a sitting, and picks the same one up on the way back", async () => {
    const repo = memoryRepo();
    const first = await sit(repo);
    expect(first.sessionId).toBeTruthy();
    expect(first.draft).toEqual({});
    expect(Number.isFinite(first.startedMs)).toBe(true);

    await saveExamDraft(repo, ME, COURSE, first.sessionId, {
      [paper()[0].id]: "A",
    });

    const again = await sit(repo);
    // The same run, with what was chosen in it still on it: that is what a
    // reload resuming means.
    expect(again.sessionId).toBe(first.sessionId);
    expect(again.startedAt).toBe(first.startedAt);
    expect(again.draft).toEqual({ [paper()[0].id]: "A" });
  });

  // The sitting's clock runs from `started_at`, which is the database's own
  // stamp; the insert hands it back, so opening a sitting reads the row zero
  // times rather than writing it and then fetching it to see what it said.
  it("opens a new sitting without reading the row back", async () => {
    const repo = memoryRepo();
    let reads = 0;
    const counted: StudyRepo = {
      ...repo,
      async findSession(userId, courseId, id) {
        reads++;
        return repo.findSession(userId, courseId, id);
      },
    };
    const run = await startExam(counted, ME, COURSE, 1);
    expect(reads).toBe(0);
    // And the moment it reports is the row's own.
    const row = await repo.findSession(ME, COURSE, run.sessionId);
    expect(run.startedAt).toBe(row!.startedAt.toISOString());
  });

  it("gives each reader their own sitting", async () => {
    const repo = memoryRepo();
    const mine = await sit(repo, ME);
    const theirs = await sit(repo, SOMEBODY_ELSE);
    expect(theirs.sessionId).not.toBe(mine.sessionId);
  });

  it("opens a fresh one once the last was handed in", async () => {
    const repo = memoryRepo();
    const first = await sit(repo);
    await submitExam(repo, ME, COURSE, first.sessionId, {}, Date.now());
    const second = await sit(repo);
    expect(second.sessionId).not.toBe(first.sessionId);
    expect(second.draft).toEqual({});
  });
});

describe("the draft", () => {
  it("keeps only this exam's questions and only the four letters", async () => {
    const repo = memoryRepo();
    const { sessionId } = await sit(repo);
    await saveExamDraft(repo, ME, COURSE, sessionId, {
      [paper()[0].id]: "A",
      // Not in this paper, and not a letter: neither is kept.
      "sim2-01": "B",
      [paper()[1].id]: "E",
    });
    const back = await sit(repo);
    expect(back.draft).toEqual({ [paper()[0].id]: "A" });
  });

  it("is not written by another reader, or after the paper is in", async () => {
    const repo = memoryRepo();
    const { sessionId } = await sit(repo);
    await saveExamDraft(repo, SOMEBODY_ELSE, COURSE, sessionId, {
      [paper()[0].id]: "A",
    });
    expect((await sit(repo)).draft).toEqual({});

    await saveExamDraft(repo, ME, COURSE, sessionId, { [paper()[0].id]: "B" });
    await submitExam(repo, ME, COURSE, sessionId, {}, Date.now());
    await saveExamDraft(repo, ME, COURSE, sessionId, { [paper()[0].id]: "C" });
    const score = await examResult(repo, ME, COURSE, sessionId);
    // Still the letter it was sat with.
    expect(score?.byQuestion[paper()[0].id].chosen).toBe("B");
  });
});

describe("handing the paper in", () => {
  it("grades what was posted over what was saved, and counts only answers", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    // Two on file: the first right, the second wrong.
    await saveExamDraft(repo, ME, COURSE, sessionId, {
      [paper()[0].id]: right(0),
      [paper()[1].id]: wrong(1),
    });
    // Three posted with the paper. The second is changed on the way in —
    // posted wins — and the third is new.
    const res = await submitExam(
      repo,
      ME,
      COURSE,
      sessionId,
      {
        [paper()[1].id]: right(1),
        [paper()[2].id]: wrong(2),
        [paper()[3].id]: right(3),
      },
      startedMs + 40 * 60 * 1000,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const score = res.score;

    expect(score.exam).toBe(1);
    expect(score.total).toBe(60);
    expect(score.answered).toBe(4);
    expect(score.correct).toBe(3);
    expect(score.elapsedSeconds).toBe(40 * 60);
    expect(score.overtime).toBe(false);

    expect(score.byQuestion[paper()[1].id]).toEqual({
      chosen: right(1),
      correct: true,
    });
    expect(score.byQuestion[paper()[2].id]).toEqual({
      chosen: wrong(2),
      correct: false,
    });
    // Every question of the paper is in it; the ones left blank are wrong.
    expect(Object.keys(score.byQuestion)).toHaveLength(60);
    expect(score.byQuestion[paper()[9].id]).toEqual({
      chosen: null,
      correct: false,
    });

    // One attempt per ANSWERED question, and none for the forty-six blanks.
    const attempts = await repo.attemptsFor(ME, COURSE);
    expect(attempts).toHaveLength(4);
    for (const a of attempts) {
      expect(a.mode).toBe("exam");
      expect(a.sessionId).toBe(sessionId);
    }
    expect(attempts.filter((a) => a.correct)).toHaveLength(3);
  });

  it("sums the subject rows to the score, with every subject printed", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    const posted: Record<string, string> = {};
    // Every other question, answered right.
    paper().forEach((q, i) => {
      if (i % 2 === 0) posted[q.id] = q.answer;
    });
    const res = await submitExam(repo, ME, COURSE, sessionId, posted, startedMs);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const { bySubject, correct, total } = res.score;

    const subjects = loadManifest(COURSE).subjects;
    expect(bySubject).toHaveLength(subjects.length);
    expect(bySubject.map((s) => s.subject)).toEqual(
      subjects.map((_, i) => i),
    );
    expect(bySubject.reduce((n, s) => n + s.correct, 0)).toBe(correct);
    expect(bySubject.reduce((n, s) => n + s.of, 0)).toBe(total);
    // A subject with nothing on this paper is still a row.
    for (const row of bySubject) expect(row.of).toBeGreaterThanOrEqual(0);
  });

  it("marks a paper handed in past the grace period over time", async () => {
    const repo = memoryRepo();
    const under = await sit(repo);
    const onTime = await submitExam(
      repo,
      ME,
      COURSE,
      under.sessionId,
      {},
      under.startedMs + (EXAM_LIMIT_SECONDS + EXAM_GRACE_SECONDS) * 1000,
    );
    expect(onTime.ok && onTime.score.overtime).toBe(false);

    const late = await sit(repo);
    const over = await submitExam(
      repo,
      ME,
      COURSE,
      late.sessionId,
      {},
      late.startedMs + (EXAM_LIMIT_SECONDS + EXAM_GRACE_SECONDS + 1) * 1000,
    );
    expect(over.ok && over.score.overtime).toBe(true);
  });

  it("refuses a second hand-in, and writes nothing the second time", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    const first = await submitExam(
      repo,
      ME,
      COURSE,
      sessionId,
      { [paper()[0].id]: right(0) },
      startedMs,
    );
    expect(first.ok).toBe(true);

    const second = await submitExam(
      repo,
      ME,
      COURSE,
      sessionId,
      { [paper()[1].id]: right(1) },
      startedMs,
    );
    expect(second).toEqual({ ok: false, reason: "submitted" });
    expect(await repo.attemptsFor(ME, COURSE)).toHaveLength(1);
  });

  it("refuses somebody else's sitting, and says no more than that", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    const res = await submitExam(
      repo,
      SOMEBODY_ELSE,
      COURSE,
      sessionId,
      { [paper()[0].id]: right(0) },
      startedMs,
    );
    expect(res).toEqual({ ok: false, reason: "session" });
    expect(await repo.attemptsFor(SOMEBODY_ELSE, COURSE)).toHaveLength(0);
    // And the sitting it was aimed at is untouched.
    expect((await sit(repo)).sessionId).toBe(sessionId);
  });

  it("files each answer once when a failed hand-in is tried again", async () => {
    // The runner tells a reader whose close failed to press Submit again, and
    // `question_attempts` has no uniqueness on (session, question): without
    // the read this pins, the second press would double this paper's weight
    // in the misses queue, in mastery and in every chapter count.
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    let broken = true;
    const flaky: StudyRepo = {
      ...repo,
      async finishSession(userId, id, score) {
        if (broken) {
          broken = false;
          throw new Error("the close did not land");
        }
        return repo.finishSession(userId, id, score);
      },
    };
    const posted = {
      [paper()[0].id]: right(0),
      [paper()[1].id]: wrong(1),
      [paper()[2].id]: right(2),
    };

    await expect(
      submitExam(flaky, ME, COURSE, sessionId, posted, startedMs),
    ).rejects.toThrow();
    // The answers went in before the close, which is the whole reason the
    // sitting is still open and can be handed in again.
    expect(await repo.attemptsFor(ME, COURSE)).toHaveLength(3);
    expect((await repo.findSession(ME, COURSE, sessionId))?.submittedAt).toBeNull();

    const again = await submitExam(
      flaky,
      ME,
      COURSE,
      sessionId,
      posted,
      startedMs,
    );
    expect(again.ok).toBe(true);
    // One row per answered question, not two.
    const rows = await repo.attemptsFor(ME, COURSE);
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((r) => r.questionId)).size).toBe(3);
    // And the score is still the whole paper's, counting the answers that
    // were already on file.
    expect(again.ok && again.score.answered).toBe(3);
    expect(again.ok && again.score.correct).toBe(2);
    expect(
      (await repo.findSession(ME, COURSE, sessionId))?.submittedAt,
    ).not.toBeNull();
  });

  it("refuses the post that loses the race, and keeps the score that won", async () => {
    // Two posts of the same sitting, both past the read at the top. Only the
    // UPDATE can tell them apart, because only the update happens in one
    // place at one time, so its answer is the one that decides.
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    const won = { exam: 1, won: true };
    const raced: StudyRepo = {
      ...repo,
      async insertAttempts(list) {
        await repo.insertAttempts(list);
        // The other post gets home while this one is between its writes.
        await repo.finishSession(ME, sessionId, won);
      },
    };

    const res = await submitExam(
      raced,
      ME,
      COURSE,
      sessionId,
      { [paper()[0].id]: right(0) },
      startedMs,
    );
    expect(res).toEqual({ ok: false, reason: "closed" });
    // The sitting keeps the score of the post that got there first; the
    // loser's is thrown away rather than written over it.
    expect((await repo.findSession(ME, COURSE, sessionId))?.score).toEqual(won);
  });

  it("files each answer once when two hand-ins are written at the same time", async () => {
    // `alreadyFiled` is a read before a write, so two posts that are both
    // past it have both seen nothing on file and both file the paper. The
    // database is what actually stops the second copy: migration 0006's
    // partial unique index on (session_id, question_id), mirrored here by
    // `memoryRepo`. Without it this sitting ends with six rows on a paper of
    // three, and every number read off the attempts table counts it twice.
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    const posted = {
      [paper()[0].id]: right(0),
      [paper()[1].id]: wrong(1),
      [paper()[2].id]: right(2),
    };

    // Both posts do their reads before either writes. Clear `withUserLock`
    // here so this test still exercises the database's partial unique index
    // directly when two hand-ins reach `insertAttempts` at the same instant.
    const held: (() => void)[] = [];
    const paired: StudyRepo = {
      ...repo,
      withUserLock: undefined,
      async insertAttempts(list) {
        await new Promise<void>((go) => {
          held.push(go);
          if (held.length === 2) for (const release of held) release();
        });
        await repo.insertAttempts(list);
      },
    };

    const [first, second] = await Promise.all([
      submitExam(paired, ME, COURSE, sessionId, posted, startedMs),
      submitExam(paired, ME, COURSE, sessionId, posted, startedMs),
    ]);

    // Exactly one hand-in closes the sitting; both filed, and between them
    // the paper is on file once.
    expect([first.ok, second.ok].filter(Boolean)).toHaveLength(1);
    const rows = await repo.attemptsFor(ME, COURSE);
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((r) => r.questionId)).size).toBe(3);
  });

  it("refuses a run that is not an exam", async () => {
    const repo = memoryRepo();
    const id = (await repo.insertSession({
      userId: ME,
      courseId: COURSE,
      kind: "round",
      ref: "1",
    })).id;
    expect(await submitExam(repo, ME, COURSE, id, {}, Date.now())).toEqual({
      ok: false,
      reason: "kind",
    });
  });
});

describe("what the hub and the results screen read back", () => {
  it("lists every paper with its latest score and whether one is open", async () => {
    const repo = memoryRepo();
    const one = await sit(repo, ME, 1);
    await submitExam(
      repo,
      ME,
      COURSE,
      one.sessionId,
      { [paper()[0].id]: right(0) },
      one.startedMs,
    );
    await sit(repo, ME, 2);

    const rows = await examSummaries(repo, ME, COURSE);
    expect(rows.map((r) => r.n)).toEqual([1, 2, 3, 4]);
    expect(rows[0].latest?.correct).toBe(1);
    expect(rows[0].sessionId).toBe(one.sessionId);
    expect(rows[0].open).toBe(false);
    // Started, not handed in.
    expect(rows[1].latest).toBeNull();
    expect(rows[1].open).toBe(true);
    expect(rows[1].openStartedAt).toBe(
      (await repo.findOpenSession(ME, COURSE, "exam", "2"))!.startedAt.toISOString(),
    );
    expect(rows[2]).toEqual({
      n: 3,
      latest: null,
      sessionId: null,
      open: false,
      openStartedAt: null,
    });
  });

  it("skips a handed-in sitting whose score cannot be read", async () => {
    // `sessions.score` is jsonb: a row written by an older build, or by hand,
    // must not reach a screen that will then read `.bySubject.length` off
    // undefined. An unreadable score reads as no score at all — and an older
    // sitting with a good one is still the paper's latest.
    const repo = memoryRepo();
    const good = await sit(repo);
    await submitExam(
      repo,
      ME,
      COURSE,
      good.sessionId,
      { [paper()[0].id]: right(0) },
      good.startedMs,
    );
    const junk = await sit(repo);
    await repo.finishSession(ME, junk.sessionId, { nonsense: true });

    const rows = await examSummaries(repo, ME, COURSE);
    expect(rows[0].sessionId).toBe(good.sessionId);
    expect(rows[0].latest?.correct).toBe(1);
    expect(rows[0].open).toBe(false);
    // And read directly, the junk sitting has nothing to show.
    expect(await examResult(repo, ME, COURSE, junk.sessionId)).toBeNull();
  });

  it("reads one sitting back, and nobody else's", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    expect(await examResult(repo, ME, COURSE, sessionId)).toBeNull();
    await submitExam(repo, ME, COURSE, sessionId, {}, startedMs);
    expect((await examResult(repo, ME, COURSE, sessionId))?.exam).toBe(1);
    expect(
      await examResult(repo, SOMEBODY_ELSE, COURSE, sessionId),
    ).toBeNull();
  });
});


/**
 * F3-10 and F3-11 in the October audit: looking at a paper starts nothing, a
 * sitting whose time ran out while nobody was watching is not handed in on
 * arrival, and the reader decides — hand it in as it stands, or discard it.
 */
describe("the clock starts on the button, not on the visit", () => {
  /** Just past the clock and the grace, the line `submitExam` calls over time. */
  const late = (startedMs: number) =>
    startedMs + (EXAM_LIMIT_SECONDS + EXAM_GRACE_SECONDS + 1) * 1000;

  it("writes no sitting when the paper is only looked at", async () => {
    const repo = memoryRepo();
    let writes = 0;
    const counted: StudyRepo = {
      ...repo,
      async insertSession(row) {
        writes++;
        return repo.insertSession(row);
      },
    };
    // Three visits: a tap, a reload, and a second tab.
    for (let i = 0; i < 3; i++)
      expect(await examSitting(counted, ME, COURSE, 1, Date.now())).toEqual({
        state: "none",
      });
    expect(writes).toBe(0);
    expect(await repo.listSessions(ME, COURSE, "exam")).toHaveLength(0);
    // And the hub says not started, not in progress.
    const rows = await examSummaries(repo, ME, COURSE);
    expect(rows[0]).toMatchObject({ open: false, openStartedAt: null });
  });

  it("opens one sitting on Start, and a second press picks the same one up", async () => {
    const repo = memoryRepo();
    const first = await startExam(repo, ME, COURSE, 1);
    const again = await startExam(repo, ME, COURSE, 1);
    expect(again.sessionId).toBe(first.sessionId);
    expect(await repo.listSessions(ME, COURSE, "exam")).toHaveLength(1);

    const seen = await examSitting(repo, ME, COURSE, 1, Date.now());
    expect(seen).toEqual({
      state: "open",
      sessionId: first.sessionId,
      startedAt: first.startedAt,
      draft: {},
    });
  });

  it("hands the runner the saved draft while the sitting is on the clock", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    await saveExamDraft(repo, ME, COURSE, sessionId, { [paper()[0].id]: "A" });
    // At the clock plus the grace exactly, it is still the runner's: the
    // runner hands it in by itself at 0:00, on time.
    const edge = startedMs + (EXAM_LIMIT_SECONDS + EXAM_GRACE_SECONDS) * 1000;
    const seen = await examSitting(repo, ME, COURSE, 1, edge);
    expect(seen.state).toBe("open");
    expect(seen.state === "open" && seen.draft).toEqual({ [paper()[0].id]: "A" });
  });

  it("calls a sitting run out one second past the clock and the grace", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    await saveExamDraft(repo, ME, COURSE, sessionId, {
      [paper()[0].id]: "A",
      [paper()[1].id]: "B",
    });
    const seen = await examSitting(repo, ME, COURSE, 1, late(startedMs));
    expect(seen).toEqual({
      state: "expired",
      sessionId,
      startedAt: new Date(startedMs).toISOString(),
      answered: 2,
    });
    // Seeing it wrote nothing: it is still open, and still ungraded.
    const row = await repo.findSession(ME, COURSE, sessionId);
    expect(row?.submittedAt).toBeNull();
    expect(await repo.attemptsFor(ME, COURSE)).toHaveLength(0);

    expect(timeRanOut(new Date(startedMs), late(startedMs))).toBe(true);
    expect(timeRanOut(new Date(startedMs), late(startedMs) - 1000)).toBe(false);
  });

  it("does not start a new clock over a sitting that ran out", async () => {
    const repo = memoryRepo();
    const { sessionId } = await sit(repo);
    // A second Start (a form posted from an old tab) hands back the old row;
    // the page then shows it as run out, and the reader decides.
    expect((await startExam(repo, ME, COURSE, 1)).sessionId).toBe(sessionId);
    expect(await repo.listSessions(ME, COURSE, "exam")).toHaveLength(1);
  });

  it("grades the saved draft of a run-out sitting, over time, when it is handed in", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    await saveExamDraft(repo, ME, COURSE, sessionId, {
      [paper()[0].id]: right(0),
      [paper()[1].id]: wrong(1),
    });
    // "Hand it in" posts nothing but the sitting: the draft is the paper.
    const res = await submitExam(repo, ME, COURSE, sessionId, {}, late(startedMs));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.score.answered).toBe(2);
    expect(res.score.correct).toBe(1);
    expect(res.score.overtime).toBe(true);
    expect(await repo.attemptsFor(ME, COURSE)).toHaveLength(2);
    // And it is the paper's score now, on the hub and the results screen.
    const rows = await examSummaries(repo, ME, COURSE);
    expect(rows[0].sessionId).toBe(sessionId);
    expect(rows[0].latest?.overtime).toBe(true);
    expect((await examResult(repo, ME, COURSE, sessionId))?.correct).toBe(1);
  });

  it("discards a run-out sitting: closed, kept, and counted nowhere", async () => {
    const repo = memoryRepo();
    // An earlier paper, graded: the score a discard must not disturb.
    const good = await sit(repo);
    await submitExam(
      repo,
      ME,
      COURSE,
      good.sessionId,
      { [paper()[0].id]: right(0) },
      good.startedMs,
    );
    const { sessionId, startedMs } = await sit(repo);
    await saveExamDraft(repo, ME, COURSE, sessionId, {
      [paper()[0].id]: wrong(0),
      [paper()[1].id]: wrong(1),
    });

    expect(await discardExam(repo, ME, COURSE, 1, sessionId, late(startedMs))).toEqual({
      ok: true,
    });

    // Closed, not deleted: the row is still there, with no score in it.
    const row = await repo.findSession(ME, COURSE, sessionId);
    expect(row?.submittedAt).not.toBeNull();
    expect(isDiscarded(row?.score)).toBe(true);
    expect(asExamScore(row?.score)).toBeNull();
    expect(row?.score).toEqual(DISCARDED_SCORE);
    // Nothing filed: only the earlier paper's one answer is on file.
    expect(await repo.attemptsFor(ME, COURSE)).toHaveLength(1);

    // Not open, and not the paper's score, on the hub...
    const rows = await examSummaries(repo, ME, COURSE);
    expect(rows[0]).toMatchObject({
      open: false,
      openStartedAt: null,
      sessionId: good.sessionId,
    });
    expect(rows[0].latest?.correct).toBe(1);
    // ...on the results screen, by its own id...
    expect(await examResult(repo, ME, COURSE, sessionId)).toBeNull();
    // ...on the paper's own page, which offers a fresh start...
    expect(await examSitting(repo, ME, COURSE, 1, late(startedMs))).toEqual({
      state: "none",
    });
    // ...and on Progress, which counts one paper sat, the graded one.
    const progress = await progressSummary(
      {
        repo,
        tz: "UTC",
        examDate: null,
        plan: getPlan(COURSE, "self-paced")!,
      },
      ME,
      COURSE,
      "2026-10-07",
    );
    expect(progress.exams.sat).toBe(1);
    expect(progress.exams.best).toBe(1);
  });

  it("leaves a discarded paper with no score at all when it was the only sitting", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    await discardExam(repo, ME, COURSE, 1, sessionId, late(startedMs));
    expect((await examSummaries(repo, ME, COURSE))[0]).toEqual({
      n: 1,
      latest: null,
      sessionId: null,
      open: false,
      openStartedAt: null,
    });
  });

  it("opens a new sitting on the next Start after a discard", async () => {
    const repo = memoryRepo();
    const old = await sit(repo);
    await saveExamDraft(repo, ME, COURSE, old.sessionId, { [paper()[0].id]: "A" });
    await discardExam(repo, ME, COURSE, 1, old.sessionId, late(old.startedMs));

    const fresh = await startExam(repo, ME, COURSE, 1);
    expect(fresh.sessionId).not.toBe(old.sessionId);
    // A clean paper: the old draft does not ride into the new sitting.
    expect(fresh.draft).toEqual({});
    expect(await repo.listSessions(ME, COURSE, "exam")).toHaveLength(2);
    const seen = await examSitting(repo, ME, COURSE, 1, Date.now());
    expect(seen.state === "open" && seen.sessionId).toBe(fresh.sessionId);
  });

  it("refuses to discard a sitting still on the clock, or anybody else's", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    expect(
      await discardExam(repo, ME, COURSE, 1, sessionId, startedMs + 60_000),
    ).toEqual({ ok: false, reason: "time" });
    expect(
      await discardExam(repo, SOMEBODY_ELSE, COURSE, 1, sessionId, late(startedMs)),
    ).toEqual({ ok: false, reason: "session" });
    // Untouched by either.
    expect((await repo.findSession(ME, COURSE, sessionId))?.submittedAt).toBeNull();

    const round = (await repo.insertSession({
      userId: ME,
      courseId: COURSE,
      kind: "round",
      ref: "1",
    })).id;
    expect(await discardExam(repo, ME, COURSE, 1, round, late(startedMs))).toEqual({
      ok: false,
      reason: "kind",
    });
  });

  it("does not discard a paper already handed in, or hand in one discarded", async () => {
    const repo = memoryRepo();
    const handed = await sit(repo);
    await submitExam(repo, ME, COURSE, handed.sessionId, {}, late(handed.startedMs));
    // The score stays; a discard after it is refused.
    expect(
      await discardExam(repo, ME, COURSE, 1, handed.sessionId, late(handed.startedMs)),
    ).toEqual({ ok: false, reason: "submitted" });
    expect(await examResult(repo, ME, COURSE, handed.sessionId)).not.toBeNull();

    const thrown = await sit(repo);
    await discardExam(repo, ME, COURSE, 1, thrown.sessionId, late(thrown.startedMs));
    // The already-handed-in answer the runner turns into "go to the results".
    expect(
      await submitExam(repo, ME, COURSE, thrown.sessionId, {}, late(thrown.startedMs)),
    ).toEqual({ ok: false, reason: "submitted" });
    expect(await repo.attemptsFor(ME, COURSE)).toHaveLength(0);
  });

  it("refuses the discard that loses a race with a hand-in", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    // The hand-in gets home between the discard's read and its write.
    const raced: StudyRepo = {
      ...repo,
      async findSession(userId, courseId, id) {
        const row = await repo.findSession(userId, courseId, id);
        await submitExam(repo, ME, COURSE, sessionId, {}, late(startedMs));
        return row;
      },
    };
    const res = await discardExam(raced, ME, COURSE, 1, sessionId, late(startedMs));
    expect(res.ok).toBe(false);
    // The graded score stands; the discard wrote nothing over it.
    expect(await examResult(repo, ME, COURSE, sessionId)).not.toBeNull();
  });

  // Check round 1, finding 1: a scoreless sitting must never leave answers
  // on file. Two ways it could, and one test each.
  it("refuses to discard a sitting whose answers were filed by a hand-in that did not close", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    await saveExamDraft(repo, ME, COURSE, sessionId, {
      [paper()[0].id]: right(0),
      [paper()[1].id]: wrong(1),
    });
    // "Hand it in": the answers go in, then the close fails.
    let broken = true;
    const flaky: StudyRepo = {
      ...repo,
      async finishSession(userId, id, score) {
        if (broken) {
          broken = false;
          throw new Error("the close did not land");
        }
        return repo.finishSession(userId, id, score);
      },
    };
    await expect(
      handInSitting(flaky, ME, COURSE, 1, sessionId, late(startedMs)),
    ).rejects.toThrow();
    expect(await repo.attemptsFor(ME, COURSE)).toHaveLength(2);

    // Discard is refused: those two answers would be left with no score.
    expect(await discardExam(repo, ME, COURSE, 1, sessionId, late(startedMs))).toEqual({
      ok: false,
      reason: "filed",
    });
    expect((await repo.findSession(ME, COURSE, sessionId))?.submittedAt).toBeNull();

    // "Hand it in" again finishes it, and files nothing twice.
    const again = await handInSitting(repo, ME, COURSE, 1, sessionId, late(startedMs));
    expect(again.ok && again.score.answered).toBe(2);
    expect(again.ok && again.score.overtime).toBe(true);
    expect(await repo.attemptsFor(ME, COURSE)).toHaveLength(2);
  });

  it("takes the row back when a discard closes it between a hand-in's filing and its close", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    await saveExamDraft(repo, ME, COURSE, sessionId, {
      [paper()[0].id]: right(0),
    });
    // The discard read the row before these answers went in (so it saw
    // nothing filed), and its close lands right after them.
    const raced: StudyRepo = {
      ...repo,
      async insertAttempts(list) {
        await repo.insertAttempts(list);
        await repo.finishSession(ME, sessionId, DISCARDED_SCORE);
      },
    };
    const res = await submitExam(raced, ME, COURSE, sessionId, {}, late(startedMs));
    expect(res.ok).toBe(true);
    // The sitting has the hand-in's score, so its answer on file has one too.
    const row = await repo.findSession(ME, COURSE, sessionId);
    expect(isDiscarded(row?.score)).toBe(false);
    expect((await examResult(repo, ME, COURSE, sessionId))?.correct).toBe(1);
    expect(await repo.attemptsFor(ME, COURSE)).toHaveLength(1);
    expect((await examSummaries(repo, ME, COURSE))[0].sessionId).toBe(sessionId);
  });

  it("never claims back a sitting that was really graded", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    await submitExam(repo, ME, COURSE, sessionId, {}, startedMs);
    expect(await repo.claimDiscarded(ME, sessionId, { exam: 1 })).toBe(false);
    expect(asExamScore((await repo.findSession(ME, COURSE, sessionId))?.score)).not.toBeNull();
  });

  // Finding 2: a stale "Hand it in" after a discard says so, and the results
  // page can tell a discarded sitting from one never handed in.
  it("says a sitting was discarded rather than handing it in or calling it submitted", async () => {
    const repo = memoryRepo();
    const { sessionId, startedMs } = await sit(repo);
    expect(await discardedSitting(repo, ME, COURSE, 1, sessionId)).toBe(false);
    await discardExam(repo, ME, COURSE, 1, sessionId, late(startedMs));
    expect(await handInSitting(repo, ME, COURSE, 1, sessionId, late(startedMs))).toEqual({
      ok: false,
      reason: "discarded",
    });
    expect(await discardedSitting(repo, ME, COURSE, 1, sessionId)).toBe(true);
    // Not for another paper's page, and not for anybody else.
    expect(await discardedSitting(repo, ME, COURSE, 2, sessionId)).toBe(false);
    expect(await discardedSitting(repo, SOMEBODY_ELSE, COURSE, 1, sessionId)).toBe(false);
  });

  // Finding 9: the posted paper and the posted sitting have to agree.
  it("refuses a hand-in or a discard that names another paper's sitting", async () => {
    const repo = memoryRepo();
    const two = await sit(repo, ME, 2);
    expect(await handInSitting(repo, ME, COURSE, 1, two.sessionId, late(two.startedMs))).toEqual({
      ok: false,
      reason: "paper",
    });
    expect(await discardExam(repo, ME, COURSE, 1, two.sessionId, late(two.startedMs))).toEqual({
      ok: false,
      reason: "paper",
    });
    // Untouched by either.
    expect((await repo.findSession(ME, COURSE, two.sessionId))?.submittedAt).toBeNull();
    // Named with its own paper, it goes in.
    const res = await handInSitting(repo, ME, COURSE, 2, two.sessionId, late(two.startedMs));
    expect(res.ok).toBe(true);
  });

  it("counts the minutes left the way a reader reads a clock", () => {
    const start = new Date("2026-10-07T10:00:00Z");
    expect(minutesLeft(start, start.getTime())).toBe(120);
    expect(minutesLeft(start, start.getTime() + 30_000)).toBe(120);
    expect(minutesLeft(start, start.getTime() + 119 * 60_000 + 1)).toBe(1);
    expect(minutesLeft(start, start.getTime() + 120 * 60_000)).toBe(0);
    expect(minutesLeft(start, start.getTime() + 500 * 60_000)).toBe(0);
  });

  it("gives the hub the open sitting's start, so it can tell the two kinds apart", async () => {
    const repo = memoryRepo();
    const { startedAt } = await sit(repo);
    const rows = await examSummaries(repo, ME, COURSE);
    expect(rows[0]).toMatchObject({ open: true, openStartedAt: startedAt });
  });
});

describe("asExamScore", () => {
  const good = {
    exam: 1,
    total: 50,
    answered: 3,
    correct: 2,
    bySubject: [{ subject: 0, correct: 1, of: 4 }],
    elapsedSeconds: 120,
    overtime: false,
    byQuestion: { "sim1-01": { chosen: "A", correct: true } },
  };

  it("takes a row every screen can print", () => {
    expect(asExamScore(good)).toBe(good);
  });

  it("refuses anything a screen would then read a field off undefined", () => {
    for (const bad of [
      null,
      undefined,
      "score",
      42,
      {},
      { ...good, exam: "1" },
      { ...good, total: null },
      { ...good, answered: undefined },
      { ...good, correct: "two" },
      { ...good, elapsedSeconds: "120" },
      { ...good, overtime: "no" },
      { ...good, bySubject: null },
      { ...good, bySubject: [{ subject: 0, correct: 1 }] },
      { ...good, bySubject: [null] },
      { ...good, byQuestion: undefined },
      { ...good, byQuestion: "none" },
    ])
      expect(asExamScore(bad)).toBeNull();
  });
});
