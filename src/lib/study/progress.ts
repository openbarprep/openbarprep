/**
 * Readiness, and everything the Progress page prints.
 *
 * One function, because the numbers are not independent: the readiness score
 * is a reading of the same four facts the page prints underneath it, and two
 * screens working them out separately is how a page ends up saying 48% over a
 * list that adds up to something else. `progressSummary` reads once and
 * answers everything.
 *
 * Nothing here is new evidence. The reading, the runs, the papers, the cards
 * and the answers are already counted by `reading.ts`, `sessions.ts`,
 * `exams.ts`, `cards.ts`, `attempts.ts` and `mastery.ts`; this composes them
 * and hands the four features to the engine's logistic. Everything reaches
 * the rows through `StudyRepo`, so the whole summary is tested against an
 * array.
 *
 * The counts are read from the course files rather than written down as 24,
 * 10, 4 and 342 — for the reason `ExamScore.total` is the paper's own length:
 * the number printed beside a count has to be the number of things that
 * actually exist. Every one of them is what the MPRE course ships today.
 */

import { getChapterList, getScreenIds } from "@/lib/content/loaders";
import { getCards, getRounds } from "@/lib/content/practice";
import type { Plan } from "@/lib/content/plans";
import { daysBetween } from "@/lib/dates";
import { READINESS } from "@/lib/engine/params";
import { readiness as readinessOf, meanMastery } from "@/lib/engine/readiness";
import { practiceMisses } from "./attempts";
import { dueCount, reviewedByChapter } from "./cards";
import { examSummaries } from "./exams";
import { masteryBySubject, type SubjectMastery } from "./mastery";
import { rowStates, streakDays } from "./plan-progress";
import { chaptersRead } from "./reading";
import { allHeard, shareReads, type StudyRepo } from "./repo";

/**
 * How many answers back the accuracy feature looks. Fifty is about a paper's
 * worth: long enough that one bad afternoon does not move it much, short
 * enough that it is about how the reader is doing NOW rather than how they
 * started.
 */
export const RECENT_WINDOW = 50;

/** Papers to have sat before a reader counts as ready. */
export const EXAMS_FOR_READY = 2;

/**
 * Attempts a subject needs before its mastery is worth printing.
 *
 * Under five, the number on the row is mostly the 0.3 prior with a little
 * noise on it, and a reader reading "31%" beside a subject they have answered
 * twice would take it for a verdict. The row says "not yet" instead.
 */
export const MASTERY_SHOWN_FROM = 5;

/**
 * What the summary needs of the world beyond the rows themselves, minus the
 * plan — which one field and one field only needs. Keeping it out of this
 * type is what makes "this caller does not read the plan's last two days" a
 * thing the compiler knows rather than a flag somebody has to pass right.
 */
export type ProgressDepsWithoutPlan = {
  repo: StudyRepo;
  /** The reader's saved zone. The streak is counted in it. */
  tz: string;
  /** The day they sit the exam, or null while they have not said. */
  examDate: string | null;
};

/** The same, plus the plan `planDone` is read against. */
export type ProgressDeps = ProgressDepsWithoutPlan & {
  /** The plan they are on. Self-paced has no days, so it has no last two. */
  plan: Plan;
};

/**
 * Everything both screens print — and nothing that costs a read of the plan.
 *
 * Split from `ProgressSummary` for Today. The four numbers on that page are
 * all in here; `planDone` (and the `ready` verdict standing on it) is the one
 * field it does not print, and working it out means reading the plan's last
 * two days — which is a read of the ticks, and of the runs and papers those
 * days' blocks ask about, for a line Today has no room for. See
 * `progressSummaryWithoutPlan`.
 */
export type ProgressCounts = {
  /** 0–100, whole. The page prints it and the bar stands on it. */
  readiness: number;
  /**
   * Is there anything here to read a readiness OFF?
   *
   * The logistic has an intercept and the mastery prior is 0.3, so a brand
   * new account — nothing read, nothing answered, no card turned over —
   * comes out of the engine at about 19%. That number is not a measurement
   * of the reader; it is what the curve says with no evidence in it, and a
   * reader who has just signed up would take it for a verdict on themselves.
   *
   * So "no evidence" is its own state and the screens print words instead of
   * a number. False when the reader has read no chapter, answered no
   * question and rated no card; true the moment any one of those happens.
   */
  evidence: boolean;
  chapters: { read: number; of: number };
  rounds: { done: number; of: number };
  exams: { sat: number; of: number; best: number | null };
  /** Every manifest subject, in manifest order, answered or not. */
  mastery: SubjectMastery[];
  misses: number;
  cards: { reviewed: number; due: number; of: number };
  /** Consecutive days ending today with an answer or a card review on them. */
  streak: number;
  /** The share of the last fifty answers that were right; 0 with none. */
  recentAccuracy: number;
  /** How many answers that share was taken over — at most `RECENT_WINDOW`,
   * fewer while the reader has answered fewer. The page needs it to say "your
   * last 12" rather than "your last 50", and to say nothing at all at 0. */
  recentAnswers: number;
};

