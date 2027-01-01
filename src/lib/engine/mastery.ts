/**
 * Bayesian Knowledge Tracing: one answer at a time, update the probability that
 * the learner knows the topic. Pure; per-topic parameters are injected (see
 * params.ts for the cold-start set). Copied from the earlier app's
 * `packages/engine/src/mastery.ts`.
 *
 * Invariant (property-tested): the result stays in [0,1].
 */

import type { BktTopicParams } from "./types";

export function updateMastery(
  prior: number,
  correct: boolean,
  p: BktTopicParams,
): number {
  const pr = Math.min(1, Math.max(0, prior));
  const pCorrectKnown = 1 - p.p_slip;
  const pCorrectUnknown = p.p_guess;

  const num = correct ? pr * pCorrectKnown : pr * p.p_slip;
  const den = correct
    ? pr * pCorrectKnown + (1 - pr) * pCorrectUnknown
    : pr * p.p_slip + (1 - pr) * (1 - pCorrectUnknown);

  const condKnown = den > 0 ? num / den : pr;
  const post = condKnown + (1 - condKnown) * p.p_learn;
  return Math.min(1, Math.max(0, post));
}
