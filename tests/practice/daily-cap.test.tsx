// @vitest-environment jsdom

/**
 * F5-14 in the October audit: one account could post valid answers all day
 * and fill the database. Now an account saves at most 2,000 answers per UTC
 * day; past that nothing is saved and the reader is told in a sentence.
 *
 * Over the in-memory repository with the reader mocked; nothing reaches
 * Supabase or the database.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { memoryRepo, type NewAttempt, type StudyRepo } from "@/lib/study/repo";
import { getRound } from "@/lib/content/practice";
import {
  DAILY_ANSWER_CAP,
  DAILY_LIMIT_MESSAGE,
  DAILY_LIMIT_REASON,
  underDailyCap,
  utcDayStart,
} from "@/lib/study/daily-cap";
import { rememberVisitorAnswer, visitorAnswersFor } from "@/lib/visitor-answers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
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
vi.mock("next/navigation", () => ({
  usePathname: () => "/mpre/practice/rounds/1",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  redirect: () => {
    throw new Error("redirect");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { recordAttemptAction } = await import("@/app/(study)/[course]/actions");
const { QuestionPlayer } = await import("@/components/practice/QuestionPlayer");
const { VisitorAnswersOffer } = await import("@/components/practice/VisitorAnswersOffer");

const [q] = getRound("mpre", 1);

/** `n` answers already on file for `user`, stamped `at`. */
async function fill(n: number, at: Date, user = ME, mode: NewAttempt["mode"] = "inline") {
  for (let i = 0; i < n; i++)
    await repo.insertAttempt({
      userId: user,
      courseId: "mpre",
      questionId: q.id,
      chosen: "A",
      correct: false,
      mode,
      at,
    });
}

async function savedToday(): Promise<number> {
  return repo.countAttemptsSince(ME, ["mpre"], utcDayStart(new Date()));
}

const post = (onlyIfNew?: true) => ({
  course: "mpre",
  questionId: q.id,
  chosen: q.answer,
  mode: "inline",
  ...(onlyIfNew ? { onlyIfNew } : {}),
});

beforeEach(() => {
  repo = memoryRepo();
  window.localStorage.clear();
});

describe("the day", () => {
  it("starts at 00:00 UTC", () => {
    expect(utcDayStart(new Date("2026-10-09T23:59:59.999Z")).toISOString()).toBe(
      "2026-10-09T00:00:00.000Z",
    );
    // 02:00 in Kolkata is still the 8th in UTC.
    expect(utcDayStart(new Date("2026-10-09T02:00:00+05:30")).toISOString()).toBe(
      "2026-10-08T00:00:00.000Z",
    );
  });

  it("the limit is 2,000, and the message says so", () => {
    expect(DAILY_ANSWER_CAP).toBe(2000);
    expect(DAILY_LIMIT_MESSAGE).toContain("2,000");
  });

  it("the message names the reset in a way true for every time zone", () => {
    // The day is the UTC day: in New York it starts again the same evening,
    // so "tomorrow" or "today" would be wrong there (check round 2, finding 4).
    expect(DAILY_LIMIT_MESSAGE).toContain("until it resets at midnight UTC.");
    expect(DAILY_LIMIT_MESSAGE).not.toMatch(/tomorrow|today/i);
    // One sentence.
    expect(DAILY_LIMIT_MESSAGE.match(/\./g)).toHaveLength(1);
  });
});

describe("underDailyCap", () => {
  const now = new Date("2026-10-09T12:00:00Z");

  it("under: 1,999 today leaves room for one more", async () => {
    await fill(1999, new Date("2026-10-09T01:00:00Z"));
    expect(await underDailyCap(repo, ME, ["mpre"], now)).toBe(true);
  });

  it("at: 2,000 today is the limit", async () => {
    await fill(2000, new Date("2026-10-09T01:00:00Z"));
    expect(await underDailyCap(repo, ME, ["mpre"], now)).toBe(false);
  });

  it("over: 2,001 today (an exam paper can carry a reader past it) is refused too", async () => {
    await fill(2001, new Date("2026-10-09T01:00:00Z"), ME, "exam");
    expect(await underDailyCap(repo, ME, ["mpre"], now)).toBe(false);
  });

  it("yesterday's answers and another reader's do not count", async () => {
    await fill(2000, new Date("2026-10-08T23:59:59Z"));
    await fill(2000, new Date("2026-10-09T01:00:00Z"), OTHER);
    expect(await underDailyCap(repo, ME, ["mpre"], now)).toBe(true);
  });

  it("an answer stamped exactly at 00:00 UTC is today's", async () => {
    await fill(2000, new Date("2026-10-09T00:00:00Z"));
    expect(await underDailyCap(repo, ME, ["mpre"], now)).toBe(false);
  });
});

