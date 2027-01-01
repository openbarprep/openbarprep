/**
 * Start, Hand it in and Discard call `revalidatePath` for the exams list when
 * they change what it says; Submit never does, and nothing calls it when
 * nothing changed.
 *
 * The call is what makes the reader's browser drop the pages it holds in
 * memory, so Back cannot show a list from before the change (a paper still
 * "in progress"). That has not been seen: the exam browser test failed twice
 * (7 and 8 Oct 2026) because the list was SLOW to appear after Back, not old.
 * This guards against an old one. Submit is left out on purpose: the runner
 * opens the results with a full page load, which drops every held page, and
 * the call made Submit about 2.8 s slower locally (owner's choice, 8 Oct).
 *
 * Supabase and the database are never called: the exam functions the
 * actions lean on are stubbed, the way `delete-account-action.test.ts` stubs
 * its modules. The course and the papers are the real ones on disk.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExamScore } from "@/lib/study/exams";

const revalidatePath = vi.fn();
const startExam = vi.fn();
const submitExam = vi.fn();
const handInSitting = vi.fn();
const discardExam = vi.fn();
let user: { id: string } | null = null;

vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePath(path),
}));
vi.mock("@/lib/supabase/server", () => ({
  currentUser: async () => user,
  supabaseServer: async () => ({}),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/study/repo", () => ({ drizzleRepo: () => ({}) }));
vi.mock("@/lib/study/exams", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/study/exams")>()),
  startExam: (...a: unknown[]) => startExam(...a),
  submitExam: (...a: unknown[]) => submitExam(...a),
  handInSitting: (...a: unknown[]) => handInSitting(...a),
  discardExam: (...a: unknown[]) => discardExam(...a),
}));

class RedirectSentinel extends Error {
  constructor(public readonly path: string) {
    super(`redirect:${path}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new RedirectSentinel(path);
  },
}));

const {
  discardExamFormAction,
  handInExamFormAction,
  startExamFormAction,
  submitExamAction,
} = await import("@/app/(study)/[course]/actions");

const SESSION = "8a3e2f4c-1b2d-4e5f-9a6b-7c8d9e0f1a2b";
const LIST = "/mpre/exams";
const SCORE: ExamScore = {
  exam: 1,
  total: 60,
  answered: 3,
  correct: 2,
  bySubject: [],
  elapsedSeconds: 600,
  overtime: false,
  byQuestion: {},
};

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  user = { id: "u1" };
  for (const f of [revalidatePath, startExam, submitExam, handInSitting, discardExam])
    f.mockReset();
});

describe("the exams list is told when a sitting opens or closes", () => {
  it("Start the clock", async () => {
    startExam.mockResolvedValue({ sessionId: SESSION, startedAt: "2026-10-08T10:00:00.000Z" });
    await expect(startExamFormAction(form({ course: "mpre", n: "1" }))).rejects.toEqual(
      new RedirectSentinel("/mpre/exams/1"),
    );
    expect(revalidatePath).toHaveBeenCalledWith(LIST);
  });

  it("Hand it in, after the time ran out", async () => {
    handInSitting.mockResolvedValue({ ok: true, score: SCORE });
    await expect(
      handInExamFormAction(form({ course: "mpre", n: "1", sessionId: SESSION })),
    ).rejects.toEqual(new RedirectSentinel(`/mpre/exams/1/results?session=${SESSION}`));
    expect(revalidatePath).toHaveBeenCalledWith(LIST);
  });

  it("Hand it in on a sitting another tab already handed in", async () => {
    handInSitting.mockResolvedValue({ ok: false, reason: "submitted" });
    await expect(
      handInExamFormAction(form({ course: "mpre", n: "1", sessionId: SESSION })),
    ).rejects.toEqual(new RedirectSentinel(`/mpre/exams/1/results?session=${SESSION}`));
    expect(revalidatePath).toHaveBeenCalledWith(LIST);
  });

  it("Discard this sitting", async () => {
    discardExam.mockResolvedValue({ ok: true });
    await expect(
      discardExamFormAction(form({ course: "mpre", n: "1", sessionId: SESSION })),
    ).rejects.toEqual(new RedirectSentinel("/mpre/exams/1"));
    expect(revalidatePath).toHaveBeenCalledWith(LIST);
  });

  for (const reason of ["submitted", "closed"])
    it(`Discard on a sitting another tab already closed ("${reason}")`, async () => {
      discardExam.mockResolvedValue({ ok: false, reason });
      await expect(
        discardExamFormAction(form({ course: "mpre", n: "1", sessionId: SESSION })),
      ).rejects.toEqual(new RedirectSentinel("/mpre/exams/1"));
      expect(revalidatePath).toHaveBeenCalledWith(LIST);
    });
});

/**
 * Submit, from the runner: never. The runner's full page load to the results
 * does the job, and the call would make Submit slower (see the note in
 * `submitExamAction`).
 */
