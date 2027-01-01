/**
 * Flashcard scheduling and the review queue, over `memoryRepo()`.
 *
 * The cards themselves are the real course files (the deck is content, not a
 * fixture), so a test names a card by its real id; the review rows are an
 * array in memory, so the ordering rules can be driven to any state without a
 * database.
 */

import { describe, it, expect } from "vitest";
import { memoryRepo, type StudyRepo } from "@/lib/study/repo";
import {
  reviewCard,
  dueQueue,
  dueCount,
  missedRulesFor,
  reviewedByChapter,
  UnknownCardError,
} from "@/lib/study/cards";
import { emptyCard } from "@/lib/engine/scheduling";
import { getCards } from "@/lib/content/practice";
import { daysBetween, todayIn } from "@/lib/dates";

const U = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const C = "mpre";

/** A fixed clock, so "tomorrow" is a definite string in every run. */
const NOW = Date.UTC(2026, 8, 13, 12, 0, 0);
const TODAY = new Date(NOW).toISOString().slice(0, 10);
const day = (n: number) =>
  new Date(NOW + n * 86_400_000).toISOString().slice(0, 10);

const NONE = new Set<string>();

/** Put a review row in place directly, to drive the queue to a known state. */
async function seedReview(
  repo: StudyRepo,
  cardId: string,
  due: string,
  userId = U,
) {
  await repo.upsertCardReview(userId, C, cardId, 3, emptyCard(NOW), due);
}

describe("reviewCard", () => {
  it("schedules a new card at least a day out, for every rating", async () => {
    for (const rating of [1, 2, 3, 4] as const) {
      const repo = memoryRepo();
      const { due, state } = await reviewCard(
        repo,
        U,
        C,
        "ch07-k01",
        rating,
        "UTC",
        NOW,
      );
      expect(due > TODAY).toBe(true);
      expect(due).toBe(state.due && new Date(state.due).toISOString().slice(0, 10));
      expect(state.reps).toBe(1);
    }
  });

  it("saves the row under that user and course", async () => {
    const repo = memoryRepo();
    const { due } = await reviewCard(repo, U, C, "ch07-k01", 3, "UTC", NOW);
    const mine = await repo.cardStates(U, C);
    expect(mine["ch07-k01"]).toMatchObject({ due, rating: 3 });
    expect(await repo.cardStates(OTHER, C)).toEqual({});
    expect(await repo.cardStates(U, "other-course")).toEqual({});
  });

  it("replaces the row rather than adding a second one", async () => {
    const repo = memoryRepo();
    await reviewCard(repo, U, C, "ch07-k01", 1, "UTC", NOW);
    await reviewCard(repo, U, C, "ch07-k01", 4, "UTC", NOW + 86_400_000);
    const states = await repo.cardStates(U, C);
    expect(Object.keys(states)).toEqual(["ch07-k01"]);
    expect(states["ch07-k01"].rating).toBe(4);
    expect(states["ch07-k01"].state.reps).toBe(2);
  });

  it("does not throw when the clock runs backwards", async () => {
    const repo = memoryRepo();
    await reviewCard(repo, U, C, "ch07-k01", 3, "UTC", NOW);
    const again = await reviewCard(
      repo,
      U,
      C,
      "ch07-k01",
      3,
      "UTC",
      NOW - 3 * 86_400_000,
    );
    expect(again.due > TODAY).toBe(true);
  });

  it("refuses a card id that is not in the deck", async () => {
    const repo = memoryRepo();
    await expect(
      reviewCard(repo, U, C, "no-such-card", 3, "UTC", NOW),
    ).rejects.toBeInstanceOf(UnknownCardError);
    expect(await repo.cardStates(U, C)).toEqual({});
  });

  it("reads the one card being rated, not this user's whole deck state", async () => {
    const repo = memoryRepo();
    let cardStatesCalls = 0;
    const counting: StudyRepo = {
      ...repo,
      async cardStates(userId, courseId) {
        cardStatesCalls++;
        return repo.cardStates(userId, courseId);
      },
    };
    await reviewCard(counting, U, C, "ch07-k01", 3, "UTC", NOW);
    expect(cardStatesCalls).toBe(0);
  });
});

