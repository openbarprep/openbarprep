import { describe, it, expect } from "vitest";
import {
  emptyCard,
  review,
  dueDateString,
} from "@/lib/engine/scheduling";
import type { Rating } from "@/lib/engine/types";
import { rng, between } from "./seed";

const RATINGS: Rating[] = [1, 2, 3, 4];
const DAY_MS = 24 * 60 * 60 * 1000;

describe("emptyCard", () => {
  it("starts a card with no reps, no lapses and no last review", () => {
    const now = Date.UTC(2026, 8, 13);
    const card = emptyCard(now);
    expect(card.reps).toBe(0);
    expect(card.lapses).toBe(0);
    expect(card.last).toBeNull();
    expect(card.due).toBe(now);
  });
});

describe("review", () => {
  it("leaves a fresh card due strictly in the future for every rating, over many nows", () => {
    const r = rng(20260913);
    for (let i = 0; i < 500; i++) {
      const now = Math.floor(between(r, 0, 4e12));
      for (const rating of RATINGS) {
        const next = review(emptyCard(now), rating, now);
        expect(next.due).toBeGreaterThan(now);
      }
    }
  });

  it("leaves a reviewed card due strictly in the future for every rating, over many nows", () => {
    const r = rng(777);
    for (let i = 0; i < 300; i++) {
      const start = Math.floor(between(r, 1e11, 4e12));
      // Walk a card forward a few reviews, then assert the invariant again.
      let card = review(emptyCard(start), 3, start);
      card = review(card, 2, card.due);
      for (const rating of RATINGS) {
        const at = card.due + Math.floor(between(r, 0, 30 * DAY_MS));
        const next = review(card, rating, at);
        expect(next.due).toBeGreaterThan(at);
      }
    }
  });

  it("is deterministic: the same input gives the same output", () => {
    const now = 1_700_000_000_000;
    const card = emptyCard(now);
    expect(review(card, 3, now)).toEqual(review(card, 3, now));
  });

  it("counts reps, and counts a lapse when a learned card is rated Again", () => {
    const now = 1_700_000_000_000;
    const good = review(emptyCard(now), 3, now);
    expect(good.reps).toBe(1);
    expect(good.lapses).toBe(0);
    const lapsed = review(good, 1, good.due);
    expect(lapsed.reps).toBe(2);
    expect(lapsed.lapses).toBe(1);
  });

  it("gives Again lower stability than Good from the same state, over many states", () => {
    const r = rng(4242);
    for (let i = 0; i < 200; i++) {
      const start = Math.floor(between(r, 1e11, 4e12));
      let card = emptyCard(start);
      const reps = 1 + Math.floor(between(r, 0, 3));
      for (let j = 0; j < reps; j++) {
        card = review(card, 3, card.due);
      }
      const at = card.due;
      expect(review(card, 1, at).stability).toBeLessThan(
        review(card, 3, at).stability,
      );
    }
  });

  it("lengthens the interval with each repeated Good rating", () => {
    const start = Date.UTC(2026, 0, 1);
    let card = review(emptyCard(start), 3, start);
    let previous = card.due - start;
    for (let i = 0; i < 8; i++) {
      const at = card.due;
      card = review(card, 3, at);
      const interval = card.due - at;
      expect(interval).toBeGreaterThan(previous);
      previous = interval;
    }
  });

  it("never schedules Again later than Easy from the same state", () => {
    const r = rng(31415);
    for (let i = 0; i < 200; i++) {
      const start = Math.floor(between(r, 1e11, 4e12));
      let card = review(emptyCard(start), 3, start);
      card = review(card, 3, card.due);
      const at = card.due;
      expect(review(card, 1, at).due).toBeLessThanOrEqual(
        review(card, 4, at).due,
      );
    }
  });
});

describe("dueDateString", () => {
  // 20:00 UTC: the evening in London, half past one the next morning in
  // Kolkata, one in the afternoon in Los Angeles. One instant, two calendar
  // days — which is the whole reason this function takes a zone.
  const EVENING = Date.UTC(2026, 8, 13, 20, 0, 0);

  it("is the UTC day for a reader with no zone saved", () => {
    expect(dueDateString(emptyCard(EVENING), "UTC")).toBe("2026-09-13");
  });

  it("is already tomorrow for a reader in Kolkata", () => {
    expect(dueDateString(emptyCard(EVENING), "Asia/Kolkata")).toBe("2026-09-14");
  });

  it("is still the same afternoon for a reader in Los Angeles", () => {
    expect(dueDateString(emptyCard(EVENING), "America/Los_Angeles")).toBe(
      "2026-09-13",
    );
  });

  // The other side of the same drift: an instant that is already the 14th in
  // UTC is still the evening of the 13th in California.
  it("is yesterday in Los Angeles when UTC has turned over", () => {
    const past = Date.UTC(2026, 8, 14, 3, 0, 0);
    expect(dueDateString(emptyCard(past), "UTC")).toBe("2026-09-14");
    expect(dueDateString(emptyCard(past), "America/Los_Angeles")).toBe(
      "2026-09-13",
    );
  });

  it("pads month and day to two digits", () => {
    expect(dueDateString(emptyCard(Date.UTC(2026, 0, 5)), "UTC")).toBe("2026-01-05");
  });

  it("falls back to UTC for a zone Intl does not know", () => {
    expect(dueDateString(emptyCard(EVENING), "Mars/Olympus")).toBe("2026-09-13");
  });

  it("returns a calendar date for every reviewed card, over many nows", () => {
    const r = rng(99);
    for (let i = 0; i < 200; i++) {
      const now = Math.floor(between(r, 1e11, 4e12));
      const card = review(emptyCard(now), 3, now);
      const s = dueDateString(card, "UTC");
      expect(s).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(`${s}T00:00:00.000Z`).getTime()).toBeLessThanOrEqual(
        card.due,
      );
    }
  });
});
