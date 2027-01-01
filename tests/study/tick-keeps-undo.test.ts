/**
 * A tick must not send the page back with its answer.
 *
 * `revalidatePath` inside a server action makes the answer carry the whole
 * page drawn again. For a tick that page has the row done, so it took
 * "Marked done. Undo" off the screen as soon as it arrived, not after its six
 * seconds: at once on a fast line (found on GitHub's run, 25 Dec 2026).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const revalidatePath = vi.fn();
const tickRow = vi.fn(async () => {});
const untickRow = vi.fn(async () => {});

vi.mock("next/cache", () => ({ revalidatePath: (p: string) => revalidatePath(p) }));
vi.mock("next/navigation", () => ({ redirect: () => {} }));
vi.mock("@/lib/supabase/server", () => ({
  currentUser: async () => ({ id: "u1" }),
  supabaseServer: async () => ({}),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/study/repo", () => ({ drizzleRepo: () => ({ tickRow, untickRow }) }));

const { tickRowAction, untickRowAction } = await import("@/app/(study)/[course]/actions");
const ROW = { course: "mpre", plan: "7-day", day: 1, row: 0 };

beforeEach(() => vi.clearAllMocks());

describe("Done and Undo", () => {
  it("a tick is saved, and the page is not sent back with the answer", async () => {
    expect(await tickRowAction(ROW)).toEqual({ ok: true });
    expect(tickRow).toHaveBeenCalledWith("u1", "mpre", "7-day", 1, 0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("taking it back is the same: another row's Undo may still be up", async () => {
    expect(await untickRowAction(ROW)).toEqual({ ok: true });
    expect(untickRow).toHaveBeenCalledWith("u1", "mpre", "7-day", 1, 0);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