/**
 * The day a rating is filed under is the reader's day, not the server's.
 *
 * The stored date is read back against `todayIn(tz)` — that is what decides
 * whether a card is owed — so it has to be WRITTEN in the same zone. Made in
 * UTC it was a day out for half the world at any given hour, and a card came
 * back a day early or a day late for as long as it took to be re-rated.
 */
describe("reviewCard files the due day in the reader's zone", () => {
  // 20:00 UTC on the 13th is already 01:30 on the 14th in Kolkata, and still
  // one in the afternoon of the 13th in Los Angeles.
  const EVENING = Date.UTC(2026, 8, 13, 20, 0, 0);

  it("agrees with todayIn for the zone it was given", async () => {
    for (const tz of ["UTC", "Asia/Kolkata", "America/Los_Angeles"]) {
      const repo = memoryRepo();
      const { due, state } = await reviewCard(
        repo,
        U,
        C,
        "ch07-k01",
        3,
        tz,
        EVENING,
      );
      expect(due).toBe(todayIn(tz, state.due));
      // The row on file is the same string, not a second conversion.
      expect((await repo.cardStates(U, C))["ch07-k01"].due).toBe(due);
    }
  });

  // The action hands the zone in as a promise on purpose: it is a read of the
  // profile table, and the first thing `reviewCard` does is read the card's
  // own row out of another. Neither waits for the other.
  it("takes the zone as a promise and reads the row without waiting for it", async () => {
    const repo = memoryRepo();
    let asked = false;
    const counting: StudyRepo = {
      ...repo,
      async cardState(userId, courseId, cardId) {
        asked = true;
        return repo.cardState(userId, courseId, cardId);
      },
    };

    let saysKolkata!: (tz: string) => void;
    const zone = new Promise<string>((go) => {
      saysKolkata = go;
    });

    const rating = reviewCard(counting, U, C, "ch07-k01", 3, zone, EVENING);
    // The row was asked for while the zone was still outstanding.
    expect(asked).toBe(true);

    saysKolkata("Asia/Kolkata");
    const { due, state } = await rating;
    expect(due).toBe(todayIn("Asia/Kolkata", state.due));
  });

  it("is a day ahead in Kolkata of what UTC would have written", async () => {
    const rate = async (tz: string) =>
      (await reviewCard(memoryRepo(), U, C, "ch07-k01", 3, tz, EVENING)).due;
    const utc = await rate("UTC");
    const ist = await rate("Asia/Kolkata");
    const la = await rate("America/Los_Angeles");
    expect(daysBetween(utc, ist)).toBe(1);
    // West of Greenwich the same evening is still the same day.
    expect(la).toBe(utc);
  });
});

