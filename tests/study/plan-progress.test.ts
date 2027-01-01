/**
 * The rows of a plan day, over `memoryRepo()` and the real course files.
 *
 * The plan is the real 7-day plan out of `products/schedules.md` — the words
 * on a row are the schedules' own words, so a fixture plan would only test
 * the fixture. The rows in the database are an array in memory, so "a round
 * that was finished" and "a product row that was ticked" are two lines of
 * setup rather than a database.
 */

import { describe, it, expect } from "vitest";
import { memoryRepo, type StudyRepo } from "@/lib/study/repo";
import { DISCARDED_SCORE } from "@/lib/study/exams";
import { getPlan, type Plan } from "@/lib/content/plans";
import { getRound } from "@/lib/content/practice";
import { getScreenIds, chapterEndIdsByChapter } from "@/lib/content/loaders";
import { getCards } from "@/lib/content/practice";
import {
  chapterRun,
  plainRows,
  rowStates,
  selfPacedHeadline,
  streakDays,
  type RowState,
} from "@/lib/study/plan-progress";

const U = "11111111-1111-4111-8111-111111111111";
const C = "mpre";
const TODAY = "2026-09-16";

const SEVEN = getPlan(C, "7-day")!;
const SELF = getPlan(C, "self-paced")!;

const deps = (repo: StudyRepo) => ({ repo, today: TODAY });

/** Run one round to the end and hand it in, the way the runner does. */
async function finishRound(repo: StudyRepo, n: number) {
  const id = (await repo.insertSession({
    userId: U,
    courseId: C,
    kind: "round",
    ref: String(n),
  })).id;
  for (const q of getRound(C, n)) {
    await repo.insertAttempt({
      userId: U,
      courseId: C,
      questionId: q.id,
      chosen: q.answer,
      correct: true,
      mode: "round",
      sessionId: id,
    });
  }
  await repo.finishSession(U, id, { answered: 1, correct: 1, total: 1 });
  return id;
}

/** Just the fields a row assertion is about. */
const shape = (r: RowState) => ({
  row: r.row,
  title: r.title,
  meta: r.meta,
  href: r.href,
  done: r.done,
  source: r.source,
});

describe("chapterRun", () => {
  it("puts the schedules' own ranges back, in the order written", () => {
    expect(chapterRun([10, 13, 14, 15, 11, 12, 16, 17])).toBe(
      "10, 13–15, 11–12, 16–17",
    );
    expect(chapterRun([1, 2, 3, 4, 5, 6, 7, 8, 9])).toBe("1–9");
    expect(chapterRun([20])).toBe("20");
    expect(chapterRun([])).toBe("");
  });
});

