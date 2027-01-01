import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  getRounds,
  getRound,
  getSubjectSet,
  getCards,
  getCard,
  subjectOfQuestion,
  readFirstFromSchedules,
} from "@/lib/content/practice";
import { clearContentCache, contentCacheSize } from "@/lib/content/loaders";

beforeEach(() => clearContentCache());

/** Subject 3 of the manifest is Conflicts of interest — chapters 8, 9, 10. */
const CONFLICTS = 3;

describe("getRounds", () => {
  const rounds = getRounds("mpre");

  it("lists the ten bank rounds in number order with their counts", () => {
    expect(rounds.map((r) => r.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(rounds.map((r) => r.count)).toEqual([
      61, 50, 49, 54, 52, 51, 57, 26, 100, 102,
    ]);
    expect(rounds.reduce((n, r) => n + r.count, 0)).toBe(602);
  });

  it("carries the round names from FACTS", () => {
    expect(rounds[0].name).toBe("Confidentiality and privilege");
    expect(rounds[7].name).toBe("Advertising and judicial conduct");
    expect(rounds[8].name).toBe("Mixed round I (extra practice)");
    expect(rounds[9].name).toBe("Mixed round II (extra practice)");
  });

  it("reads the chapter to read first from the schedules table", () => {
    // Rounds 9 and 10 are not in the schedules' round table (no plan
    // schedules them), so they fall back to the last chapter, 24.
    expect(rounds.map((r) => r.readFirst)).toEqual([
      7, 10, 22, 12, 20, 15, 18, 24, 24, 24,
    ]);
  });
});

describe("getRound", () => {
  it("returns the questions of every file of that round, in file order", () => {
    const one = getRound("mpre", 1);
    expect(one).toHaveLength(61);
    // round-01-a.yaml first, then round-01-b.yaml.
    expect(one[0].id).toBe("bank-0001");
    expect(one[0].tier).toBe("bank");
  });

  it("handles a round written as a single file", () => {
    expect(getRound("mpre", 8)).toHaveLength(26);
  });

  it("covers the 602 bank questions exactly once across the ten rounds", () => {
    const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].flatMap((n) =>
      getRound("mpre", n).map((q) => q.id),
    );
    expect(ids).toHaveLength(602);
    expect(new Set(ids).size).toBe(602);
  });

  it("returns nothing for a round that does not exist", () => {
    expect(getRound("mpre", 11)).toEqual([]);
  });
});

describe("getSubjectSet", () => {
  it("draws the default twenty from the subject's chapters", () => {
    const set = getSubjectSet("mpre", CONFLICTS, "seed-a");
    expect(set).toHaveLength(20);
    const chapters = set.map((q) => Number(/ch(\d\d)/.exec(q.chapter)![1]));
    for (const c of chapters) expect([8, 9, 10]).toContain(c);
  });

  it("is the same set in the same order for the same seed", () => {
    const a = getSubjectSet("mpre", CONFLICTS, "seed-a");
    const b = getSubjectSet("mpre", CONFLICTS, "seed-a");
    expect(b.map((q) => q.id)).toEqual(a.map((q) => q.id));
  });

  it("draws a different order for a different seed", () => {
    const a = getSubjectSet("mpre", CONFLICTS, "seed-a");
    const b = getSubjectSet("mpre", CONFLICTS, "seed-b");
    expect(b.map((q) => q.id)).not.toEqual(a.map((q) => q.id));
  });

  it("caps the size at the questions the subject actually has", () => {
    const all = getSubjectSet("mpre", CONFLICTS, "seed-a", 1000);
    expect(all).toHaveLength(122);
    expect(new Set(all.map((q) => q.id)).size).toBe(122);
  });

  it("returns nothing for a subject index off the end", () => {
    expect(getSubjectSet("mpre", 99, "seed-a")).toEqual([]);
  });
});

describe("subjectOfQuestion", () => {
  it("finds the manifest subject the question's chapter belongs to", () => {
    const seven = getRound("mpre", 1).find((q) => q.chapter === "09-ch07.md")!;
    // Client confidentiality — chapters 6 and 7.
    expect(subjectOfQuestion("mpre", seven)).toBe(2);
    const conflicts = getSubjectSet("mpre", CONFLICTS, "seed-a")[0];
    expect(subjectOfQuestion("mpre", conflicts)).toBe(CONFLICTS);
  });
});

describe("getCards", () => {
  it("reads the whole deck", () => {
    expect(getCards("mpre")).toHaveLength(342);
  });

  it("filters to one chapter", () => {
    const seven = getCards("mpre", 7);
    // 26 before Stage 7 part 1, plus the six "may or must?" cards on 7.3.3.
    expect(seven).toHaveLength(32);
    for (const c of seven) expect(c.chapter).toBe("09-ch07.md");
  });

  it("returns nothing for a chapter with no deck", () => {
    expect(getCards("mpre", 99)).toEqual([]);
  });

  it("keeps the fields the player prints", () => {
    const card = getCards("mpre", 7)[0];
    expect(card.section).toBe("7.1");
    expect(card.rule).toBe("1.6(a)");
    expect(card.kind).toBe("rule");
    expect(card.back).toContain("informed consent");
  });
});

describe("getCard", () => {
  it("finds one card by id", () => {
    expect(getCard("mpre", "ch07-k01")!.front).toMatch(/^Under Rule 1\.6\(a\)/);
  });

  it("returns null for an id that is not in the deck", () => {
    expect(getCard("mpre", "ch99-k01")).toBeNull();
  });
});

describe("the cache", () => {
  it("re-parses only after clearContentCache, but never hands out the cached array itself", () => {
    const first = getCards("mpre");
    const second = getCards("mpre");
    // Same parse, different array — a caller can't reach the cache through it.
    expect(second).not.toBe(first);
    expect(second).toEqual(first);
    clearContentCache();
    expect(getCards("mpre")).toHaveLength(342);
  });
});

describe("defensive copies", () => {
  it("does not let sorting getRound's result reorder a later call", () => {
    const first = getRound("mpre", 1);
    const order = first.map((q) => q.id);
    first.sort((a, b) => (a.id < b.id ? 1 : -1));
    expect(getRound("mpre", 1).map((q) => q.id)).toEqual(order);
  });

  it("does not let sorting getCards' result reorder a later call", () => {
    const first = getCards("mpre");
    const order = first.map((c) => c.id);
    first.sort((a, b) => (a.id < b.id ? 1 : -1));
    expect(getCards("mpre").map((c) => c.id)).toEqual(order);
  });

  it("does not let sorting a chapter's getCards result reorder a later call", () => {
    const first = getCards("mpre", 7);
    const order = first.map((c) => c.id);
    first.sort((a, b) => (a.id < b.id ? 1 : -1));
    expect(getCards("mpre", 7).map((c) => c.id)).toEqual(order);
  });

  it("does not let sorting getSubjectSet's result reorder a later call", () => {
    const first = getSubjectSet("mpre", CONFLICTS, "seed-a");
    const order = first.map((q) => q.id);
    first.sort((a, b) => (a.id < b.id ? 1 : -1));
    expect(getSubjectSet("mpre", CONFLICTS, "seed-a").map((q) => q.id)).toEqual(order);
  });
});

describe("getSubjectSet memo growth", () => {
  it("does not grow the content store by one entry per caller seed", () => {
    getSubjectSet("mpre", CONFLICTS, "warm-up"); // prime the memoised pool
    const before = contentCacheSize();
    for (let i = 0; i < 50; i++) getSubjectSet("mpre", CONFLICTS, `seed-${i}`);
    expect(contentCacheSize()).toBe(before);
  });
});

describe("readFirstFromSchedules", () => {
  it("falls back to nothing (so every round reads 24) and warns once when the table is missing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const fake = "# Some other heading\n\nNo rounds table anywhere in here.\n";
      expect(readFirstFromSchedules(fake).size).toBe(0);
      expect(readFirstFromSchedules(fake).size).toBe(0);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("falls back to nothing when the heading is present but its header row is not Round/Read first", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const fake =
        "# The practice bank rounds\n\n" +
        "| Order | Name | Count |\n|---|---|---|\n| 1 | x | 5 |\n";
      expect(readFirstFromSchedules(fake).size).toBe(0);
    } finally {
      warn.mockRestore();
    }
  });

  it("still reads the real table correctly", () => {
    const fake =
      "# The practice bank rounds\n\n" +
      "| Order | Round | Questions | Read first |\n|---|---|---|---|\n" +
      "| 1 | 1 · Confidentiality and privilege | 61 | Ch 7 |\n" +
      "| 2 | 2 · Conflicts I | 50 | Ch 10 |\n";
    const out = readFirstFromSchedules(fake);
    expect(out.get(1)).toBe(7);
    expect(out.get(2)).toBe(10);
  });
});
