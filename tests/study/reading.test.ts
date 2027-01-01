import { describe, it, expect } from "vitest";
import { memoryRepo } from "@/lib/study/repo";
import { chaptersRead } from "@/lib/study/reading";

const U = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const C = "mpre";

/** Nine screens across two chapters, the way the loaders list them. */
const SCREENS: Record<number, string[]> = {
  7: ["7.1", "7.2", "7.3", "7.4", "7.5"],
  8: ["8.1", "8.2", "8.3", "8.4"],
};

describe("chaptersRead", () => {
  it("counts nothing read before anything is read", async () => {
    expect(await chaptersRead(memoryRepo(), U, C, SCREENS)).toEqual([
      { chapter: 7, read: 0, of: 5, done: false },
      { chapter: 8, read: 0, of: 4, done: false },
    ]);
  });

  it("counts two of nine, in the chapters they belong to", async () => {
    const repo = memoryRepo();
    await repo.markRead(U, C, 7, "7.2");
    await repo.markRead(U, C, 8, "8.4");
    expect(await chaptersRead(repo, U, C, SCREENS)).toEqual([
      { chapter: 7, read: 1, of: 5, done: false },
      { chapter: 8, read: 1, of: 4, done: false },
    ]);
  });

  it("is done only when every screen of the chapter is read", async () => {
    const repo = memoryRepo();
    for (const id of SCREENS[8]) await repo.markRead(U, C, 8, id);
    await repo.markRead(U, C, 7, "7.1");
    expect(await chaptersRead(repo, U, C, SCREENS)).toEqual([
      { chapter: 7, read: 1, of: 5, done: false },
      { chapter: 8, read: 4, of: 4, done: true },
    ]);
  });

  it("ignores a read screen that is not one of the chapter's", async () => {
    const repo = memoryRepo();
    await repo.markRead(U, C, 7, "7.9");
    expect(await chaptersRead(repo, U, C, SCREENS)).toEqual([
      { chapter: 7, read: 0, of: 5, done: false },
      { chapter: 8, read: 0, of: 4, done: false },
    ]);
  });

  it("counts this reader's screens and this course's only", async () => {
    const repo = memoryRepo();
    await repo.markRead(OTHER, C, 7, "7.1");
    await repo.markRead(U, "other-course", 7, "7.2");
    expect(await chaptersRead(repo, U, C, SCREENS)).toEqual([
      { chapter: 7, read: 0, of: 5, done: false },
      { chapter: 8, read: 0, of: 4, done: false },
    ]);
  });

  it("lists the chapters in reading order whatever order the keys came in", async () => {
    const rows = await chaptersRead(memoryRepo(), U, C, { 10: ["10.1"], 2: ["2.1"] });
    expect(rows.map((r) => r.chapter)).toEqual([2, 10]);
  });

  it("calls an empty chapter not done rather than done", async () => {
    const rows = await chaptersRead(memoryRepo(), U, C, { 7: [] });
    expect(rows).toEqual([{ chapter: 7, read: 0, of: 0, done: false }]);
  });
});