describe("rowStates on the 7-day plan", () => {
  it("prints day 2 the way the schedules print it", async () => {
    const rows = await rowStates(deps(memoryRepo()), U, C, SEVEN, 2);
    expect(rows.map(shape)).toEqual([
      {
        row: 0,
        title: "Read Ch 10, 13–15, 11–12, 16–17",
        meta: "96 min",
        href: "/mpre/chapters/10",
        done: false,
        source: "none",
      },
      {
        row: 1,
        title: "Chapter-end questions, ch 10–17",
        meta: "80 q",
        href: "/mpre/chapters/10",
        done: false,
        source: "none",
      },
      {
        row: 2,
        title: "Cards, ch 1–9",
        meta: "150 cards",
        href: "/mpre/practice/cards/ch-1",
        done: false,
        source: "none",
      },
    ]);
  });

  it("marks day 4 row 1 derived done from a finished round 1, and nothing else", async () => {
    const repo = memoryRepo();
    await finishRound(repo, 1);
    const rows = await rowStates(deps(repo), U, C, SEVEN, 4);

    expect(rows.map((r) => r.title)).toEqual([
      "Round 1 · Confidentiality and privilege",
      "Round 2 · Conflicts I",
      "Round 6 · Litigation, first half",
      "Cards, ch 18–20",
    ]);
    expect(rows.map((r) => r.source)).toEqual(["derived", "none", "none", "none"]);
    expect(rows.map((r) => r.done)).toEqual([true, false, false, false]);
    expect(rows[0].href).toBe("/mpre/practice/rounds/1");
    expect(rows[2].meta).toBe("26 q");
  });

  it("does not call a round done off another reader's run", async () => {
    const repo = memoryRepo();
    const id = (await repo.insertSession({
      userId: "22222222-2222-4222-8222-222222222222",
      courseId: C,
      kind: "round",
      ref: "1",
    })).id;
    await repo.finishSession("22222222-2222-4222-8222-222222222222", id, null);
    const rows = await rowStates(deps(repo), U, C, SEVEN, 4);
    expect(rows[0].done).toBe(false);
  });

  it("calls a first half done at its own count, without the round being over", async () => {
    const repo = memoryRepo();
    const id = (await repo.insertSession({
      userId: U,
      courseId: C,
      kind: "round",
      ref: "6",
    })).id;
    // Day 4's third row is the first 26 of round 6; the round itself is 51.
    for (const q of getRound(C, 6).slice(0, 26)) {
      await repo.insertAttempt({
        userId: U,
        courseId: C,
        questionId: q.id,
        chosen: q.answer,
        correct: true,
        mode: "round",
        sessionId: id,
      });
    }
    const day4 = await rowStates(deps(repo), U, C, SEVEN, 4);
    expect(day4[2].done).toBe(true);
    expect(day4[2].source).toBe("derived");

    // Day 5 opens with the second half, and that is not done at 26.
    const day5 = await rowStates(deps(repo), U, C, SEVEN, 5);
    expect(day5[0].title).toBe("Round 6 · Litigation, second half");
    expect(day5[0].done).toBe(false);
  });

  it("takes a tick on the rows that leave nothing to read", async () => {
    const repo = memoryRepo();
    // Day 1 row 2 is "Exam strategy, first read".
    const before = await rowStates(deps(repo), U, C, SEVEN, 1);
    expect(shape(before[2])).toEqual({
      row: 2,
      title: "Exam strategy, first read",
      meta: "25 min",
      href: "/mpre/strategy",
      done: false,
      source: "none",
    });

    await repo.tickRow(U, C, "7-day", 1, 2);
    const after = await rowStates(deps(repo), U, C, SEVEN, 1);
    expect(after[2].done).toBe(true);
    expect(after[2].source).toBe("ticked");
    // A tick on one day's row is not a tick on another day's.
    expect((await rowStates(deps(repo), U, C, SEVEN, 2))[2].done).toBe(false);
  });

  it("derives a read row from every section of every chapter being read", async () => {
    const repo = memoryRepo();
    for (const no of [18, 19, 20, 21, 22, 23, 24])
      for (const id of getScreenIds(C, no)) await repo.markRead(U, C, no, id);
    const rows = await rowStates(deps(repo), U, C, SEVEN, 3);
    expect(rows[0].title).toBe("Read Ch 18–24");
    expect(rows[0].done).toBe(true);
    expect(rows[0].source).toBe("derived");
    // The chapter-end set on the same chapters is a different question.
    expect(rows[1].done).toBe(false);
  });

  it("derives a chapter-end row from every one of its questions being answered", async () => {
    const repo = memoryRepo();
    const ids = chapterEndIdsByChapter(C);
    for (const no of [18, 19, 20, 21, 22, 23, 24])
      for (const id of ids.get(no) ?? [])
        await repo.insertAttempt({
          userId: U,
          courseId: C,
          questionId: id,
          chosen: "A",
          correct: false,
          mode: "inline",
        });
    const rows = await rowStates(deps(repo), U, C, SEVEN, 3);
    expect(rows[1].title).toBe("Chapter-end questions, ch 18–24");
    expect(rows[1].done).toBe(true);
  });

  it("derives a cards row from every card of its chapters being reviewed", async () => {
    const repo = memoryRepo();
    for (const no of [18, 19, 20])
      for (const card of getCards(C, no))
        await repo.upsertCardReview(
          U,
          C,
          card.id,
          3,
          {
            due: 0,
            stability: 1,
            difficulty: 5,
            reps: 1,
            lapses: 0,
            last: null,
          },
          "2026-09-20",
        );
    const rows = await rowStates(deps(repo), U, C, SEVEN, 4);
    expect(rows[3].title).toBe("Cards, ch 18–20");
    expect(rows[3].done).toBe(true);
  });

  it("names the exam and its explanations, and derives only the exam", async () => {
    const repo = memoryRepo();
    const rows = await rowStates(deps(repo), U, C, SEVEN, 5);
    expect(shape(rows[2])).toEqual({
      row: 2,
      title: "Practice exam 1",
      meta: "60 q · 120 min",
      href: "/mpre/exams/1",
      done: false,
      source: "none",
    });
    expect(shape(rows[3])).toEqual({
      row: 3,
      title: "Practice exam 1 explanations",
      meta: "60 min",
      href: "/mpre/exams/1/results",
      done: false,
      source: "none",
    });

    const id = (await repo.insertSession({
      userId: U,
      courseId: C,
      kind: "exam",
      ref: "1",
    })).id;
    // An exam that was opened and not handed in is not an exam that was sat.
    expect((await rowStates(deps(repo), U, C, SEVEN, 5))[2].done).toBe(false);
    await repo.finishSession(U, id, { answered: 50, correct: 40, total: 50 });
    expect((await rowStates(deps(repo), U, C, SEVEN, 5))[2].done).toBe(true);
  });

  // F3-10 in the October audit: a sitting whose time ran out can be thrown
  // away instead of handed in. The row is closed, so `submitted_at` is set —
  // but nothing was graded, and the plan's exam row must not count it as sat.
  it("does not count a discarded sitting as the exam done", async () => {
    const repo = memoryRepo();
    const id = (await repo.insertSession({
      userId: U,
      courseId: C,
      kind: "exam",
      ref: "1",
    })).id;
    await repo.finishSession(U, id, DISCARDED_SCORE);
    expect((await rowStates(deps(repo), U, C, SEVEN, 5))[2].done).toBe(false);
  });

  // The ruling: the NEWEST run of a round is the one that counts, open or
  // finished. "Start again" leaves the run it restarted on file beside the
  // new one, and a reader who has started the round over is on question one
  // of it — a row that stayed ticked from the run before would be telling
  // them they had already done the thing they are in the middle of doing.
  it("is not done once the round has been started again, however the last one went", async () => {
    const repo = memoryRepo();
    await finishRound(repo, 1);
    expect((await rowStates(deps(repo), U, C, SEVEN, 4))[0].done).toBe(true);
    // Start again: a second run of the same ref, with nothing answered in it.
    await repo.insertSession({ userId: U, courseId: C, kind: "round", ref: "1" });
    const rows = await rowStates(deps(repo), U, C, SEVEN, 4);
    expect(rows[0].done).toBe(false);
    expect(rows[0].source).toBe("none");
  });

  it("derives a second half from an open run that reached the end of the round", async () => {
    const repo = memoryRepo();
    const id = (await repo.insertSession({
      userId: U,
      courseId: C,
      kind: "round",
      ref: "6",
    })).id;
    // Every question of round 6 answered, and the run never handed in: the
    // reader did the work, they just closed the tab on the last card.
    for (const q of getRound(C, 6)) {
      await repo.insertAttempt({
        userId: U,
        courseId: C,
        questionId: q.id,
        chosen: q.answer,
        correct: true,
        mode: "round",
        sessionId: id,
      });
    }
    const day5 = await rowStates(deps(repo), U, C, SEVEN, 5);
    expect(day5[0].title).toBe("Round 6 · Litigation, second half");
    expect(day5[0].done).toBe(true);
    expect(day5[0].source).toBe("derived");
  });

  it("has nothing to show for a day the plan does not have", async () => {
    expect(await rowStates(deps(memoryRepo()), U, C, SEVEN, 8)).toEqual([]);
    expect(await rowStates(deps(memoryRepo()), U, C, SEVEN, 0)).toEqual([]);
  });
});