describe("Submit leaves it to the runner's full page load", () => {
  it("a Submit that grades the paper", async () => {
    submitExam.mockResolvedValue({ ok: true, score: SCORE });
    expect(
      await submitExamAction({ course: "mpre", sessionId: SESSION, answers: { x: "A" } }),
    ).toEqual({ ok: true, score: SCORE });
    expect(submitExam).toHaveBeenCalledTimes(1);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  for (const reason of ["submitted", "closed"])
    it(`a Submit on a sitting already in ("${reason}")`, async () => {
      submitExam.mockResolvedValue({ ok: false, reason });
      expect(
        await submitExamAction({ course: "mpre", sessionId: SESSION, answers: {} }),
      ).toEqual({ ok: false, reason });
      expect(revalidatePath).not.toHaveBeenCalled();
    });
});

/**
 * The day's limit of saved answers (BE-08, December audit). The library
 * decides (`tests/exams/exam-daily-limit.test.tsx`); what is held here is
 * what each action does with its answer: where the reader is sent, and that
 * the list is not told of a change that did not happen.
 */
describe("past the day's limit of saved answers", () => {
  it("Start the clock: hands the library the limit to ask, and goes back with its line", async () => {
    startExam.mockResolvedValue(null);
    await expect(startExamFormAction(form({ course: "mpre", n: "1" }))).rejects.toEqual(
      new RedirectSentinel("/mpre/exams/1?failed=limit"),
    );
    // The fifth thing handed to `startExam` is the question it asks before
    // opening a NEW sitting.
    expect(startExam).toHaveBeenCalledTimes(1);
    expect(typeof startExam.mock.calls[0][4]).toBe("function");
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("Submit: the reason reaches the runner, which prints the limit's sentence", async () => {
    submitExam.mockResolvedValue({ ok: false, reason: "daily-limit" });
    expect(
      await submitExamAction({ course: "mpre", sessionId: SESSION, answers: { x: "A" } }),
    ).toEqual({ ok: false, reason: "daily-limit" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("Hand it in: back to the time-ran-out screen with the limit's line", async () => {
    handInSitting.mockResolvedValue({ ok: false, reason: "daily-limit" });
    await expect(
      handInExamFormAction(form({ course: "mpre", n: "1", sessionId: SESSION })),
    ).rejects.toEqual(new RedirectSentinel("/mpre/exams/1?failed=handlimit"));
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("and not when nothing changed", () => {
  it("a signed-out Submit", async () => {
    user = null;
    await submitExamAction({ course: "mpre", sessionId: SESSION, answers: {} });
    expect(submitExam).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("a Submit the database refused", async () => {
    submitExam.mockRejectedValue(new Error("connection terminated"));
    expect(
      await submitExamAction({ course: "mpre", sessionId: SESSION, answers: {} }),
    ).toEqual({ ok: false, reason: "save" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("a discard that found part of the sitting already handed in", async () => {
    discardExam.mockResolvedValue({ ok: false, reason: "filed" });
    await expect(
      discardExamFormAction(form({ course: "mpre", n: "1", sessionId: SESSION })),
    ).rejects.toEqual(new RedirectSentinel("/mpre/exams/1?failed=filed"));
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
