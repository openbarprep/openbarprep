// @vitest-environment jsdom

/**
 * The practice exams and the daily limit of saved answers (BE-08 in the
 * December audit).
 *
 * An account saves at most 2,000 answers per UTC day. Until December 2026
 * only a practice answer was refused past that: an exam's answers counted and
 * were never refused, so one account could start a paper and hand it in over
 * and over, sixty rows a time. Now, past the limit:
 *
 * - "Start the clock" opens no new sitting (a sitting already open is still
 *   picked up);
 * - a paper's answers are not filed, from the runner's Submit or from "Hand
 *   it in" on the time-ran-out screen; the sitting stays open as it was;
 * - each of those screens prints the sentence the practice screens print.
 *
 * Over the in-memory repository, with the reader mocked; nothing reaches
 * Supabase or the database. The actions that take a sitting's id are tested
 * in `tests/study/exam-actions-fresh.test.ts`, where the library is stubbed
 * (the in-memory repository's ids are not the shape the actions accept).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { memoryRepo, type NewAttempt, type StudyRepo } from "@/lib/study/repo";
import { examPaper, getExam } from "@/lib/content/exams";
import {
  DAILY_ANSWER_CAP,
  DAILY_EXAM_SITTING_CAP,
  DAILY_LIMIT_MESSAGE,
  DAILY_LIMIT_REASON,
  utcDayStart,
} from "@/lib/study/daily-cap";
import {
  EXAM_GRACE_SECONDS,
  EXAM_LIMIT_SECONDS,
  examWithinDailyCap,
  handInSitting,
  saveExamDraft,
  startExam,
  submitExam,
} from "@/lib/study/exams";
import { ExamRunner } from "@/components/exams/ExamRunner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
let repo: StudyRepo = memoryRepo();

class RedirectSentinel extends Error {
  constructor(public readonly path: string) {
    super(`redirect:${path}`);
  }
}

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
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new RedirectSentinel(path);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { startExamAction, startExamFormAction } = await import("@/app/(study)/[course]/actions");
const { default: ExamPage } = await import("@/app/(study)/[course]/exams/[n]/page");

const paper = () => getExam("mpre", 1);

/** `n` answers already on file for `user`, stamped `at`. */
async function fill(n: number, at: Date = new Date(), user = ME, mode: NewAttempt["mode"] = "round") {
  const rows: NewAttempt[] = Array.from({ length: n }, () => ({
    userId: user,
    courseId: "mpre",
    questionId: "filler",
    chosen: "A",
    correct: false,
    mode,
    at,
  }));
  for (const row of rows) await repo.insertAttempt(row);
}

const savedToday = () => repo.countAttemptsSince(ME, ["mpre"], utcDayStart(new Date()));
const sittings = () => repo.listSessions(ME, "mpre", "exam");

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  repo = memoryRepo();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/* ── the count ─────────────────────────────────────────────────────────── */

describe("the limit, as the exams ask it", () => {
  it("is the same 2,000 a day, every kind of answer counted", async () => {
    await fill(DAILY_ANSWER_CAP - 1);
    expect(await examWithinDailyCap(repo, ME)).toBe(true);
    await fill(1, new Date(), ME, "exam");
    expect(await examWithinDailyCap(repo, ME)).toBe(false);
  });

  it("yesterday's answers and another reader's do not count", async () => {
    const now = new Date("2026-12-23T12:00:00Z");
    await fill(DAILY_ANSWER_CAP, new Date("2026-12-22T23:59:59Z"));
    await fill(DAILY_ANSWER_CAP, new Date("2026-12-23T01:00:00Z"), OTHER);
    expect(await examWithinDailyCap(repo, ME, now)).toBe(true);
  });
});

/* ── starting a sitting ────────────────────────────────────────────────── */

