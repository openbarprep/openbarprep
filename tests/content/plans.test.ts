import { describe, it, expect, beforeEach } from "vitest";
import { parsePlans, getPlans, getPlan, type Block, type Plan } from "@/lib/content/plans";
import { type Facts } from "@/lib/content/facts";
import { clearContentCache } from "@/lib/content/loaders";

beforeEach(() => clearContentCache());

const plans = () => getPlans("mpre");
const timed = (): Plan[] => plans().filter((p) => p.id !== "self-paced");

const blocksOf = (p: Plan) => p.days.flatMap((d) => d.blocks);
const of = <K extends Block["kind"]>(p: Plan, kind: K) =>
  blocksOf(p).filter((b): b is Extract<Block, { kind: K }> => b.kind === kind);

describe("getPlans", () => {
  it("lists the manifest's four plans, the three timed ones and self-paced", () => {
    expect(plans().map((p) => p.id)).toEqual(["7-day", "14-day", "1-month", "self-paced"]);
    expect(plans().map((p) => p.name)).toEqual([
      "7-day plan",
      "14-day plan",
      "1-month plan",
      "Self-paced",
    ]);
  });

  it("carries one row per day: 7, 14 and 30 days", () => {
    expect(timed().map((p) => p.days.length)).toEqual([7, 14, 30]);
    for (const p of timed()) {
      expect(p.days.map((d) => d.day)).toEqual(
        Array.from({ length: p.days.length }, (_, i) => i + 1),
      );
    }
  });

  it("totals the Time column to the minutes the plans' own openers state", () => {
    const total = (p: Plan) => p.days.reduce((n, d) => n + d.minutes, 0);
    expect(timed().map(total)).toEqual([2920, 3101, 3282]);
  });

  it("takes the hours and the per-day clock from FACTS", () => {
    expect(timed().map((p) => p.hoursTotal)).toEqual([49, 52, 55]);
    expect(timed().map((p) => p.perDay)).toEqual(["6 h 57 m", "3 h 42 m", "1 h 49 m"]);
  });

  it("gives self-paced no days and no clock", () => {
    const self = getPlan("mpre", "self-paced")!;
    expect(self.days).toEqual([]);
    expect(self.hoursTotal).toBe(0);
    expect(self.perDay).toBe("no clock");
  });
});

describe("getPlan", () => {
  it("finds a plan by its manifest id", () => {
    expect(getPlan("mpre", "14-day")?.name).toBe("14-day plan");
    expect(getPlan("mpre", "1-month")?.days).toHaveLength(30);
  });

  it("returns null for an id no plan carries", () => {
    expect(getPlan("mpre", "3-day")).toBeNull();
    expect(getPlan("mpre", "")).toBeNull();
  });
});

describe("the reading", () => {
  it("reads all 24 chapters exactly once in every plan", () => {
    for (const p of timed()) {
      const read = of(p, "read").flatMap((b) => b.chapters);
      expect([...read].sort((a, b) => a - b)).toEqual(
        Array.from({ length: 24 }, (_, i) => i + 1),
      );
    }
  });

  it("sets each chapter-end block on the same day's read chapters", () => {
    for (const p of timed()) {
      for (const day of p.days) {
        const read = day.blocks.filter((b) => b.kind === "read").flatMap((b) => b.chapters);
        for (const end of day.blocks.filter((b) => b.kind === "chapter-end")) {
          expect(end.chapters).toEqual(read);
          expect(end.count).toBe(10 * read.length);
        }
      }
    }
  });

  it("expands the out-of-order ranges of the 7-day plan's second day", () => {
    const day2 = getPlan("mpre", "7-day")!.days[1];
    expect(day2.blocks[0]).toEqual({
      kind: "read",
      chapters: [10, 13, 14, 15, 11, 12, 16, 17],
      minutes: 96,
    });
  });
});

