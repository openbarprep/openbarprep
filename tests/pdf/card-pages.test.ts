/** How the flashcards are dealt onto pairs of pages, prompts then answers. */

import { describe, it, expect } from "vitest";
import { dealPages, deckRoom, type DeckItem } from "../../scripts/pdf/card-pages";

const head: DeckItem = { kind: "head", height: 40 };
const card = (height = 50): DeckItem => ({ kind: "card", height });

describe("dealPages", () => {
  it("keeps every item once, in order, and never fills a page past its room", () => {
    const items = [head, ...Array.from({ length: 30 }, (_, i) => card(40 + (i % 4) * 15)), head, card(), card(), card()];
    const pages = dealPages(items, 300);
    expect(pages.flat()).toEqual(items.map((_, i) => i));
    for (const page of pages) expect(page.reduce((sum, i) => sum + items[i].height, 0)).toBeLessThanOrEqual(300);
  });

  it("starts a chapter on the next pair when its heading would close a page with fewer than two cards", () => {
    // 200 used; the heading and one card would fit in 300, two cards would not.
    const items = [card(), card(), card(), card(), head, card(), card(), card()];
    expect(dealPages(items, 300)).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6, 7],
    ]);
  });

  it("moves cards onto a last pair that would hold only one or two, but never strands a heading", () => {
    const cards = (n: number) => Array.from({ length: n }, () => card());
    expect(dealPages(cards(7), 300)).toEqual([[0, 1, 2], [3, 4, 5, 6]]);
    // A heading, then five cards and one over: two cards have to stay with it.
    expect(dealPages([head, ...cards(6)], 290)).toEqual([[0, 1, 2], [3, 4, 5, 6]]);
    expect(dealPages([card(), card(), head, ...cards(4)], 290)).toEqual([[0, 1, 2, 3, 4], [5, 6]]);
  });

  it("lets a chapter of one card follow on", () => {
    expect(dealPages([card(), head, card(), head, card()], 300)).toEqual([[0, 1, 2, 3, 4]]);
  });

  it("stops on a card taller than a page", () => {
    expect(() => dealPages([card(301)], 300)).toThrow(/more than a page/);
  });

  it("has a page's body to fill", () => {
    expect(deckRoom()).toBeCloseTo(678.4, 5);
  });
});
