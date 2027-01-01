/**
 * Engine contracts. Pure data; no DB, no UI, no network.
 *
 * Copied from the earlier app's `packages/engine/src/types.ts` and trimmed to
 * the three types this site uses: a flashcard's scheduling state, a review
 * rating, and the per-topic knowledge-tracing parameters. The item/IRT/readiness
 * contracts from that file are not carried over, because nothing here consumes
 * them yet.
 */

export type TopicId = string;

export interface CardState {
  due: number; // epoch ms
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  last: number | null; // epoch ms of the last review, null while the card is new
}

export type Rating = 1 | 2 | 3 | 4; // Again / Hard / Good / Easy

export type MasteryState = Record<TopicId, number>; // 0..1 per topic

/**
 * BKT per-topic parameters. Preconditions the caller must honour (the
 * monotonicity guarantee in mastery.ts depends on them):
 *  - every field in (0,1);
 *  - p_slip < 0.5 AND p_guess < 0.5, so P(correct | known) = 1 - p_slip exceeds
 *    P(correct | unknown) = p_guess, and a correct answer never lowers mastery
 *    relative to an incorrect one.
 *
 * `p_init` was the starting prior in the earlier app, where it travelled with
 * the fitted parameters. Here the prior is a single site-wide constant
 * (`MASTERY_PRIOR` in params.ts), so the field is optional and `updateMastery`
 * ignores it.
 */
export interface BktTopicParams {
  p_init?: number;
  p_learn: number;
  p_slip: number;
  p_guess: number;
}

/**
 * Readiness logistic coefficients, carried over from the earlier app.
 *
 * Producer-guaranteed preconditions — the offline fitter constrains the signs
 * so the score behaves monotonically in the "more is better" features, and
 * `readiness.ts` relies on it (see the property test):
 *  - `coverage`, `mean_mastery` and `recent_accuracy` are >= 0: more is never
 *    worse;
 *  - `days_to_exam` is <= 0: more time left, not yet spent, is never better.
 *
 * The site has no fitter yet, so the one set it ships is hand-held in
 * `params.ts` and honours the same bounds.
 */
export interface ReadinessWeights {
  coverage: number;
  mean_mastery: number;
  recent_accuracy: number;
  days_to_exam: number;
}

export interface ReadinessModelParams {
  intercept: number;
  weights: ReadinessWeights;
}