describe("dueQueue", () => {
  it('for "due": due cards first, then never-reviewed, and not-due dropped', async () => {
    const repo = memoryRepo();
    const deck = getCards(C);
    const overdue = deck[5].id;
    const dueToday = deck[9].id;
    const later = deck[2].id;
    await seedReview(repo, overdue, day(-4));
    await seedReview(repo, dueToday, TODAY);
    await seedReview(repo, later, day(9));

    const queue = await dueQueue(repo, U, C, "due", TODAY, NONE);
    const ids = queue.map((c) => c.id);
    expect(ids.slice(0, 2)).toEqual([deck[5].id, deck[9].id]);
    expect(ids).not.toContain(later);
    // Everything after the due pair is a card with no review row at all.
    expect(ids).toContain(deck[0].id);
    expect(ids.indexOf(deck[0].id)).toBeGreaterThan(1);
  });

  it("puts a missed rule's cards first inside each tier", async () => {
    const repo = memoryRepo();
    const deck = getCards(C);
    // Two due cards; the second one's rule is the one the reader is missing.
    const first = deck.find((c) => c.rule === "1.6")!;
    const second = deck.find((c) => c.rule === "1.6(a)")!;
    const early = deck.indexOf(first) < deck.indexOf(second) ? first : second;
    const late = early === first ? second : first;
    await seedReview(repo, early.id, day(-1));
    await seedReview(repo, late.id, day(-1));

    const plain = await dueQueue(repo, U, C, "due", TODAY, NONE);
    expect(plain.slice(0, 2).map((c) => c.id)).toEqual([early.id, late.id]);

    const missed = await dueQueue(
      repo,
      U,
      C,
      "due",
      TODAY,
      new Set([late.rule]),
    );
    expect(missed[0].id).toBe(late.id);
  });

  it("a chapter scope carries only that chapter's cards", async () => {
    const repo = memoryRepo();
    const seven = getCards(C, 7).map((c) => c.id);
    const queue = await dueQueue(repo, U, C, { chapter: 7 }, TODAY, NONE);
    expect(queue.map((c) => c.id).sort()).toEqual([...seven].sort());
  });

  it('for a scope: due, then new, then reviewed-but-not-due last', async () => {
    const repo = memoryRepo();
    const seven = getCards(C, 7);
    const notDue = seven[0].id;
    const isDue = seven[3].id;
    await seedReview(repo, notDue, day(20));
    await seedReview(repo, isDue, day(-2));

    const ids = (
      await dueQueue(repo, U, C, { chapter: 7 }, TODAY, NONE)
    ).map((c) => c.id);
    expect(ids[0]).toBe(isDue);
    expect(ids[ids.length - 1]).toBe(notDue);
    expect(ids).toHaveLength(seven.length);
  });

  it("another user's reviews do not move this user's queue", async () => {
    const repo = memoryRepo();
    const deck = getCards(C);
    await seedReview(repo, deck[7].id, day(30), OTHER);
    const ids = (await dueQueue(repo, U, C, "all", TODAY, NONE)).map(
      (c) => c.id,
    );
    expect(ids).toEqual(deck.map((c) => c.id));
  });
});

describe("dueCount", () => {
  it("is 0 for a fresh account", async () => {
    const repo = memoryRepo();
    expect(await dueCount(repo, U, C, TODAY)).toBe(0);
  });

  it("counts a reviewed card whose due date has passed, and not one still ahead", async () => {
    const repo = memoryRepo();
    const deck = getCards(C);
    await seedReview(repo, deck[0].id, day(-1));
    await seedReview(repo, deck[1].id, day(9));
    expect(await dueCount(repo, U, C, TODAY)).toBe(1);
  });
});

describe("missedRulesFor", () => {
  it("gives the primary rule of each question standing wrong", async () => {
    const repo = memoryRepo();
    await repo.insertAttempt({
      userId: U,
      courseId: C,
      questionId: "ch07-e01",
      chosen: "A",
      correct: false,
      mode: "inline",
    });
    const rules = await missedRulesFor(repo, U, C);
    expect(rules.has("1.6(a)")).toBe(true);
  });

  it("is empty when nothing stands wrong", async () => {
    const repo = memoryRepo();
    await repo.insertAttempt({
      userId: U,
      courseId: C,
      questionId: "ch07-e01",
      chosen: "A",
      correct: true,
      mode: "inline",
    });
    expect((await missedRulesFor(repo, U, C)).size).toBe(0);
  });
});

describe("reviewedByChapter", () => {
  it("counts the cards of each chapter this reader has rated", async () => {
    const repo = memoryRepo();
    const ch7 = getCards("mpre", 7);
    const ch8 = getCards("mpre", 8);
    expect(ch7.length).toBeGreaterThan(2);
    await reviewCard(repo, U, C, ch7[0].id, 3, "UTC");
    await reviewCard(repo, U, C, ch7[1].id, 1, "UTC");
    await reviewCard(repo, U, C, ch8[0].id, 4, "UTC");

    const seen = await reviewedByChapter(repo, U, C, [7, 8, 9]);
    // A card rated Again is still a card this reader has met.
    expect(seen.get(7)).toBe(2);
    expect(seen.get(8)).toBe(1);
    // A chapter with nothing rated comes back at zero, not absent: the hub
    // prints a number on every row.
    expect(seen.get(9)).toBe(0);
  });

  it("rating the same card twice is still one card reviewed", async () => {
    const repo = memoryRepo();
    const ch7 = getCards("mpre", 7);
    await reviewCard(repo, U, C, ch7[0].id, 1, "UTC");
    await reviewCard(repo, U, C, ch7[0].id, 3, "UTC");
    expect((await reviewedByChapter(repo, U, C, [7])).get(7)).toBe(1);
  });
});
