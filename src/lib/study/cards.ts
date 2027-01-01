/**
 * Flashcards: rating one card, and what to show next.
 *
 * Two jobs, kept apart. `reviewCard` is the write — it asks the engine where
 * the card goes next and saves that. `dueQueue` is the read — it puts the
 * deck (or a chapter of it) in the order a reader should meet it.
 *
 * As with attempts, every row goes through `StudyRepo`, so the ordering rules
 * are tested against an array and the server passes `drizzleRepo(getDb())`
 * with a `userId` that came from `currentUser()`.
 *
 * The queue order is the earlier app's: missed, then untested, then known.
 * Here that reads as two sorts, in this order:
 *   1. due cards, then cards never rated, then cards rated but not yet due;
 *   2. inside each of those, cards on a rule the reader is currently getting
 *      wrong first, and otherwise the deck's own file order.
 */

import { getCard, getCards, type Card } from "@/lib/content/practice";
import { getQuestionsByTier, TIERS } from "@/lib/content/loaders";
import { dueDateString, emptyCard, review } from "@/lib/engine/scheduling";
import type { CardState, Rating } from "@/lib/engine/types";
import { listMisses } from "./attempts";
import { allHeard, type StudyRepo } from "./repo";

/** A card id that is not in this course's deck. The action turns this into
 * `{ ok: false }`; nothing about it is ever shown to a reader. */
export class UnknownCardError extends Error {
  constructor(course: string, cardId: string) {
    super(`no card ${cardId} in ${course}`);
    this.name = "UnknownCardError";
  }
}

/** Where a card stands after a rating. */
export type ReviewResult = { due: string; state: CardState };

/**
 * Rate one card and save where it lands.
 *
 * `now` is the server's clock, never the browser's. It is clamped forward to
 * the card's own last review because the scheduler measures elapsed time from
 * that moment and throws if asked to look backwards — a clock that has slipped
 * behind (or a replayed request) should schedule as though no time passed, not
 * fail the rating.
 *
 * `tz` is the reader's saved zone, and it decides one thing only: which
 * calendar day the engine's instant is written down as. The stored day is
 * read back against `todayIn(tz)` — by `dueQueue` and `dueCount`, through the
 * `today` their callers work out in the same zone — so the two have to be
 * made in the same zone or a card comes back a day early or a day late.
 *
 * It may be handed in as a promise, and the server action hands one in. The
 * zone lives in the profile table and the card's state lives in another, and
 * neither answer depends on the other: awaited here, beside the row, they are
 * one round trip instead of two on every press of a rating button.
 */
export async function reviewCard(
  repo: StudyRepo,
  userId: string,
  course: string,
  cardId: string,
  rating: Rating,
  tz: string | Promise<string>,
  now: number = Date.now(),
): Promise<ReviewResult> {
  if (!getCard(course, cardId)) throw new UnknownCardError(course, cardId);

  // One row, not this user's whole deck state fetched to pick one entry
  // out of it — that whole-map read is what `cardStates` is for elsewhere.
  //
  // `allHeard`, not `Promise.all`: when the database is not answering both of
  // these fail, and the second rejection would arrive after the first has
  // already been thrown, with nothing listening for it.
  const [saved, zone] = await allHeard([
    repo.cardState(userId, course, cardId),
    Promise.resolve(tz),
  ]);
  const state = saved?.state ?? emptyCard(now);
  const at = Math.max(now, state.last ?? now);

  const next = review(state, rating, at);
  const due = dueDateString(next, zone);
  await repo.upsertCardReview(userId, course, cardId, rating, next, due);
  return { due, state: next };
}

/**
 * Which cards to show, and in what order.
 *
 * `"due"` is the daily queue: only cards that are actually owed today, plus
 * cards never seen. A chapter (`{ chapter: 7 }`) or `"all"` is a browse of a
 * fixed set, so nothing is dropped — cards already known and not yet due just
 * go to the back.
 *
 * `today` is a `YYYY-MM-DD` string and so is a stored due date, so `<=`
 * compares them correctly without parsing either.
 *
 * The zone is already in `today`: every caller works it out with `todayIn` in
 * the reader's own zone (`readPlanContext` on the two card screens, the
 * `today` the summaries are given everywhere else). A `tz` of this function's
 * own would be the same zone applied twice, so the read side takes the day
 * and the write side (`reviewCard`) takes the zone.
 */