describe("plainRows", () => {
  it("prints the day from the schedules with nothing derived and nothing ticked", async () => {
    const plain = plainRows(C, SEVEN, 4);
    const real = await rowStates(deps(memoryRepo()), U, C, SEVEN, 4);
    // The same rows the database path prints for a reader who has done
    // nothing — which is the point: a failed read costs the ticks, not the day.
    expect(plain).toEqual(real);
    expect(plain.every((r) => !r.done && r.source === "none")).toBe(true);
  });

  it("is empty for a day the plan does not have, and for self-paced", () => {
    expect(plainRows(C, SEVEN, 9)).toEqual([]);
    expect(plainRows(C, SELF, 1)).toEqual([]);
  });

  /**
   * A product row whose `part` the schedules did not give.
   *
   * The parser leaves `part` null wherever the cell has no phrase after the
   * comma, and a title built by interpolating it prints "Exam strategy,
   * null" on the reader's day — a row that looks like a bug because it is
   * one. The comma belongs to the phrase, not to the name.
   */
  it("names a product with no part without trailing a null", () => {
    const plan: Plan = {
      ...SEVEN,
      days: [
        {
          day: 1,
          minutes: 45,
          blocks: [
            { kind: "product", product: "strategy", part: null, minutes: 25 },
            { kind: "product", product: "review-sheet", part: null, minutes: 10 },
            { kind: "product", product: "one-sheet", part: null, minutes: 10 },
          ],
        },
      ],
    };
    expect(plainRows(C, plan, 1).map((r) => r.title)).toEqual([
      "Exam strategy",
      "Review sheet",
      "One-sheet",
    ]);
  });

  /** And the phrase is still printed where the schedules do give one. */
  it("keeps the part when there is one", () => {
    const plan: Plan = {
      ...SEVEN,
      days: [
        {
          day: 1,
          minutes: 25,
          blocks: [
            { kind: "product", product: "strategy", part: "first read", minutes: 25 },
          ],
        },
      ],
    };
    expect(plainRows(C, plan, 1)[0].title).toBe("Exam strategy, first read");
  });
});

