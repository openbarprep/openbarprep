/**
 * Cold-start model parameters: knowledge tracing, and readiness.
 *
 * The earlier app fitted these from a large response set. This site has no
 * response set yet, so every topic uses one hand-set cold-start group and
 * readiness uses one hand-set logistic, until there is enough data to fit
 * real ones. Every constant here sits behind a pure function — `updateMastery`
 * and `readiness` — and can be replaced without touching the maths.
 */

import type { BktTopicParams, ReadinessModelParams } from "./types";

/**
 * p_learn: chance the learner picks the topic up from one exposure.
 * p_slip:  chance a learner who knows it answers wrong anyway.
 * p_guess: chance a learner who does not know it answers right anyway
 *          (a four-choice question, so a blind guess is 0.25).
 */
export const COLD_START_BKT: BktTopicParams = {
  p_learn: 0.15,
  p_slip: 0.1,
  p_guess: 0.25,
};

/** Where a topic's mastery starts, before the learner has answered anything. */
export const MASTERY_PRIOR = 0.3;

/**
 * The readiness logistic's coefficients: provisional; recalibrate in phase 6
 * from real attempts.
 *
 * Hand-set rather than fitted, because fitting them needs a body of answers
 * with a known outcome behind each reader and there is none yet. The signs
 * are the ones `ReadinessWeights` documents, the sizes are chosen so the one
 * number on Today behaves: a reader at a standing start (nothing read, every
 * subject at the 0.3 prior, nothing answered) reads 19%, and a reader who has
 * read the book and is answering four in five correctly reads 93%.
 * `days_to_exam` is zero — a countdown is not evidence about what a reader
 * knows, and until it is fitted a made-up weight on it would move the number
 * for a reason the reader did not cause.
 */
export const READINESS: ReadinessModelParams = {
  intercept: -2.2,
  weights: {
    coverage: 1.6,
    mean_mastery: 2.4,
    recent_accuracy: 1.6,
    days_to_exam: 0,
  },
};