describe("Start the clock, past the limit", () => {
  it("opens no sitting, and the reason says why", async () => {
    await fill(DAILY_ANSWER_CAP);
    expect(await startExamAction({ course: "mpre", n: 1 })).toEqual({
      ok: false,
      reason: DAILY_LIMIT_REASON,
    });
    expect(await sittings()).toHaveLength(0);
  });

  it("the button's own form goes back to the paper with the limit's line", async () => {
    await fill(DAILY_ANSWER_CAP);
    await expect(startExamFormAction(form({ course: "mpre", n: "1" }))).rejects.toEqual(
      new RedirectSentinel("/mpre/exams/1?failed=limit"),
    );
    expect(await sittings()).toHaveLength(0);
  });

  it("one answer under the limit: the sitting opens as it always did", async () => {
    await fill(DAILY_ANSWER_CAP - 1);
    const res = await startExamAction({ course: "mpre", n: 1 });
    expect(res.ok).toBe(true);
    expect(await sittings()).toHaveLength(1);
    await expect(startExamFormAction(form({ course: "mpre", n: "1" }))).rejects.toEqual(
      new RedirectSentinel("/mpre/exams/1"),
    );
  });

  it("a sitting already open is still picked up: nothing new is written by that", async () => {
    const open = await startExam(repo, ME, "mpre", 1);
    await fill(DAILY_ANSWER_CAP);
    expect(await startExamAction({ course: "mpre", n: 1 })).toEqual({
      ok: true,
      sessionId: open.sessionId,
      startedAt: open.startedAt,
    });
    expect(await sittings()).toHaveLength(1);
    // Another paper is a new sitting, and is refused.
    expect(await startExamAction({ course: "mpre", n: 2 })).toEqual({
      ok: false,
      reason: DAILY_LIMIT_REASON,
    });
    expect(await sittings()).toHaveLength(1);
  });

  it("the loop the limit is there to stop: start, hand in, start again", async () => {
    // Sixty answers a paper, so the 34th paper passes 2,000.
    const answers = Object.fromEntries(paper().map((q) => [q.id, "A"]));
    let handedIn = 0;
    for (let i = 0; i < 40; i++) {
      const started = await startExamAction({ course: "mpre", n: 1 });
      if (!started.ok) break;
      const res = await submitExam(repo, ME, "mpre", started.sessionId, answers, Date.now());
      if (!res.ok) break;
      handedIn++;
    }
    expect(handedIn).toBe(34);
    expect(await savedToday()).toBe(34 * 60);
    expect(await startExamAction({ course: "mpre", n: 1 })).toEqual({
      ok: false,
      reason: DAILY_LIMIT_REASON,
    });
  });
});

describe("startExam and the question it is handed", () => {
  it("a no means no sitting and nothing written", async () => {
    expect(await startExam(repo, ME, "mpre", 1, async () => false)).toBeNull();
    expect(await sittings()).toHaveLength(0);
  });

  it("is not even asked when a sitting is already open", async () => {
    const open = await startExam(repo, ME, "mpre", 1);
    const mayOpenNew = vi.fn(async () => false);
    const again = await startExam(repo, ME, "mpre", 1, mayOpenNew);
    expect(again?.sessionId).toBe(open.sessionId);
    expect(mayOpenNew).not.toHaveBeenCalled();
  });
});

/* ── handing a paper in ────────────────────────────────────────────────── */