describe("recordAttemptAction and the limit", () => {
  it("under the limit: saved", async () => {
    await fill(1999, new Date());
    expect(await recordAttemptAction(post())).toEqual({ ok: true, correct: true });
    expect(await savedToday()).toBe(2000);
  });

  it("at the limit: nothing saved, and the reason says why", async () => {
    await fill(2000, new Date());
    expect(await recordAttemptAction(post())).toEqual({ ok: false, reason: DAILY_LIMIT_REASON });
    expect(await savedToday()).toBe(2000);
  });

  it("over the limit: nothing saved", async () => {
    await fill(2001, new Date(), ME, "exam");
    expect(await recordAttemptAction(post())).toEqual({ ok: false, reason: DAILY_LIMIT_REASON });
    expect(await savedToday()).toBe(2001);
  });

  it("the Add road (answers from before sign-up) is held to the same limit", async () => {
    await fill(2000, new Date(), OTHER);
    // Another reader's 2,000 do not stop this one.
    expect(await recordAttemptAction(post(true))).toEqual({ ok: true, correct: true });
    repo = memoryRepo();
    await fill(2000, new Date());
    expect(await recordAttemptAction(post(true))).toEqual({ ok: false, reason: DAILY_LIMIT_REASON });
    expect(await savedToday()).toBe(2000);
  });
});

/* ── what the reader sees ─────────────────────────────────────────────── */

let box: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: React.ReactNode) {
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
  act(() => root!.render(node));
  return box;
}

afterEach(() => {
  act(() => root?.unmount());
  box?.remove();
  root = null;
  box = null;
});

const buttonNamed = (name: string) =>
  [...box!.querySelectorAll("button")].find((b) => b.textContent?.trim() === name) ?? null;

describe("the question card", () => {
  it("says the day's limit is reached, in a plain sentence, instead of 'Recorded'", async () => {
    const el = mount(
      <QuestionPlayer
        questions={[q]}
        mode="inline"
        signedIn
        onAnswer={async () => ({ dailyLimit: true })}
      />,
    );
    act(() => el.querySelector<HTMLButtonElement>('[role="radio"]')!.click());
    await act(async () => buttonNamed("Check")!.click());
    expect(el.textContent).toContain(DAILY_LIMIT_MESSAGE);
    expect(el.textContent).not.toContain("Recorded");
    expect(el.textContent).not.toContain("Could not save this answer.");
  });
});

describe("the Add offer", () => {
  it("stops at the limit and keeps every answer not yet added", async () => {
    const ids = getRound("mpre", 1).slice(0, 6).map((x) => x.id);
    for (const id of ids)
      rememberVisitorAnswer({ course: "mpre", questionId: id, chosen: "A", mode: "round" });
    let calls = 0;
    const record = vi.fn(async () => {
      calls++;
      // The first answer goes in; the account is at its limit after that.
      return calls === 1
        ? ({ ok: true, correct: false } as const)
        : ({ ok: false, reason: DAILY_LIMIT_REASON } as const);
    });
    const el = mount(<VisitorAnswersOffer course="mpre" record={record} />);
    await act(async () => {
      buttonNamed("Add")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(el.textContent).toContain(DAILY_LIMIT_MESSAGE);
    // The offer comes back on the next page load, which may be the same day,
    // so the line promises only that (check round 1, finding 4).
    expect(el.textContent).toContain("The rest stay in this browser and are offered again on your next visit.");
    expect(el.textContent).not.toContain("offered again then");
    // At most the first answer was added; every other one is still kept.
    const left = visitorAnswersFor("mpre").map((a) => a.questionId);
    expect(left.length).toBeGreaterThanOrEqual(ids.length - 1);
    expect(record.mock.calls.length).toBeLessThan(ids.length);
  });
});

/**
 * The two screens the December audit found with no test of the sentence
 * (BE-26): a bank round, and the run through the misses. Each hears the
 * reason from the action and has to turn it into the sentence, not into
 * "Could not save this answer."
 */
describe("a bank round", () => {
  it("says the day's limit is reached under the answer", async () => {
    const { Runner } = await import("@/components/practice/Runner");
    const round = getRound("mpre", 1).slice(0, 2);
    const onRecord = vi.fn(async () => ({ ok: false, reason: DAILY_LIMIT_REASON }) as const);
    const el = mount(
      <Runner
        course="mpre"
        mode="round"
        name="Round 1"
        rail={{ kicker: "Round 1", name: "Round 1", note: "" }}
        questions={round}
        signedIn
        sessionId="6f1d2c3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f"
        onRecord={onRecord}
        backHref="/mpre/practice"
        missesHref="/mpre/practice/misses"
      />,
    );
    act(() => el.querySelector<HTMLButtonElement>('[role="radio"]')!.click());
    await act(async () => buttonNamed("Check")!.click());
    expect(onRecord).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain(DAILY_LIMIT_MESSAGE);
    expect(el.textContent).not.toContain("Recorded");
    expect(el.textContent).not.toContain("Could not save this answer.");
  });
});

describe("the run through the misses", () => {
  it("says the day's limit is reached under the answer", async () => {
    const { MissesRunner } = await import("@/components/practice/MissesRunner");
    const onRecord = vi.fn(async () => ({ ok: false, reason: DAILY_LIMIT_REASON }) as const);
    const el = mount(
      <MissesRunner course="mpre" questions={[q]} signedIn onRecord={onRecord}>
        <p>the list</p>
      </MissesRunner>,
    );
    // The list first; one press starts the run.
    await act(async () => el.querySelector<HTMLButtonElement>("button.miss-go")!.click());
    act(() => el.querySelector<HTMLButtonElement>('[role="radio"]')!.click());
    await act(async () => buttonNamed("Check")!.click());
    expect(onRecord).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain(DAILY_LIMIT_MESSAGE);
    expect(el.textContent).not.toContain("Recorded");
    expect(el.textContent).not.toContain("Could not save this answer.");
  });
});