describe("rowStates when the database will not answer", () => {
  /** Every read fails, the way a dropped connection makes them. */
  function brokenRepo(): StudyRepo {
    const fail = async () => {
      throw new Error("connection terminated unexpectedly");
    };
    return {
      ...memoryRepo(),
      attemptsFor: fail,
      listSessions: fail,
      tickedRows: fail,
      sectionsRead: fail,
      cardStates: fail,
    } as unknown as StudyRepo;
  }

  it("throws, so the page can print the schedules' own rows instead", async () => {
    await expect(rowStates(deps(brokenRepo()), U, C, SEVEN, 4)).rejects.toThrow();
    // And what the page falls back to is the day, in full, unticked.
    expect(plainRows(C, SEVEN, 4).map((r) => r.title)).toEqual([
      "Round 1 · Confidentiality and privilege",
      "Round 2 · Conflicts I",
      "Round 6 · Litigation, first half",
      "Cards, ch 18–20",
    ]);
  });
});

describe("rowStates on self-paced", () => {
  it("offers the next unread chapter, and nothing else with nothing due", async () => {
    const rows = await rowStates(deps(memoryRepo()), U, C, SELF, 0);
    expect(rows.map(shape)).toEqual([
      {
        row: 0,
        title: "Read Ch 1",
        meta: `${getScreenIds(C, 1).length} sections left`,
        // The first section of it, not the chapter's own page: `Start` on a
        // chapter nobody has opened starts at the beginning of it.
        href: `/mpre/chapters/1/${getScreenIds(C, 1)[0]}`,
        done: false,
        source: "none",
      },
    ]);
  });

  it("resumes at the first section of the chapter that is still unread", async () => {
    const repo = memoryRepo();
    const ids = getScreenIds(C, 1);
    await repo.markRead(U, C, 1, ids[0]);
    await repo.markRead(U, C, 1, ids[1]);
    const rows = await rowStates(deps(repo), U, C, SELF, 0);
    expect(rows[0].href).toBe(`/mpre/chapters/1/${ids[2]}`);
    expect(rows[0].chapter).toBe(1);
  });

  it("moves to the next chapter that is not finished", async () => {
    const repo = memoryRepo();
    for (const id of getScreenIds(C, 1)) await repo.markRead(U, C, 1, id);
    const rows = await rowStates(deps(repo), U, C, SELF, 0);
    expect(rows[0].title).toBe("Read Ch 2");
    expect(rows[0].href).toBe(`/mpre/chapters/2/${getScreenIds(C, 2)[0]}`);
  });

  it("adds the cards owed today and the misses, each only when there are some", async () => {
    const repo = memoryRepo();
    const card = getCards(C)[0];
    await repo.upsertCardReview(
      U,
      C,
      card.id,
      1,
      { due: 0, stability: 1, difficulty: 5, reps: 1, lapses: 1, last: null },
      "2026-09-14",
    );
    await repo.insertAttempt({
      userId: U,
      courseId: C,
      questionId: "ch01-e01",
      chosen: "A",
      correct: false,
      mode: "inline",
    });
    const rows = await rowStates(deps(repo), U, C, SELF, 0);
    expect(rows.map((r) => [r.row, r.title, r.meta, r.href])).toEqual([
      [0, "Read Ch 1", rows[0].meta, `/mpre/chapters/1/${getScreenIds(C, 1)[0]}`],
      [1, "Cards due today", "1 card", "/mpre/practice/cards/due"],
      [2, "Misses", "1 question", "/mpre/practice/misses"],
    ]);
  });

  /**
   * The Misses row counts what the misses page will list, not every question
   * whose latest answer is wrong. The row is a link to that page; a count the
   * reader cannot act on is not a count of anything they can do. Today said 22
   * over a page that listed 18 until `practiceMisses` was the number both read.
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

    const rows = await rowStates(deps(repo), U, C, SELF, 0);
    const misses = rows.find((r) => r.title === "Misses");
    expect(misses?.meta).toBe("1 question");
  });

  it("gives every row a verb, and the finished one none", async () => {
    const repo = memoryRepo();
    const card = getCards(C)[0];
    await repo.upsertCardReview(
      U,
      C,
      card.id,
      1,
      { due: 0, stability: 1, difficulty: 5, reps: 1, lapses: 1, last: null },
      "2026-09-14",
    );
    await repo.insertAttempt({
      userId: U,
      courseId: C,
      questionId: "ch01-e01",
      chosen: "A",
      correct: false,
      mode: "inline",
    });
    const rows = await rowStates(deps(repo), U, C, SELF, 0);
    expect(rows.map((r) => r.verb)).toEqual(["Start", "Review", "Fix"]);
  });

  it("says so when every chapter is read, with nowhere to go", async () => {
    const repo = memoryRepo();
    for (let no = 1; no <= 24; no++)
      for (const id of getScreenIds(C, no)) await repo.markRead(U, C, no, id);
    const rows = await rowStates(deps(repo), U, C, SELF, 0);
    expect(shape(rows[0])).toEqual({
      row: 0,
      title: "Every chapter read",
      meta: "24 chapters",
      href: "",
      done: true,
      source: "derived",
    });
    // Nothing to press on a row about work that is behind the reader.
    expect(rows[0].verb).toBeUndefined();
    expect(rows[0].chapter).toBeUndefined();
  });
});

describe("selfPacedHeadline", () => {
  it("names the chapter the reader is on", async () => {
    const repo = memoryRepo();
    for (const id of getScreenIds(C, 1)) await repo.markRead(U, C, 1, id);
    const rows = await rowStates(deps(repo), U, C, SELF, 0);
    expect(selfPacedHeadline(rows)).toBe("Chapter 2 next.");
  });

  it("says so once there is no chapter left", async () => {
    const repo = memoryRepo();
    for (let no = 1; no <= 24; no++)
      for (const id of getScreenIds(C, no)) await repo.markRead(U, C, no, id);
    const rows = await rowStates(deps(repo), U, C, SELF, 0);
    expect(selfPacedHeadline(rows)).toBe("Every chapter read.");
  });

  it("invents no chapter when the rows could not be read", () => {
    // The page prints the line under the heading that says why there are no
    // rows; the heading itself goes back to naming the plan.
    expect(selfPacedHeadline([])).toBe("Self-paced.");
  });
});

describe("streakDays", () => {
  const TZ = "UTC";
  /** An attempt stamped at noon on a given day. */
  const at = (d: string) => new Date(`${d}T12:00:00.000Z`);

  async function answer(repo: StudyRepo, day: string) {
    await repo.insertAttempt({
      userId: U,
      courseId: C,
      questionId: "ch01-e01",
      chosen: "A",
      correct: true,
      mode: "inline",
      at: at(day),
    });
  }

  it("is nothing with nothing answered", async () => {
    expect(await streakDays(memoryRepo(), U, C, TODAY, TZ)).toBe(0);
  });

  it("counts the days running up to today", async () => {
    const repo = memoryRepo();
    for (const d of ["2026-09-14", "2026-09-15", "2026-09-16"]) await answer(repo, d);
    expect(await streakDays(repo, U, C, TODAY, TZ)).toBe(3);
  });

  it("still stands on a morning before the first question of the day", async () => {
    const repo = memoryRepo();
    await answer(repo, "2026-09-15");
    expect(await streakDays(repo, U, C, TODAY, TZ)).toBe(1);
  });

  it("is broken by a day with nothing on it", async () => {
    const repo = memoryRepo();
    await answer(repo, "2026-09-16");
    await answer(repo, "2026-09-14");
    expect(await streakDays(repo, U, C, TODAY, TZ)).toBe(1);
  });

  it("is over once two days have passed", async () => {
    const repo = memoryRepo();
    await answer(repo, "2026-09-14");
    expect(await streakDays(repo, U, C, TODAY, TZ)).toBe(0);
  });
});
