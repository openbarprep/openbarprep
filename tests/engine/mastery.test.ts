import { describe, it, expect } from "vitest";
import { updateMastery } from "@/lib/engine/mastery";
import { COLD_START_BKT, MASTERY_PRIOR } from "@/lib/engine/params";
import type { BktTopicParams } from "@/lib/engine/types";
import { rng, between } from "./seed";

describe("updateMastery", () => {
  it("stays within [0,1] for random priors, answers and params", () => {
    const r = rng(13579);
    for (let i = 0; i < 2000; i++) {
      const prior = r();
      const correct = r() < 0.5;
      const p: BktTopicParams = {
        p_learn: between(r, 0, 0.5),
        p_slip: between(r, 0.01, 0.4),
        p_guess: between(r, 0.01, 0.4),
      };
      const m = updateMastery(prior, correct, p);
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThanOrEqual(1);
      expect(Number.isNaN(m)).toBe(false);
    }
  });

  it("clamps a prior that arrives outside [0,1]", () => {
    for (const prior of [-5, -0.1, 1.1, 42]) {
      const m = updateMastery(prior, true, COLD_START_BKT);
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThanOrEqual(1);
    }
  });

  it("rises on a correct answer and falls on a wrong one, from 0.5", () => {
    expect(updateMastery(0.5, true, COLD_START_BKT)).toBeGreaterThan(0.5);
    expect(updateMastery(0.5, false, COLD_START_BKT)).toBeLessThan(0.5);
  });

  it("never rates a correct answer below a wrong one from the same prior", () => {
    const r = rng(2468);
    for (let i = 0; i < 2000; i++) {
      const prior = r();
      const p: BktTopicParams = {
        p_learn: between(r, 0, 0.5),
        p_slip: between(r, 0.01, 0.4),
        p_guess: between(r, 0.01, 0.4),
      };
      expect(updateMastery(prior, true, p)).toBeGreaterThanOrEqual(
        updateMastery(prior, false, p) - 1e-9,
      );
    }
  });

  it("climbs toward 1 on a run of correct answers and sinks on a run of wrong ones", () => {
    let up = MASTERY_PRIOR;
    let down = MASTERY_PRIOR;
    for (let i = 0; i < 12; i++) {
      up = updateMastery(up, true, COLD_START_BKT);
      down = updateMastery(down, false, COLD_START_BKT);
    }
    expect(up).toBeGreaterThan(0.9);
    expect(down).toBeLessThan(MASTERY_PRIOR);
    expect(down).toBeGreaterThanOrEqual(0);
  });
});

describe("cold-start params", () => {
  it("holds the documented cold-start values", () => {
    expect(COLD_START_BKT).toEqual({
      p_learn: 0.15,
      p_slip: 0.1,
      p_guess: 0.25,
    });
    expect(MASTERY_PRIOR).toBe(0.3);
  });

  it("keeps p_slip and p_guess below 0.5, which the monotonicity guarantee needs", () => {
    expect(COLD_START_BKT.p_slip).toBeLessThan(0.5);
    expect(COLD_START_BKT.p_guess).toBeLessThan(0.5);
  });
});
