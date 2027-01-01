/**
 * The paper's page, rendered on the server the way a visit renders it — over
 * the in-memory repository, with the reader and the database mocked.
 *
 * What is pinned here is F3-10 in the October audit, at the level of the
 * page rather than the library: a visit writes nothing, and which of the
 * three screens comes back (the start screen, the runner, the time-ran-out
 * screen) is decided by the row and the clock. The library half of the same
 * rules is in `exams-study.test.ts`; this is the proof the page asks the
 * library the read and never the write.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { memoryRepo, type StudyRepo } from "@/lib/study/repo";
import { getExam } from "@/lib/content/exams";
import {
  discardExam,
  EXAM_GRACE_SECONDS,
  EXAM_LIMIT_SECONDS,
  saveExamDraft,
  startExam,
  submitExam,
} from "@/lib/study/exams";

const ME = "11111111-1111-4111-8111-111111111111";

/** The one repository every `drizzleRepo(getDb())` in the page hands back. */
let repo: StudyRepo = memoryRepo();

vi.mock("@/lib/supabase/server", () => ({
  currentUser: async () => ({ id: ME, email: "reader@example.test" }),
  hasSupabaseSession: () => true,
  supabaseServer: async () => ({}),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/study/repo", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/study/repo")>();
  return { ...actual, drizzleRepo: () => repo };
});

const { default: ExamPage } = await import(
  "@/app/(study)/[course]/exams/[n]/page"
);
const { default: ResultsPage } = await import(
  "@/app/(study)/[course]/exams/[n]/results/page"
);

async function results(session: string): Promise<string> {
  return renderToStaticMarkup(
    await ResultsPage({
      params: Promise.resolve({ course: "mpre", n: "1" }),
      searchParams: Promise.resolve({ session }),
    }),
  );
}

async function render(failed?: string): Promise<string> {
  return renderToStaticMarkup(
    await ExamPage({
      params: Promise.resolve({ course: "mpre", n: "1" }),
      searchParams: Promise.resolve(failed ? { failed } : {}),
    }),
  );
}

beforeEach(() => {
  repo = memoryRepo();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the paper's page", () => {
  it("shows the start screen on a first visit, and writes nothing", async () => {
    const html = await render();
    expect(html).toContain("Start the clock");
    expect(html).toContain("60 questions");
    expect(html).toContain("The clock starts when you press the button.");
    expect(html).toContain("It keeps running if you leave the page or close the tab.");
    // No runner: no clock and no paper.
    expect(html).not.toContain("exam-cell");
    expect(html).not.toContain("exam-pos");
    // A second look is still only a look.
    await render();
    expect(await repo.listSessions(ME, "mpre", "exam")).toHaveLength(0);
  });

  it("shows the runner for a sitting still on the clock, with no key in it", async () => {
    await startExam(repo, ME, "mpre", 1);
    const html = await render();
    expect(html).toContain("exam-pos");
    expect(html.match(/class="exam-cell[ "]/g)).toHaveLength(60);
    expect(html).not.toContain("Start the clock");
    expect(html).toContain("Leave the exam");
    // Still one sitting: showing it opened nothing new.
    expect(await repo.listSessions(ME, "mpre", "exam")).toHaveLength(1);
    // The browser is handed stems and options; why the first question's
    // answer is right is nowhere in the page, and neither is the key.
    const first = getExam("mpre", 1)[0];
    const why = first.why_right.slice(0, 60);
    expect(why.length).toBeGreaterThan(20);
    expect(html).not.toContain(why);
    expect(html).not.toContain('"answer"');
  });

  it("hands the runner the moment of the visit, and its clock counts from it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await startExam(repo, ME, "mpre", 1);
    const visit = Date.now() + 30 * 60_000;
    vi.setSystemTime(visit);
    const html = await render();
    // Half an hour into a two-hour paper: 1:30:00 on the clock, measured
    // against the server's moment, which is the one the runner is given.
    expect(html).toContain("1:30:00 left");
  });

  it("asks what to do with a sitting whose time ran out, and grades nothing", async () => {
    const { sessionId } = await startExam(repo, ME, "mpre", 1);
    const paper = getExam("mpre", 1);
    await saveExamDraft(repo, ME, "mpre", sessionId, {
      [paper[0].id]: "A",
      [paper[1].id]: "B",
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(
      Date.now() + (EXAM_LIMIT_SECONDS + EXAM_GRACE_SECONDS + 60) * 1000,
    );

    const html = await render();
    expect(html).toContain("Time ran out on this sitting while you were away.");
    expect(html).toContain("2 of 60 answered");
    expect(html).toContain("Hand it in");
    expect(html).toContain("Discard this sitting");
    expect(html).toContain(`value="${sessionId}"`);
    expect(html).not.toContain("exam-cell");
    // Not handed in on arrival: still open, nothing filed.
    const row = await repo.findSession(ME, "mpre", sessionId);
    expect(row?.submittedAt).toBeNull();
    expect(await repo.attemptsFor(ME, "mpre")).toHaveLength(0);
  });

  it("prints the one line for a button that failed, and nothing for a made-up one", async () => {
    expect(await render("start")).toContain(
      "The clock could not be started just now.",
    );
    const junk = await render("<script>");
    expect(junk).not.toContain("could not");
    expect(junk).not.toContain("&lt;script");
  });

  it("steers a refused discard to Hand it in, and says when a hand-in found its sitting discarded", async () => {
    expect(await render("filed")).toContain(
      "Part of this sitting was already handed in, so it cannot be discarded. Press Hand it in to finish it.",
    );
    expect(await render("discarded")).toContain(
      "That sitting was discarded, so there was nothing to hand in.",
    );
  });
});

/**
 * Check round 1, finding 2: the results page names a discarded sitting as
 * discarded, rather than falling through to an older graded sitting of the
 * same paper and printing it as though it were this one.
 */
describe("the results page, asked for a discarded sitting", () => {
  it("says it was discarded, and does not print the older score", async () => {
    const graded = await startExam(repo, ME, "mpre", 1);
    const first = getExam("mpre", 1)[0];
    await submitExam(repo, ME, "mpre", graded.sessionId, { [first.id]: first.answer }, Date.now());
    const thrown = await startExam(repo, ME, "mpre", 1);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(
      Date.now() + (EXAM_LIMIT_SECONDS + EXAM_GRACE_SECONDS + 60) * 1000,
    );
    expect(
      (await discardExam(repo, ME, "mpre", 1, thrown.sessionId, Date.now())).ok,
    ).toBe(true);

    const html = await results(thrown.sessionId);
    expect(html).toContain("This sitting was discarded after its time ran out. It has no score.");
    expect(html).not.toContain("exres-n");
    // The graded sitting still reads as itself.
    expect(await results(graded.sessionId)).toContain("exres-n");
  });
});