describe("handing a paper in, past the limit", () => {
  const two = () => ({ [paper()[0].id]: paper()[0].answer, [paper()[1].id]: "A" });

  it("files nothing, closes nothing, and the reason says why", async () => {
    const { sessionId } = await startExam(repo, ME, "mpre", 1);
    await saveExamDraft(repo, ME, "mpre", sessionId, two());
    await fill(DAILY_ANSWER_CAP);

    expect(await submitExam(repo, ME, "mpre", sessionId, two(), Date.now())).toEqual({
      ok: false,
      reason: DAILY_LIMIT_REASON,
    });
    expect(await savedToday()).toBe(DAILY_ANSWER_CAP);
    // The sitting is as it was: open, with what was marked.
    const row = await repo.findSession(ME, "mpre", sessionId);
    expect(row?.submittedAt).toBeNull();
    expect(row?.draft).toEqual(two());
  });

  it("one answer under the limit: the paper goes in", async () => {
    const { sessionId } = await startExam(repo, ME, "mpre", 1);
    await fill(DAILY_ANSWER_CAP - 1);
    const res = await submitExam(repo, ME, "mpre", sessionId, two(), Date.now());
    expect(res.ok).toBe(true);
    // Past 2,000 by one: the limit stops a flood, it does not count exactly.
    expect(await savedToday()).toBe(DAILY_ANSWER_CAP + 1);
  });

  it("the same from the time-ran-out screen's Hand it in", async () => {
    // At noon: the hand-in comes two hours later, and after about 22:00 UTC
    // that is the next day, when the limit has reset.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(utcDayStart(new Date()).getTime() + 12 * 60 * 60 * 1000);
    const { sessionId } = await startExam(repo, ME, "mpre", 1);
    await saveExamDraft(repo, ME, "mpre", sessionId, two());
    await fill(DAILY_ANSWER_CAP);
    const late = Date.now() + (EXAM_LIMIT_SECONDS + EXAM_GRACE_SECONDS + 60) * 1000;
    expect(await handInSitting(repo, ME, "mpre", 1, sessionId, late)).toEqual({
      ok: false,
      reason: DAILY_LIMIT_REASON,
    });
    expect((await repo.findSession(ME, "mpre", sessionId))?.submittedAt).toBeNull();
  });

  it("after the reset at midnight UTC the same paper goes in", async () => {
    const { sessionId } = await startExam(repo, ME, "mpre", 1);
    await fill(DAILY_ANSWER_CAP);
    const today = Date.now();
    expect((await submitExam(repo, ME, "mpre", sessionId, two(), today)).ok).toBe(false);

    const tomorrow = utcDayStart(new Date(today)).getTime() + 24 * 60 * 60 * 1000 + 1000;
    const res = await submitExam(repo, ME, "mpre", sessionId, two(), tomorrow);
    expect(res.ok).toBe(true);
    expect((await repo.findSession(ME, "mpre", sessionId))?.submittedAt).not.toBeNull();
  });

  it("a paper whose answers are already on file can still be closed", async () => {
    // The first hand-in filed the answers and then failed to close the
    // sitting. Pressing Submit again files nothing new, so the limit has
    // nothing to refuse, and the reader is not left with an open paper.
    const { sessionId } = await startExam(repo, ME, "mpre", 1);
    await repo.insertAttempts(
      Object.entries(two()).map(([questionId, chosen]) => ({
        userId: ME,
        courseId: "mpre",
        questionId,
        chosen,
        correct: false,
        mode: "exam" as const,
        sessionId,
      })),
    );
    await fill(DAILY_ANSWER_CAP);
    const before = await savedToday();
    const res = await submitExam(repo, ME, "mpre", sessionId, two(), Date.now());
    expect(res.ok).toBe(true);
    expect(await savedToday()).toBe(before);
  });

  it("a blank paper loop stops at DAILY_EXAM_SITTING_CAP instead of filling sessions", async () => {
    let opened = 0;
    for (let i = 0; i < DAILY_EXAM_SITTING_CAP + 5; i++) {
      const started = await startExamAction({ course: "mpre", n: 1 });
      if (!started.ok) break;
      const res = await submitExam(repo, ME, "mpre", started.sessionId, {}, Date.now());
      expect(res.ok).toBe(true);
      opened++;
    }
    expect(opened).toBe(DAILY_EXAM_SITTING_CAP);
    expect(await startExamAction({ course: "mpre", n: 1 })).toEqual({
      ok: false,
      reason: DAILY_LIMIT_REASON,
    });
  });

  it("parallel hand-ins serialize under withUserLock so only the first passes the cap", async () => {
    const s1 = await startExam(repo, ME, "mpre", 1);
    const s2 = await startExam(repo, ME, "mpre", 2);
    await fill(DAILY_ANSWER_CAP - 1);
    const a1 = { [paper()[0].id]: "A" };
    const a2 = { [getExam("mpre", 2)[0].id]: "A" };
    const [r1, r2] = await Promise.all([
      submitExam(repo, ME, "mpre", s1.sessionId, a1, Date.now()),
      submitExam(repo, ME, "mpre", s2.sessionId, a2, Date.now()),
    ]);
    const okCount = [r1, r2].filter((r) => r.ok).length;
    const limitCount = [r1, r2].filter((r) => !r.ok && r.reason === DAILY_LIMIT_REASON).length;
    expect(okCount).toBe(1);
    expect(limitCount).toBe(1);
    expect(await savedToday()).toBe(DAILY_ANSWER_CAP);
  });

  it("a blank paper files nothing, so the limit does not hold it (known, and small)", async () => {
    const { sessionId } = await startExam(repo, ME, "mpre", 1);
    await fill(DAILY_ANSWER_CAP);
    expect((await submitExam(repo, ME, "mpre", sessionId, {}, Date.now())).ok).toBe(true);
    expect(await savedToday()).toBe(DAILY_ANSWER_CAP);
    // ...and the next sitting is refused all the same.
    expect((await startExamAction({ course: "mpre", n: 1 })).ok).toBe(false);
  });
});

