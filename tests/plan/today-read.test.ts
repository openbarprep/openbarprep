/**
 * Today's database half, over `memoryRepo()` and over repositories that throw.
 *
 * The rule under test is the one the page's own comment states and could not
 * previously keep: when the reads do not come back, nothing is invented. Every
 * number is null, the readiness included — a 0% with a bar under it says "you
 * have done none of this", and a blip is not evidence for that.
 */

import { describe, it, expect } from "vitest";
import { memoryRepo, type StudyRepo } from "@/lib/study/repo";
import { getPlan } from "@/lib/content/plans";
import { getScreenIds } from "@/lib/content/loaders";
import { getQuestionsByTier } from "@/lib/content/loaders";
import { subjectOfQuestion } from "@/lib/content/practice";
import { readTodayProgress, TODAY_UNREAD } from "@/app/(study)/[course]/today/today-read";

const U = "11111111-1111-4111-8111-111111111111";
const C = "mpre";
const TODAY = "2026-09-16";

const SEVEN = getPlan(C, "7-day")!;
const SELF = getPlan(C, "self-paced")!;

const deps = (repo: StudyRepo, plan = SELF) => ({
  repo,
  tz: "UTC",
  plan,
  examDate: null,
});

/** A repository whose named read throws, and whose others work. */
function brokenAt(method: keyof StudyRepo): StudyRepo {
  const inner = memoryRepo();
  return {
    ...inner,
    [method]: async () => {
      throw new Error(`${String(method)} is down`);
    },
  } as StudyRepo;
}

/** Ten answers in one subject, so `weakestSubject` has a row to pick. */
async function answerSubject(repo: StudyRepo, subject: number, correct: boolean) {
  const ids = getQuestionsByTier(C, "bank")
    .filter((q) => subjectOfQuestion(C, q) === subject)
    .slice(0, 10);
  for (const q of ids)
    await repo.insertAttempt({
      userId: U,
      courseId: C,
      questionId: q.id,
      chosen: correct ? q.answer : "Z",
      correct,
      mode: "mixed",
    });
}

describe("readTodayProgress when the reads come back", () => {
  it("answers with the numbers and the day's rows", async () => {
    const repo = memoryRepo();
    for (const id of getScreenIds(C, 1)) await repo.markRead(U, C, 1, id);
    const got = await readTodayProgress(deps(repo, SEVEN), U, C, TODAY, [1]);

    expect(got.known).toBe(true);
    expect(got.dayRows).toHaveLength(1);
    expect(got.dayRows[0].length).toBeGreaterThan(0);
    expect(got.readiness).toBeGreaterThanOrEqual(0);
    expect(got.readiness).toBeLessThanOrEqual(100);
    expect(got.misses).toBe(0);
    expect(got.streak).toBe(0);
  });

  // Today and Progress must not name different subjects as the reader's
  // weakest: the rule for which one it is lives in `weakestSubject`, and this
  // is the assertion that Today asks it rather than its own older question.
  it("names the weakest subject the way Progress does", async () => {
    const repo = memoryRepo();
    await answerSubject(repo, 3, false); // ten wrong in Conflicts of interest
    await answerSubject(repo, 1, true); // ten right in the client-lawyer one
    const got = await readTodayProgress(deps(repo), U, C, TODAY, [1]);
    expect(got.weakest).toEqual({ name: "Conflicts of interest", index: 3 });
  });

  // `strongestWeakest`, which Today used to use, says nothing below twenty
  // attempts anywhere; `weakestSubject` needs five in the row itself. Ten in
  // one subject is a weakest under the second rule and silence under the
  // first, which is the disagreement this is here to pin shut.
  it("names one on ten answers, where the old global gate said nothing", async () => {
    const repo = memoryRepo();
    await answerSubject(repo, 5, false);
    const got = await readTodayProgress(deps(repo), U, C, TODAY, [1]);
    expect(got.weakest?.index).toBe(5);
  });
});