/** The counts, plus the two fields only Progress prints. */
export type ProgressSummary = ProgressCounts & {
  /**
   * The fourth condition on its own: the plan's last two days are behind the
   * reader (always true self-paced, which has no days to finish).
   *
   * `ready` is the AND of all four and cannot be taken apart again, and this
   * is the only one of the four the counts above do not already show. The
   * page ticks it from here rather than asking the database a second time for
   * an answer this read already has.
   */
  planDone: boolean;
  ready: boolean;
};

/**
 * Is the plan behind this reader?
 *
 * The last two days rather than the last one, because the plans put the final
 * pass over the review sheet and the one-sheet on the last day and the last
 * exam's explanations on the one before: a reader who has done the last day
 * and skipped the day before it has not finished the plan.
 *
 * Self-paced has no days at all, so it has nothing to finish and the
 * condition is skipped — not failed. A dated plan with no days in it is the
 * same: there is nothing to be short of.
 */
async function planFinished(
  repo: StudyRepo,
  userId: string,
  course: string,
  plan: Plan,
  today: string,
): Promise<boolean> {
  if (plan.id === "self-paced" || plan.days.length === 0) return true;
  const days = plan.days.slice(-2).map((d) => d.day);
  const rows = (
    await allHeard(days.map((d) => rowStates({ repo, today }, userId, course, plan, d)))
  ).flat();
  return rows.length > 0 && rows.every((r) => r.done);
}

/**
 * Everything the Progress page prints, and the one number Today prints big.
 *
 * `today` is the reader's own calendar day, worked out once by the caller in
 * `deps.tz` — it decides which cards are owed and where the streak ends.
 */
export async function progressSummary(
  deps: ProgressDeps,
  userId: string,
  course: string,
  today: string,
): Promise<ProgressSummary> {
  // A plan was handed in, so both fields were worked out. The nullable pair
  // below is for the caller that hands in no plan.
  const { counts, planDone, ready } = await summarize(deps, userId, course, today);
  return { ...counts, planDone: planDone ?? false, ready: ready ?? false };
}

/**
 * The counts alone — everything both screens print, and no verdict.
 *
 * Named for what it does not do, because that is the whole point of it: no
 * plan goes in, so the plan's last two days are not read and `planDone` and
 * `ready` do not come back. Today prints the readiness, the misses, the
 * streak and the weakest subject and no verdict at all, so the read behind
 * `planDone` was work it paid for and never showed — on a dated plan those
 * two days' blocks name papers the day being shown does not, and that is its
 * own query to a database in another building.
 *
 * Progress calls `progressSummary` and still gets both. The numbers the two
 * screens share are worked out by the same code either way, so they cannot
 * disagree — which was the reason this file has one function in it.
 */
export async function progressSummaryWithoutPlan(
  deps: ProgressDepsWithoutPlan,
  userId: string,
  course: string,
  today: string,
): Promise<ProgressCounts> {
  return (await summarize(deps, userId, course, today)).counts;
}

/**
 * The body of both. The plan is what decides: with one, the last two days are
 * read and the verdict comes back; without one, there is nothing to read and
 * `planDone` and `ready` are null.
 */
