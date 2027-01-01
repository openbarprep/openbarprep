import { describe, it, expect } from "vitest";
import { getRound, getRounds, getSubjectSet } from "@/lib/content/practice";
import {
  MIXED_SIZE,
  roundNumber,
  roundRef,
  runQuestionIds,
  runLength,
  runTotalFits,
  subjectSeed,
} from "@/lib/study/runs";

const C = "mpre";
const U = "11111111-1111-4111-8111-111111111111";

describe("subjectSeed", () => {
  it("is the reader's own, and stable across calls", () => {
    expect(subjectSeed(U, 3)).toBe(subjectSeed(U, 3));
    expect(subjectSeed(U, 3)).not.toBe(subjectSeed(U, 4));
    expect(subjectSeed(U, 3)).not.toBe(
      subjectSeed("22222222-2222-4222-8222-222222222222", 3),
    );
  });

  it("gives a visitor one public draw", () => {
    expect(subjectSeed(null, 3)).toBe("visitor");
  });
});

// Which rounds exist is a fact about the files. Written down as `[1-8]` it
// was a second copy of that fact, in two places (the URL and the closing
// check) that a ninth round would have to be remembered in separately.
describe("roundRef", () => {
  const eight = [1, 2, 3, 4, 5, 6, 7, 8];
  const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9];

  it("takes the rounds the course has, and refuses the ones it does not", () => {
    expect(roundRef("3", eight)).toBe(3);
    expect(roundRef("8", eight)).toBe(8);
    expect(roundRef("9", eight)).toBeNull();
  });

  // The point of the change: a course with nine rounds has a round 9.
  it("follows a course that grows a ninth round", () => {
    expect(roundRef("9", nine)).toBe(9);
    expect(roundRef("10", nine)).toBeNull();
  });

  // A ref is written by `String(n)`, so it has exactly one spelling.
  it("refuses a ref that is not the number written plainly", () => {
    for (const bad of ["01", "3.0", "-1", "", " 3", "3 ", "+3", "0x3", "1e1"])
      expect(roundRef(bad, nine)).toBeNull();
  });

  it("refuses a round a course has none of at all", () => {
    expect(roundRef("1", [])).toBeNull();
  });
});

describe("roundNumber", () => {
  it("asks the real course's own list", () => {
    expect(roundNumber(C, "1")).toBe(1);
    // mpre has ten rounds today, and this test moves with the files rather
    // than pinning the number: whatever the last one is, one past it is not
    // a round.
    const last = Math.max(...getRounds(C).map((r) => r.n));
    expect(roundNumber(C, String(last))).toBe(last);
    expect(roundNumber(C, String(last + 1))).toBeNull();
  });
});

describe("runQuestionIds", () => {
  it("is the round, in the round's order", () => {
    const ids = runQuestionIds(C, "round", "3", U);
    expect(ids).toEqual(getRound(C, 3).map((q) => q.id));
    expect(ids!.length).toBeGreaterThan(0);
  });

  it("is the reader's own draw of a mixed set, in its order", () => {
    const ids = runQuestionIds(C, "mixed", "subject-0", U);
    expect(ids).toEqual(
      getSubjectSet(C, 0, subjectSeed(U, 0), MIXED_SIZE).map((q) => q.id),
    );
  });

  it("draws a different twenty for a different reader, the same length", () => {
    const mine = runQuestionIds(C, "mixed", "subject-0", U)!;
    const theirs = runQuestionIds(C, "mixed", "subject-0", null)!;
    // The shuffle is over the whole subject pool and then cut, so two readers
    // sit different questions — which is exactly why the closing check can
    // only work from the LENGTH, and why that length is the same for both.
    expect(mine).not.toEqual(theirs);
    expect(mine.length).toBe(theirs.length);
  });

  it("says nothing for a ref this course does not carry", () => {
    for (const ref of ["0", "11", "01", "3.0", "", "subject-3", "'; drop"])
      expect(runQuestionIds(C, "round", ref, U)).toBeNull();
    for (const ref of ["3", "subject-", "subject-01", "subject-999", "subject--1"])
      expect(runQuestionIds(C, "mixed", ref, U)).toBeNull();
  });
});

describe("runLength", () => {
  it("is the round's length", () => {
    expect(runLength(C, "round", "3")).toBe(getRound(C, 3).length);
  });

  it("does not depend on whose draw it is", () => {
    const anyone = runQuestionIds(C, "mixed", "subject-2", U)!.length;
    expect(runLength(C, "mixed", "subject-2")).toBe(anyone);
  });

  it("is at most the cut", () => {
    expect(runLength(C, "mixed", "subject-0")).toBeLessThanOrEqual(MIXED_SIZE);
  });

  // It is counted, not drawn: no shuffle is run to learn how long a set is.
  // The proof it is still RIGHT is that it agrees with the draw.
  it("agrees with the set a reader is actually given", () => {
    for (let i = 0; i < 12; i++) {
      const ref = `subject-${i}`;
      const drawn = runQuestionIds(C, "mixed", ref, U);
      expect(runLength(C, "mixed", ref)).toBe(drawn === null ? null : drawn.length);
    }
  });

  it("agrees with the round a reader is actually given", () => {
    for (let n = 1; n <= 8; n++)
      expect(runLength(C, "round", String(n))).toBe(
        runQuestionIds(C, "round", String(n), U)!.length,
      );
  });
});

describe("runTotalFits", () => {
  const round = { kind: "round" as const, ref: "3" };
  const mixed = { kind: "mixed" as const, ref: "subject-0" };

  it("takes a round's own length and nothing else", () => {
    const n = runLength(C, "round", "3")!;
    expect(runTotalFits(C, round, n)).toBe(true);
    expect(runTotalFits(C, round, n - 1)).toBe(false);
    expect(runTotalFits(C, round, n + 1)).toBe(false);
    expect(runTotalFits(C, round, 9999)).toBe(false);
  });

  it("takes a mixed set at or under the cut", () => {
    const n = runLength(C, "mixed", "subject-0")!;
    expect(runTotalFits(C, mixed, n)).toBe(true);
    expect(runTotalFits(C, mixed, n - 1)).toBe(true);
    expect(runTotalFits(C, mixed, n + 1)).toBe(false);
  });

  it("refuses a total no run could have", () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])
      expect(runTotalFits(C, round, bad)).toBe(false);
  });

  it("refuses an exam — a paper is graded from the file, not from a post", () => {
    expect(runTotalFits(C, { kind: "exam", ref: "1" }, 50)).toBe(false);
  });

  it("refuses a ref that names nothing", () => {
    expect(runTotalFits(C, { kind: "round", ref: "99" }, 61)).toBe(false);
    expect(runTotalFits(C, { kind: "mixed", ref: "subject-99" }, 20)).toBe(false);
  });
});
