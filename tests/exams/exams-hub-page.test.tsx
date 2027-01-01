/**
 * The exams list, rendered on the server the way a visit renders it: over
 * the in-memory repository, with the reader, the cookies and the database
 * mocked.
 *
 * What is pinned here is the one moment the page reads (5 Nov lint-rules
 * work): every open sitting on the list is measured against the moment of
 * the visit, which decides "in progress · N min left", "time is up" (the two
 * minutes of grace) and "time ran out".
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { memoryRepo, type StudyRepo } from "@/lib/study/repo";
import {
  EXAM_GRACE_SECONDS,
  EXAM_LIMIT_SECONDS,
  startExam,
} from "@/lib/study/exams";

const ME = "11111111-1111-4111-8111-111111111111";

let repo: StudyRepo = memoryRepo();

vi.mock("next/headers", () => ({ cookies: async () => ({}) }));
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

const { default: ExamsHubPage } = await import(
  "@/app/(study)/[course]/exams/page"
);

async function render(): Promise<string> {
  const page = await ExamsHubPage({ params: Promise.resolve({ course: "mpre" }) });
  return renderToStaticMarkup(page);
}

/** The text of paper `n`'s state cell, tags taken out. */
function state(html: string, n: number): string {
  const row = html.split('class="prac-row exam-row"')[n] ?? "";
  // The cell is the last thing in the row's facts; the row ends at the next
  // row, or at the end of the section.
  const cell = row.split('class="prac-m exam-state">')[1] ?? "";
  return cell
    .split("</section>")[0]
    .replace(/<[^>]*$/, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

beforeEach(() => {
  repo = memoryRepo();
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the exams list", () => {
  it("counts an open sitting's minutes from the moment of the visit", async () => {
    await startExam(repo, ME, "mpre", 1);
    vi.setSystemTime(Date.now() + 30 * 60_000);
    expect(state(await render(), 1)).toBe("in progress · 90 min left · resume");
  });

  it("says the time is up in the two minutes of grace", async () => {
    await startExam(repo, ME, "mpre", 1);
    vi.setSystemTime(Date.now() + (EXAM_LIMIT_SECONDS + 30) * 1000);
    expect(state(await render(), 1)).toBe("time is up · hand in");
  });

  it("says the time ran out once the grace has gone too", async () => {
    await startExam(repo, ME, "mpre", 1);
    vi.setSystemTime(
      Date.now() + (EXAM_LIMIT_SECONDS + EXAM_GRACE_SECONDS + 60) * 1000,
    );
    expect(state(await render(), 1)).toBe("time ran out · hand in or discard");
  });

  it("measures two open sittings against the same moment", async () => {
    const t0 = Date.now();
    await startExam(repo, ME, "mpre", 1);
    vi.setSystemTime(t0 + 10 * 60_000);
    await startExam(repo, ME, "mpre", 2);
    vi.setSystemTime(t0 + 40 * 60_000);
    const html = await render();
    expect(state(html, 1)).toBe("in progress · 80 min left · resume");
    expect(state(html, 2)).toBe("in progress · 90 min left · resume");
  });
});