async function summarize(
  deps: ProgressDepsWithoutPlan & { plan?: Plan },
  userId: string,
  course: string,
  today: string,
): Promise<{ counts: ProgressCounts; planDone: boolean | null; ready: boolean | null }> {
  // One read of each table for the whole summary: four of the eight questions
  // below are the same read of the attempts table asked four ways.
  const repo = shareReads(deps.repo);

  const chapterNos = getChapterList(course).map((c) => c.no);
  const screens: Record<number, string[]> = {};
  for (const no of chapterNos) screens[no] = getScreenIds(course, no);
  const rounds = getRounds(course);

  // `allHeard`, not `Promise.all`: a database that is not answering fails all
  // ten of these, and the nine rejections after the first would have no
  // handler left on them.
  const [read, finishedRefs, papers, subjects, missed, attempts, reviewed, due, streak, planDone] =
    await allHeard([
      chaptersRead(repo, userId, course, screens),
      repo.finishedRefs(userId, course, "round"),
      examSummaries(repo, userId, course),
      masteryBySubject(repo, userId, course),
      // The queue as the reader can work through it, not every question
      // whose latest answer is wrong: the count is a link to the misses page.
      practiceMisses(repo, userId, course),
      repo.attemptsFor(userId, course),
      reviewedByChapter(repo, userId, course, chapterNos),
      dueCount(repo, userId, course, today),
      streakDays(repo, userId, course, today, deps.tz),
      // Not asked for at all when no plan came in — a promise of null rather
      // than a branch, so the tuple keeps its shape and the other nine still
      // fail together.
      deps.plan
        ? planFinished(repo, userId, course, deps.plan, today)
        : Promise.resolve(null),
    ]);

  const chaptersDone = read.filter((r) => r.done).length;

  // Readiness, and the "N of M" the Progress page prints, count only the
  // rounds a plan schedules: the eight topic rounds, not the two mixed
  // rounds the bank carries for extra practice once a plan is done. The
  // convention for telling the two apart is the round's own name. FACTS
  // writes "(extra practice)" on the ones no plan schedules, and nowhere
  // else; see the neighbour comment on a product's `rounds` in `facts.ts`.
  // Rounds 9 and 10 still show on the practice page (`getRounds` itself,
  // unfiltered) and still record an attempt; they just don't move this
  // number, so finishing them is not required and not counted.
  const scheduledRounds = rounds.filter((r) => !r.name.includes("(extra practice)"));

  // A round finished twice is one round behind the reader, not two, and a ref
  // naming a round no plan schedules (the two mixed rounds, or one this
  // course no longer ships) is not one of the eight.
  const roundNos = new Set(scheduledRounds.map((r) => String(r.n)));
  const roundsDone = new Set(finishedRefs.filter((r) => roundNos.has(r))).size;

  const sat = papers.filter((p) => p.latest !== null).length;
  const best = papers.reduce<number | null>(
    (top, p) =>
      p.latest && (top === null || p.latest.correct > top) ? p.latest.correct : top,
    null,
  );

  const cardsReviewed = [...reviewed.values()].reduce((n, r) => n + r, 0);

  // Newest first out of the repository, so the window is the head of the list.
  const recent = attempts.slice(0, RECENT_WINDOW);
  const recentAccuracy = recent.length
    ? recent.filter((a) => a.correct).length / recent.length
    : 0;

  // An exam already sat is zero days away, not a negative number: the weight
  // on this feature is zero today, and a negative one under a fitted negative
  // weight would read as "more ready because the exam has been and gone".
  const daysToExam = deps.examDate
    ? Math.max(0, daysBetween(today, deps.examDate))
    : 0;

  const score = readinessOf(
    {
      coverage: chapterNos.length ? chaptersDone / chapterNos.length : 0,
      meanMastery: meanMastery(
        Object.fromEntries(subjects.map((s) => [String(s.subject), s.mastery])),
      ),
      recentAccuracy,
      daysToExam,
    },
    READINESS,
  );

  const counts: ProgressCounts = {
    readiness: Math.round(score * 100),
    // The three things the number is read off. Any one of them is enough:
    // the point is that the reader has put something in front of us.
    evidence: chaptersDone > 0 || attempts.length > 0 || cardsReviewed > 0,
    chapters: { read: chaptersDone, of: chapterNos.length },
    rounds: { done: roundsDone, of: scheduledRounds.length },
    exams: { sat, of: papers.length, best },
    mastery: subjects,
    misses: missed.length,
    cards: { reviewed: cardsReviewed, due, of: getCards(course).length },
    streak,
    recentAccuracy,
    recentAnswers: recent.length,
  };

  return {
    counts,
    planDone,
    ready:
      planDone === null
        ? null
        : chaptersDone === chapterNos.length &&
          roundsDone === scheduledRounds.length &&
          sat >= EXAMS_FOR_READY &&
          planDone,
  };
}

/**
 * The index of the subject to mark on the page, or null.
 *
 * Only a subject with enough answers behind it can be the weakest one: with
 * four attempts a subject's number is the prior wearing a hat, and pointing a
 * reader at it would send them to study the subject they have merely not
 * touched yet rather than the one they are getting wrong. A tie goes to the
 * row with fewer attempts, which is `strongestWeakest`'s rule.
 */
export function weakestSubject(rows: SubjectMastery[]): number | null {
  let weakest: SubjectMastery | null = null;
  for (const row of rows) {
    if (row.attempts < MASTERY_SHOWN_FROM) continue;
    if (
      !weakest ||
      row.mastery < weakest.mastery ||
      (row.mastery === weakest.mastery && row.attempts < weakest.attempts)
    )
      weakest = row;
  }
  return weakest ? weakest.subject : null;
}
