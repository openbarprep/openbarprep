/**
 * The readiness logistic, as a property.
 *
 * Two things are claimed of it and both have to hold for every set of
 * coefficients the fitter could ever produce, not just the hand-set ones in
 * `params.ts`: the answer is a probability, and more mastery is never worse.
 * So the coefficients are fuzzed too, inside the bounds `ReadinessWeights`
 * documents, over the deterministic generator the other engine properties use.
 */

import { describe, it, expect } from "vitest";
import { meanMastery, readiness } from "@/lib/engine/readiness";
import { READINESS } from "@/lib/engine/params";
import type { ReadinessModelParams } from "@/lib/engine/types";
import { rng, between } from "./seed";

/** A model inside the signs the fitter guarantees: the "more is better"
 * features weigh up, and time left to study weighs down. */
function model(r: () => number): ReadinessModelParams {
  return {
    intercept: between(r, -4, 2),
    weights: {
      coverage: between(r, 0, 3),
      mean_mastery: between(r, 0, 4),
      recent_accuracy: between(r, 0, 3),
      days_to_exam: between(r, -0.05, 0),
    },
  };
}

describe("readiness", () => {
  it("is a probability for 200 random draws", () => {
    const r = rng(90210);
    for (let i = 0; i < 200; i++) {
      const p = readiness(
        {
          coverage: r(),
          meanMastery: r(),
          recentAccuracy: r(),
          daysToExam: between(r, 0, 180),
        },
        model(r),
      );
      expect(Number.isNaN(p)).toBe(false);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
    }
  });

  it("never falls as mean mastery rises, over 200 random draws", () => {
    const r = rng(31415);
    for (let i = 0; i < 200; i++) {
      const m = model(r);
      const base = {
        coverage: r(),
        meanMastery: r(),
        recentAccuracy: r(),
        daysToExam: between(r, 0, 180),
      };
      // Two draws, sorted — not `base.meanMastery` against one draw, which
      // collapses to comparing a value with itself whenever the draw is on the
      // wrong side of it. Sorted, every one of the 200 comparisons is between
      // two genuinely different masteries, which the guard below states.
      const [lower, higher] = [r(), r()].sort((x, y) => x - y);
      expect(higher).toBeGreaterThan(lower);
      expect(readiness({ ...base, meanMastery: higher }, m)).toBeGreaterThanOrEqual(
        readiness({ ...base, meanMastery: lower }, m) - 1e-12,
      );
    }
  });

  it("does not overflow on an absurd feature", () => {
    const m: ReadinessModelParams = {
      intercept: 0,
      weights: {
        coverage: 1,
        mean_mastery: 1,
        recent_accuracy: 1,
        days_to_exam: -1,
      },
    };
    const huge = readiness(
      { coverage: 1e6, meanMastery: 1, recentAccuracy: 1, daysToExam: 0 },
      m,
    );
    const tiny = readiness(
      { coverage: 0, meanMastery: 0, recentAccuracy: 0, daysToExam: 1e6 },
      m,
    );
    expect(huge).toBe(1);
    expect(tiny).toBe(0);
  });

  // The shipped coefficients are provisional, but they still have to put a
  // beginner near the floor and a reader who has done the work near the top,
  // or the number on Today is decoration.
  it("separates a standing start from a finished reader with the shipped model", () => {
    const start = readiness(
      { coverage: 0, meanMastery: 0.3, recentAccuracy: 0, daysToExam: 60 },
      READINESS,
    );
    const done = readiness(
      { coverage: 1, meanMastery: 0.9, recentAccuracy: 0.85, daysToExam: 7 },
      READINESS,
    );
    expect(start).toBeLessThan(0.3);
    expect(done).toBeGreaterThan(0.8);
  });
});

describe("meanMastery", () => {
  it("is zero over nothing", () => {
    expect(meanMastery({})).toBe(0);
  });

  it("averages the topics it is given", () => {
    expect(meanMastery({ a: 0.2, b: 0.4, c: 0.9 })).toBeCloseTo(0.5, 10);
  });
});