describe("the practice bank", () => {
  it("places 400 questions in every plan", () => {
    for (const p of timed()) {
      expect(of(p, "round").reduce((n, b) => n + b.count, 0)).toBe(400);
    }
  });

  it("places each of the eight rounds once, whole or as both halves", () => {
    for (const p of timed()) {
      const halves = new Map<number, (string | null)[]>();
      for (const b of of(p, "round")) {
        halves.set(b.round, [...(halves.get(b.round) ?? []), b.half]);
      }
      expect([...halves.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      for (const [round, parts] of halves) {
        expect([[null], ["first", "second"]], `round ${round} of ${p.id}`).toContainEqual(parts);
      }
    }
  });

  it("reads a round whose name carries commas", () => {
    // "Round 5 · Fees, trust accounting, withdrawal, sale, first half · 26 q"
    const day22 = getPlan("mpre", "1-month")!.days[21];
    expect(day22.blocks).toContainEqual({
      kind: "round",
      round: 5,
      half: "first",
      count: 26,
    });
  });
});

describe("the practice exams", () => {
  it("sits 2, 3 and 4 exams, each with its explanations", () => {
    expect(timed().map((p) => of(p, "exam").length)).toEqual([2, 3, 4]);
    for (const p of timed()) {
      const exams = of(p, "exam").map((b) => b.exam);
      expect(exams).toEqual(Array.from({ length: exams.length }, (_, i) => i + 1));
      expect(of(p, "explanations").map((b) => b.exam)).toEqual(exams);
      for (const b of of(p, "exam")) {
        expect(b.count).toBe(60);
        expect(b.minutes).toBe(120);
      }
      for (const b of of(p, "explanations")) expect(b.minutes).toBe(60);
    }
  });
});

describe("the recall column", () => {
  it("places the wrong-card run once in every plan", () => {
    for (const p of timed()) {
      const wrong = of(p, "cards").filter((b) => b.chapters === "wrong");
      expect(wrong).toEqual([{ kind: "cards", chapters: "wrong", count: 110 }]);
    }
  });

  it("names the part of each product read, and leaves the one-sheet without one", () => {
    const last = getPlan("mpre", "7-day")!.days[6];
    expect(last.blocks.filter((b) => b.kind === "product")).toEqual([
      { kind: "product", product: "review-sheet", part: "ch 13–24", minutes: 10 },
      { kind: "product", product: "one-sheet", part: null, minutes: 20 },
      { kind: "product", product: "strategy", part: "second read", minutes: 15 },
    ]);
    expect(getPlan("mpre", "7-day")!.days[0].blocks).toContainEqual({
      kind: "product",
      product: "strategy",
      part: "first read",
      minutes: 25,
    });
  });
});

describe("a day, cell by cell", () => {
  it("reads day 4 of the 7-day plan as three rounds and a card run", () => {
    expect(getPlan("mpre", "7-day")!.days[3]).toEqual({
      day: 4,
      minutes: 424,
      blocks: [
        { kind: "round", round: 1, half: null, count: 61 },
        { kind: "round", round: 2, half: null, count: 50 },
        { kind: "round", round: 6, half: "first", count: 26 },
        { kind: "cards", chapters: [18, 19, 20], count: 31 },
      ],
    });
  });

  it("reads day 1 of the 7-day plan in column order: read, questions, recall", () => {
    expect(getPlan("mpre", "7-day")!.days[0]).toEqual({
      day: 1,
      minutes: 459,
      blocks: [
        { kind: "read", chapters: [1, 2, 3, 4, 5, 6, 7, 8, 9], minutes: 164 },
        { kind: "chapter-end", chapters: [1, 2, 3, 4, 5, 6, 7, 8, 9], count: 90 },
        { kind: "product", product: "strategy", part: "first read", minutes: 25 },
      ],
    });
  });

  it("leaves a day with two em-dashed cells with only its questions", () => {
    const day10 = getPlan("mpre", "14-day")!.days[9];
    expect(day10.blocks.map((b) => b.kind)).toEqual(["round", "round", "explanations"]);
    expect(day10.minutes).toBe(300);
  });
});

/* ── parsePlans on its own ─────────────────────────────────────────────── */

const FACTS = {
  plans: {
    "7": { hours: 51, per_day_h: 7, per_day_m: 14 },
    "14": { hours: 53, per_day_h: 3, per_day_m: 49 },
    "30": { hours: 56, per_day_h: 1, per_day_m: 52 },
  },
} as unknown as Facts;

const HEADER = "| Day | Read | Questions | Recall | Time |\n|---|---|---|---|---|";

/** A schedules file with one row in each plan, so a single cell can be varied. */
function schedules(sevenDayRow: string): string {
  const fine = "| 1 | Ch 1 · 23 min | Chapter-end · 10 q | One-sheet · 20 min | 53 min |";
  return [
    "# The reading order",
    "",
    "# The 7-day plan",
    "",
    HEADER,
    sevenDayRow,
    "",
    "# The 14-day plan",
    "",
    HEADER,
    fine,
    "",
    "# The 1-month plan",
    "",
    HEADER,
    fine,
    "",
    "# The final two days",
    "",
  ].join("\n");
}

describe("parsePlans", () => {
  it("throws with the plan, the day and the text of an item it cannot read", () => {
    const row = "| 4 | — | Frisbee golf · 3 q | — | 26 min |";
    expect(() => parsePlans(schedules(row), FACTS)).toThrow(/7-day plan/);
    expect(() => parsePlans(schedules(row), FACTS)).toThrow(/day 4/);
    expect(() => parsePlans(schedules(row), FACTS)).toThrow(/Frisbee golf · 3 q/);
  });

  it("throws on an unreadable recall item too", () => {
    const row = "| 2 | — | — | Tarot, ch 1–3 · 12 min | 26 min |";
    expect(() => parsePlans(schedules(row), FACTS)).toThrow(/Tarot, ch 1–3 · 12 min/);
  });

  it("throws on a chapter-end set with no chapters read that day", () => {
    const row = "| 3 | — | Chapter-end · 10 q | — | 26 min |";
    expect(() => parsePlans(schedules(row), FACTS)).toThrow(/day 3/);
  });

  it("throws on an exam that is not the 60-question, 120-minute one", () => {
    const row = "| 1 | — | Practice exam 1 · 70 q in 140 min | — | 140 min |";
    expect(() => parsePlans(schedules(row), FACTS)).toThrow(/Practice exam 1/);
  });

  it("throws when a plan's heading is gone", () => {
    const md = schedules("| 1 | — | — | — | 0 min |").replace("# The 14-day plan", "# Notes");
    expect(() => parsePlans(md, FACTS)).toThrow(/14-day plan/);
  });

  it("reads a day whose every cell is an em dash as a day with no blocks", () => {
    const parsed = parsePlans(schedules("| 1 | — | — | — | 0 min |"), FACTS);
    expect(parsed[0].days).toEqual([{ day: 1, blocks: [], minutes: 0 }]);
  });
});