export type CardScope = { chapter?: number } | "due" | "all";

/** due today · never rated · rated and not yet due. */
const DUE = 0;
const NEW = 1;
const KNOWN = 2;

export async function dueQueue(
  repo: StudyRepo,
  userId: string,
  course: string,
  scope: CardScope,
  today: string,
  missedRules: Set<string>,
): Promise<Card[]> {
  const pool =
    typeof scope === "string" ? getCards(course) : getCards(course, scope.chapter);
  if (!pool.length) return [];

  const states = await repo.cardStates(userId, course);
  const tier = (card: Card): number => {
    const saved = states[card.id];
    if (!saved) return NEW;
    return saved.due <= today ? DUE : KNOWN;
  };

  // Sort a copy carrying each card's place in the deck, so ties keep file
  // order rather than whatever the engine's sort happens to do.
  const ranked = pool.map((card, index) => ({
    card,
    index,
    tier: tier(card),
    missed: missedRules.has(card.rule) ? 0 : 1,
  }));

  const wanted = scope === "due" ? ranked.filter((r) => r.tier !== KNOWN) : ranked;
  wanted.sort(
    (a, b) => a.tier - b.tier || a.missed - b.missed || a.index - b.index,
  );
  return wanted.map((r) => r.card);
}

/**
 * The rules behind the questions this reader is currently getting wrong.
 *
 * A miss is a question whose latest attempt is wrong (`listMisses`); its
 * `primary_rule` is the rule the card deck labels its cards with, which is
 * what lets the queue float the cards on a shaky rule to the front.
 */
export async function missedRulesFor(
  repo: StudyRepo,
  userId: string,
  course: string,
): Promise<Set<string>> {
  const missed = await listMisses(repo, userId, course);
  if (!missed.length) return new Set();

  // All three tiers the loaders know about — `TIERS`, not a hand-kept list.
  // Sims are the phase 4 exam tier and carry no attempts today, so this is a
  // no-op for now, but sim attempts arrive with exams in phase 4 and must be
  // included in "what the reader is missing" once they do; using the
  // loaders' own list means that happens without this file changing again.
  const rules = new Map<string, string>();
  for (const tier of TIERS)
    for (const q of getQuestionsByTier(course, tier))
      if (q.primary_rule) rules.set(q.id, q.primary_rule);

  const out = new Set<string>();
  for (const id of missed) {
    const rule = rules.get(id);
    if (rule) out.add(rule);
  }
  return out;
}

/**
 * How many of each chapter's cards this reader has rated at least once.
 *
 * One read of the whole deck state, then counted per chapter — the hub prints
 * twenty-four of these numbers and a read apiece would be twenty-four reads
 * for one screen. "Reviewed" is *seen at least once*, not *known*: a card
 * rated Again is still a card this reader has been through, and the number
 * beside a chapter is how much of it they have met.
 */
export async function reviewedByChapter(
  repo: StudyRepo,
  userId: string,
  course: string,
  chapters: number[],
): Promise<Map<number, number>> {
  const states = await repo.cardStates(userId, course);
  const out = new Map<number, number>();
  for (const no of chapters) {
    let n = 0;
    for (const card of getCards(course, no)) if (states[card.id]) n++;
    out.set(no, n);
  }
  return out;
}

/**
 * How many cards are owed today — the count behind a "N due" badge.
 *
 * This is the DUE tier of `dueQueue` alone: a card has to have been reviewed
 * at least once, and its due date has to have arrived. A card never rated is
 * new, not due, and is not counted here, same as it is not counted as "due"
 * in the queue itself.
 */
export async function dueCount(
  repo: StudyRepo,
  userId: string,
  course: string,
  today: string,
): Promise<number> {
  const states = await repo.cardStates(userId, course);
  let n = 0;
  for (const saved of Object.values(states)) if (saved.due <= today) n++;
  return n;
}
