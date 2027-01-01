/**
 * Spaced-repetition scheduling: real FSRS via ts-fsrs, kept behind the same
 * small signature (emptyCard / review / CardState / Rating) the rest of the app
 * uses. Copied from the earlier app's `packages/engine/src/scheduling.ts`;
 * `dueDateString` is new here, and the deadline-ordering helper from that file
 * is not carried over.
 *
 * Config:
 *  - enable_short_term:false — no sub-day (re)learning steps, so a card's whole
 *    state collapses to New|Review and need not be persisted in CardState;
 *    every interval is day-scale (>= 1 day), which keeps the "due strictly in
 *    the future" invariant true for every rating.
 *  - enable_fuzz:false — deterministic scheduling (same input -> same due).
 *
 * ts-fsrs is MIT-licensed.
 *
 * Invariant (property-tested): a reviewed card is always due strictly in the
 * future.
 */

import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  State,
  type Card,
  type Grade,
} from "ts-fsrs";
import { todayIn } from "@/lib/dates";
import type { CardState, Rating } from "./types";

const scheduler = fsrs(
  generatorParameters({ enable_short_term: false, enable_fuzz: false }),
);

// engine Rating (1..4) -> ts-fsrs grade enum (Again/Hard/Good/Easy share these values).
const GRADE: Record<Rating, Grade> = {
  1: 1 as Grade, // Again
  2: 2 as Grade, // Hard
  3: 3 as Grade, // Good
  4: 4 as Grade, // Easy
};

function toFsrs(card: CardState): Card {
  return {
    due: new Date(card.due),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: 0, // recomputed by ts-fsrs from last_review vs. now
    scheduled_days: 0,
    learning_steps: 0,
    reps: card.reps,
    lapses: card.lapses,
    // With short-term steps disabled there is no Learning/Relearning state to track.
    state: card.reps === 0 && card.last == null ? State.New : State.Review,
    last_review: card.last != null ? new Date(card.last) : undefined,
  };
}

function fromFsrs(card: Card): CardState {
  return {
    due: card.due.getTime(),
    stability: card.stability,
    difficulty: card.difficulty,
    reps: card.reps,
    lapses: card.lapses,
    last: card.last_review ? card.last_review.getTime() : null,
  };
}

export function emptyCard(now: number): CardState {
  return fromFsrs(createEmptyCard(new Date(now)));
}

export function review(
  card: CardState,
  rating: Rating,
  now: number,
): CardState {
  const { card: next } = scheduler.next(
    toFsrs(card),
    new Date(now),
    GRADE[rating],
  );
  return fromFsrs(next);
}

/**
 * The card's due day as a `YYYY-MM-DD` calendar string in the reader's zone.
 *
 * The engine works in epoch milliseconds; the database stores `card_reviews.due`
 * as a calendar date. This is the conversion at that boundary, and the zone it
 * is made in has to be the reader's own, because the day it produces is
 * compared against the reader's own `today` — `todayIn(tz)` — and nothing
 * else. Made in UTC it was a day out whenever the reader's clock and UTC were
 * not on the same date, and the two halves of that drift point opposite ways.
 *
 * East of Greenwich it is the early morning: a reader in Kolkata (UTC+5:30)
 * rating at 02:00 is at 20:30 the previous day in UTC, so the day written was
 * YESTERDAY's by their calendar and the card came back a day EARLY.
 *
 * West of it it is the evening: a reader in New York rating at 20:00 is
 * already past midnight in UTC, so the day written was TOMORROW's by their
 * calendar and the card came back a day LATE.
 *
 * `tz` is the zone saved at onboarding, or `"UTC"` for a reader who has none.
 * A zone Intl does not know falls back to UTC inside `todayIn` rather than
 * throwing.
 */
export function dueDateString(card: CardState, tz: string): string {
  return todayIn(tz, card.due);
}
