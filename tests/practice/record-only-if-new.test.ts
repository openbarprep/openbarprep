/**
 * F3-08: "Add the answers you gave before signing up" sends each one through
 * the existing record action with `onlyIfNew`, so a question already on the
 * account is never filed twice. Over the in-memory repository, with the
 * reader mocked; nothing reaches Supabase or the database.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryRepo, type StudyRepo } from "@/lib/study/repo";
import { getRound } from "@/lib/content/practice";

const ME = "11111111-1111-4111-8111-111111111111";
let repo: StudyRepo = memoryRepo();
let signedIn = true;

vi.mock("@/lib/supabase/server", () => ({
  currentUser: async () => (signedIn ? { id: ME, email: "reader@example.test" } : null),
  hasSupabaseSession: () => true,
  supabaseServer: async () => ({}),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/study/repo", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/study/repo")>();
  return { ...actual, drizzleRepo: () => repo };
});

const { recordAttemptAction } = await import("@/app/(study)/[course]/actions");

const [q] = getRound("mpre", 1);
const wrong = ["A", "B", "C", "D"].find((l) => l !== q.answer)!;
const post = (chosen: string, onlyIfNew?: boolean) => ({
  course: "mpre",
  questionId: q.id,
  chosen,
  mode: "round",
  ...(onlyIfNew === undefined ? {} : { onlyIfNew }),
});

beforeEach(() => {
  repo = memoryRepo();
  signedIn = true;
});

describe("recordAttemptAction with onlyIfNew", () => {
  it("files an answer to a question the account has not answered", async () => {
    expect(await recordAttemptAction(post(q.answer, true))).toEqual({ ok: true, correct: true });
    expect(await repo.attemptsFor(ME, "mpre", [q.id])).toHaveLength(1);
  });

  it("leaves out a question already on the account, and says it did", async () => {
    await recordAttemptAction(post(wrong));
    expect(await recordAttemptAction(post(q.answer, true))).toEqual({
      ok: true,
      correct: true,
      skipped: true,
    });
    const rows = await repo.attemptsFor(ME, "mpre", [q.id]);
    expect(rows).toHaveLength(1);
    // What the account said about the question stands.
    expect(rows[0].chosen).toBe(wrong);
  });

  it("files a question once when Add runs in two tabs at the same moment", async () => {
    // Both posts are in flight together, the way two tabs pressing Add are.
    const [one, two] = await Promise.all([
      recordAttemptAction(post(q.answer, true)),
      recordAttemptAction(post(q.answer, true)),
    ]);
    expect(await repo.attemptsFor(ME, "mpre", [q.id])).toHaveLength(1);
    // One filed it; the other was told it was already on file.
    expect([one, two]).toContainEqual({ ok: true, correct: true });
    expect([one, two]).toContainEqual({ ok: true, correct: true, skipped: true });
  });

  it("is the ordinary record without the flag: every answer is filed", async () => {
    await recordAttemptAction(post(wrong));
    await recordAttemptAction(post(q.answer));
    expect(await repo.attemptsFor(ME, "mpre", [q.id])).toHaveLength(2);
  });

  it("still asks for an account, and still checks the answer against the file", async () => {
    signedIn = false;
    expect(await recordAttemptAction(post(q.answer, true))).toEqual({
      ok: false,
      needsAccount: true,
    });
    signedIn = true;
    expect(await recordAttemptAction({ ...post("Z", true) })).toEqual({
      ok: false,
      reason: "chosen",
    });
  });
});