/**
 * What Today costs, counted.
 *
 * Every whole-table read here is a round trip to a database in another
 * building, so the number of them is the page's speed. `shareReads` already
 * makes each distinct read happen once; what this pins is that Today does not
 * ask a question it has no line for.
 *
 * `planDone` was that question. Working it out means reading the plan's LAST
 * two days, whose blocks name the papers and the rounds the day on screen
 * does not — on the seven-day plan that is one more `listSessions`, for a
 * verdict only Progress prints. Measured on this fixture: 8 reads before,
 * 7 after. Self-paced has no days to finish, so it was 5 either way.
 */
describe("what Today reads", () => {
  /** A repository that counts every call, over a real memory one. */
  function counting(inner: StudyRepo) {
    const calls: Record<string, number> = {};
    const out = {} as Record<string, unknown>;
    for (const name of Object.keys(inner) as (keyof StudyRepo)[]) {
      const fn = inner[name] as (...a: unknown[]) => unknown;
      out[name] = (...a: unknown[]) => {
        calls[name] = (calls[name] ?? 0) + 1;
        return fn.apply(inner, a);
      };
    }
    return { repo: out as unknown as StudyRepo, calls };
  }

  const reads = (calls: Record<string, number>) =>
    Object.entries(calls)
      .filter(([name]) => name !== "markRead")
      .reduce((n, [, times]) => n + times, 0);

  it("asks the database seven times on a dated plan, and not the plan's end", async () => {
    const inner = memoryRepo();
    for (const id of getScreenIds(C, 1)) await inner.markRead(U, C, 1, id);
    const { repo, calls } = counting(inner);
    const got = await readTodayProgress(deps(repo, SEVEN), U, C, TODAY, [3]);

    expect(got.known).toBe(true);
    expect(reads(calls)).toBe(7);
    // The one that went: the papers are only named by the plan's last two
    // days, and day 3 has none on it. Today asked for them anyway while it
    // was working out a verdict it does not print.
    expect(calls.listSessions).toBe(1);
  });

  it("asks five times self-paced, which has no days to finish", async () => {
    const inner = memoryRepo();
    const { repo, calls } = counting(inner);
    const got = await readTodayProgress(deps(repo), U, C, TODAY, [0]);
    expect(got.known).toBe(true);
    expect(reads(calls)).toBe(5);
  });
});

describe("readTodayProgress when a read fails", () => {
  // The readiness is the one this is really about: it used to be a 0 that no
  // read had produced, printed under a bar as though it were a finding.
  it("invents nothing — every number is null, the readiness included", async () => {
    for (const method of ["attemptsFor", "sectionsRead", "cardStates", "listSessions"] as const) {
      const got = await readTodayProgress(
        deps(brokenAt(method), SEVEN),
        U,
        C,
        TODAY,
        [1],
      );
      expect(got, method).toEqual(TODAY_UNREAD);
      expect(got.readiness, method).toBeNull();
      expect(got.known, method).toBe(false);
    }
  });

  it("brings back no day rows either, so the page keeps the schedules' own", async () => {
    const got = await readTodayProgress(
      deps(brokenAt("tickedRows"), SEVEN),
      U,
      C,
      TODAY,
      [6, 7],
    );
    expect(got.known).toBe(false);
    expect(got.dayRows).toEqual([]);
  });

  // A whole database that is not answering, which is the case that matters:
  // every read is in flight and every one of them fails. `Promise.all` would
  // hear the first rejection and leave the rest of them with no handler, which
  // Node reports as an unhandled rejection at the level of the process, for a
  // page that has already dealt with the problem. This asserts the answer; the
  // vitest run failing on an unhandled error is what asserts the rest.
  //
  // Built by replacing every method of a real repository rather than by a
  // Proxy over `{}`: a stand-in missing methods throws a TypeError while the
  // job list is still being built, which is a different bug from the one under
  // test and not one a real repository can have.
  it("is the same answer when every read fails at once, and leaks no rejection", async () => {
    const inner = memoryRepo() as unknown as Record<string, unknown>;
    const dead: Record<string, unknown> = {};
    for (const name of Object.keys(inner))
      dead[name] = async () => {
        throw new Error("the database is not answering");
      };

    expect(
      await readTodayProgress(deps(dead as unknown as StudyRepo), U, C, TODAY, [1]),
    ).toEqual(TODAY_UNREAD);
  });
});