/* ── what the reader sees ─────────────────────────────────────────────── */

async function page(failed?: string): Promise<string> {
  return renderToStaticMarkup(
    await ExamPage({
      params: Promise.resolve({ course: "mpre", n: "1" }),
      searchParams: Promise.resolve(failed ? { failed } : {}),
    }),
  );
}

/** The markup's text, with the quote marks React escapes turned back. */
const text = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

describe("the paper's page says the day's limit is reached", () => {
  it("on the start screen, after Start the clock was refused", async () => {
    const html = text(await page("limit"));
    expect(html).toContain(DAILY_LIMIT_MESSAGE);
    expect(html).toContain("The clock was not started.");
    // Still the start screen, with its button: tomorrow it works again.
    expect(html).toContain("Start the clock");
    expect(html).not.toContain("The clock could not be started just now.");
  });

  it("on the time-ran-out screen, after Hand it in was refused", async () => {
    const { sessionId } = await startExam(repo, ME, "mpre", 1);
    await saveExamDraft(repo, ME, "mpre", sessionId, { [paper()[0].id]: "A" });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + (EXAM_LIMIT_SECONDS + EXAM_GRACE_SECONDS + 60) * 1000);

    const html = text(await page("handlimit"));
    expect(html).toContain("Time ran out on this sitting while you were away.");
    expect(html).toContain(DAILY_LIMIT_MESSAGE);
    expect(html).toContain("The paper was not handed in.");
    expect(html).toContain("you can hand it in after the reset");
    expect(html).not.toContain("The paper could not be handed in just now.");
  });

  it("and says nothing of it on an ordinary visit", async () => {
    expect(text(await page())).not.toContain("daily limit");
  });
});

describe("the exam runner says the day's limit is reached", () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;
  const openPage = vi.fn();

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    root = null;
    container = null;
    openPage.mockReset();
  });

  function mount(onSubmit: (input: unknown) => Promise<{ ok?: boolean; reason?: string }>) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <ExamRunner
          course="mpre"
          name="Practice exam 1"
          sessionId="6f1d2c3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f"
          startedAt={new Date().toISOString()}
          minutes={100}
          questions={examPaper("mpre", 1).slice(0, 3)}
          resultsHref="/mpre/exams/1/results"
          backHref="/mpre/exams"
          onSubmit={onSubmit}
          openPage={openPage}
        />,
      );
    });
  }

  const button = (name: string) =>
    [...container!.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim() === name) as
      | HTMLButtonElement
      | undefined;

  async function submit() {
    await act(async () => {
      button("Submit")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  }

  it("in the limit's own sentence, instead of 'press Submit again'", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const onSubmit = vi.fn(async () => ({ ok: false, reason: DAILY_LIMIT_REASON }));
    mount(onSubmit);
    await submit();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(openPage).not.toHaveBeenCalled();
    expect(container!.textContent).toContain(DAILY_LIMIT_MESSAGE);
    expect(container!.textContent).toContain("The paper was not handed in.");
    expect(container!.textContent).not.toContain("Could not hand the paper in");
    // The paper is still on screen and Submit can be pressed again later.
    expect(button("Submit")?.disabled).toBe(false);
  });

  it("and the line goes once a later Submit gets through", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const onSubmit = vi
      .fn<() => Promise<{ ok?: boolean; reason?: string }>>()
      .mockResolvedValueOnce({ ok: false, reason: DAILY_LIMIT_REASON })
      .mockResolvedValueOnce({ ok: true });
    mount(onSubmit);
    await submit();
    expect(container!.textContent).toContain(DAILY_LIMIT_MESSAGE);
    await submit();
    expect(openPage).toHaveBeenCalledWith("/mpre/exams/1/results");
    expect(container!.textContent).not.toContain(DAILY_LIMIT_MESSAGE);
  });

  it("any other refusal still reads 'Could not hand the paper in'", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mount(vi.fn(async () => ({ ok: false, reason: "save" })));
    await submit();
    expect(container!.textContent).toContain("Could not hand the paper in");
    expect(container!.textContent).not.toContain(DAILY_LIMIT_MESSAGE);
  });
});
