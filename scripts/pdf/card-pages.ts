/**
 * The flashcards as pages that work as cards (24 Dec 2026).
 *
 * The deck used to print a chapter's prompts and then its answers right under
 * them, which is a reading list. Now every page of prompts is followed by the
 * page of their answers, in the same order and with every answer at the same
 * height on the page as its prompt. So the answers can be covered, and a
 * two-sided print puts each answer behind its own prompt.
 *
 * For that, a row has to be as tall on one page as on the other. The browser
 * measures both sides of every card at the printed width, a row takes the
 * taller of the two, and the rows are dealt onto pages here, in Node, so the
 * two pages of a pair cannot come out different.
 */

import type { Browser } from "@playwright/test";
import { printCssPageMargin } from "./box-gaps";
import { htmlDocument } from "./layout";

/** One thing on a page pair: a chapter's heading, or a card. Heights in points. */
export type DeckItem = { kind: "head" | "card"; height: number };

/** The shortest a card may be, so a cut strip can be held. */
const MIN_CARD = 40;
/** Room for a chapter's heading over its first card, the same on both pages. */
export const HEAD_FIRST = 30;
export const HEAD_NEXT = 44;
/** A chapter's heading never closes a page: this many of its cards come with it. */
const CARDS_WITH_HEAD = 2;

/** The last pair takes cards from the one before it until it holds this many. */
const LAST_PAIR = 4;

/**
 * Deal the items onto page pairs, in order: each pair as full as `room`
 * points allow, no chapter heading with fewer than two of its cards under
 * it, and no last pair of only a card or two. Returns the items' indexes,
 * pair by pair.
 */
export function dealPages(items: DeckItem[], room: number): number[][] {
  const pages: number[][] = [];
  let page: number[] = [];
  let used = 0;
  for (let i = 0; i < items.length; i++) {
    const { kind, height } = items[i];
    if (height > room) throw new Error(`card-pages: item ${i} is ${height.toFixed(0)} points tall, more than a page`);
    let need = height;
    if (kind === "head")
      for (let j = i + 1; j <= i + CARDS_WITH_HEAD && items[j]?.kind === "card"; j++) need += items[j].height;
    if (page.length && used + need > room) {
      pages.push(page);
      page = [];
      used = 0;
    }
    page.push(i);
    used += height;
  }
  if (page.length) pages.push(page);
  const last = pages.at(-1);
  const before = pages.at(-2);
  if (last && before)
    while (
      last.length < LAST_PAIR &&
      before.slice(-1 - CARDS_WITH_HEAD).every((i) => items[i].kind === "card") &&
      [before.at(-1)!, ...last].reduce((sum, i) => sum + items[i].height, 0) <= room
    )
      last.unshift(before.pop()!);
  return pages;
}

/** The height of a page's body, less a hair for rounding. */
export function deckRoom(): number {
  const m = printCssPageMargin();
  return 11 * 72 - m.top - m.bottom - 2;
}

/** How tall each card has to be: the taller of its two sides, in whole points. */
export async function measureCards(browser: Browser, sides: { prompt: string; answer: string }[]): Promise<number[]> {
  const m = printCssPageMargin();
  const page = await browser.newPage({
    viewport: { width: Math.round(((8.5 * 72 - m.left - m.right) / 72) * 96), height: 1000 },
  });
  try {
    const rows = sides
      .map((s) => `<div class="card-row prompt">${s.prompt}</div><div class="card-row answer">${s.answer}</div>`)
      .join("");
    await page.setContent(htmlDocument("cards", rows), { waitUntil: "networkidle" });
    await page.evaluate(() => (document as unknown as { fonts: { ready: Promise<unknown> } }).fonts.ready);
    const px = await page.evaluate(() =>
      Array.from(document.querySelectorAll(".card-row")).map((el) => el.getBoundingClientRect().height),
    );
    return sides.map((_s, i) => Math.max(MIN_CARD, Math.ceil(Math.max(px[2 * i], px[2 * i + 1]) * 0.75) + 1));
  } finally {
    await page.close();
  }
}
