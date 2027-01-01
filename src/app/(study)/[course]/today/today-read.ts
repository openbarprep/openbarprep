/**
 * The half of Today that needs the database, with a failed read shaped as an
 * answer rather than an exception.
 *
 * It lives beside the page rather than inside it for the reason `planRead`
 * lives beside the two form screens: the page reaches for cookies and
 * `getDb()`, and the one rule worth pinning here cannot be tested through
 * either. That rule is that NOTHING is invented when the read fails. Every
 * number comes back null — the readiness included, which is the one that used
 * to come back 0. A 0% is a claim about the reader ("you have done none of
 * this"), and a database that did not answer is not evidence for it; the
 * screen says "not read" instead, the way the count line already does.
 *
 * The day's rows are the other half of that rule and are NOT here: they are a
 * table in `products/schedules.md` and are printed from disk whatever the
 * database says, so the page holds the schedules' own rows and only replaces
 * them when `known` comes back true.
 */

import type { Plan } from "@/lib/content/plans";
import { rowStates, type RowState } from "@/lib/study/plan-progress";
import { progressSummaryWithoutPlan, weakestSubject } from "@/lib/study/progress";
import { allHeard, shareReads, type StudyRepo } from "@/lib/study/repo";
import { logError } from "@/lib/log";

/** What Today needs of the world beside the reader's own rows. */
export type TodayDeps = {
  repo: StudyRepo;
  /** The reader's saved zone. The streak is counted in it. */
  tz: string;
  plan: Plan;
  examDate: string | null;
};

/** The subject to point a reader at: its manifest index and its name. The
 * band is the page's to look up, since the page already holds the manifest. */
export type WeakestSubject = { name: string; index: number };

export type TodayProgress = {
  /** False when the reads failed. Every field below says nothing then. */
  known: boolean;
  /** One entry per day asked for, in the order they were asked. */
  dayRows: RowState[][];
  readiness: number | null;
  /** Whether there is anything to read that number off. False on a brand new
   * account, where the readiness is the logistic's intercept and not a
   * measurement of the reader. Meaningless while `known` is false, and true
   * there so nothing turns on it. */
  evidence: boolean;
  misses: number | null;
  streak: number | null;
  weakest: WeakestSubject | null;
};

/** What a page that could not read anything has. Exported so the page can use
 * it for the other way a read fails — `getDb()` throwing before there is a
 * repository at all. */
export const TODAY_UNREAD: TodayProgress = {
  known: false,
  dayRows: [],
  readiness: null,
  evidence: true,
  misses: null,
  streak: null,
  weakest: null,
};

/**
 * Today's day rows and its four numbers, in one pass.
 *
 * `shareReads` and `Promise.all` between them are the difference between this
 * page and a slow one. The summary's misses, streak and subject masteries are
 * the same read of the attempts table asked three ways, and the day's rows
 * read tables it reads too; each query to a database that is not on this
 * machine costs a round trip. So every whole-table read is made once, and the
 * two groups are asked at the same time rather than one after another.
 *
 * The weakest subject is `weakestSubject`, which is what Progress prints —
 * the two screens naming different subjects as a reader's weakest would be a
 * disagreement about the reader, and the rule for which one it is belongs in
 * one place.
 */
export async function readTodayProgress(
  deps: TodayDeps,
  userId: string,
  course: string,
  today: string,
  days: number[],
): Promise<TodayProgress> {
  try {
    const repo = shareReads(deps.repo);
    const rowDeps = { repo, today };

    // `allHeard`, not `Promise.all`: when the database is not answering both
    // of these fail, and the second rejection would arrive after the first has
    // already been caught here — with nothing listening for it.
    const [dayRows, summary] = await allHeard([
      allHeard(days.map((d) => rowStates(rowDeps, userId, course, deps.plan, d))),
      // The same summary Progress prints, minus the one field this page has
      // no line for. The numbers on this page and the numbers on that one are
      // still worked out once, in one place, so they cannot disagree; what is
      // dropped is `planDone` — the plan's last two days, whose blocks name
      // papers and rounds today's day does not, and so are their own queries
      // for something Today never prints. The plan is not passed at all,
      // which is what says so: there is nothing here to read it from.
      progressSummaryWithoutPlan(
        { repo, tz: deps.tz, examDate: deps.examDate },
        userId,
        course,
        today,
      ),
    ]);

    const i = weakestSubject(summary.mastery);
    const row = i === null ? null : summary.mastery[i];
    return {
      known: true,
      dayRows,
      readiness: summary.readiness,
      evidence: summary.evidence,
      misses: summary.misses,
      streak: summary.streak,
      weakest: row ? { name: row.name, index: row.subject } : null,
    };
  } catch (e) {
    logError("readTodayProgress", e);
    return TODAY_UNREAD;
  }
}
