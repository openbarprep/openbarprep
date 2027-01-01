/**
 * Readiness: four facts about a reader, through one logistic, into a
 * probability. Pure; the coefficients are injected (see `READINESS` in
 * params.ts). Copied from the earlier app's
 * `packages/engine/src/readiness.ts`, with the imports pointed here.
 *
 * Invariants (property-tested): the result stays in [0,1], and it never falls
 * as mean mastery rises — which holds for every model whose weights honour
 * the signs `ReadinessWeights` documents.
 *
 * What it is NOT: a predicted score, and not a pass probability fitted
 * against anyone's real result. It is a reading of how much of the work is
 * behind the reader and how it has been going, on a 0–100 scale, and the
 * coefficients stay provisional until phase 6 has answers to fit them from.
 */

import type { MasteryState, ReadinessModelParams } from "./types";

export interface ReadinessFeatures {
  /** How much of the book is behind the reader, 0..1. */
  coverage: number;
  /** The mean of the twelve subjects' mastery, 0..1. */
  meanMastery: number;
  /** The share of the recent answers that were right, 0..1. */
  recentAccuracy: number;
  /** Calendar days from today to the exam. */
  daysToExam: number;
}

/** The average of the masteries given, or 0 over none. */
export function meanMastery(m: MasteryState): number {
  const v = Object.values(m);
  if (v.length === 0) return 0;
  return v.reduce((a, b) => a + b, 0) / v.length;
}

export function readiness(
  f: ReadinessFeatures,
  model: ReadinessModelParams,
): number {
  const w = model.weights;
  const z =
    model.intercept +
    w.coverage * f.coverage +
    w.mean_mastery * f.meanMastery +
    w.recent_accuracy * f.recentAccuracy +
    w.days_to_exam * f.daysToExam;
  return 1 / (1 + Math.exp(-z));
}
