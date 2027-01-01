/**
 * `FACTS.json`: the course's own numbers, written when the PDFs were built.
 *
 * Only the fields the public pages print are typed here; the file carries
 * more (the exam split, the top rules) and the rest is ignored rather than
 * re-declared.
 */

import { readFileSync } from "node:fs";
import { cache } from "react";
import { coursePath } from "./course";

export type Product = { n: number; name: string; file: string; desc: string };

/**
 * A product can carry more than these four fields (the practice bank's
 * `rounds: [n, name, count][]` among them), left untyped here because only
 * `practice.ts` reads it. Convention, for whoever reads it next: a round
 * named with "(extra practice)" (rounds 9 and 10 today, the mixed sets) is
 * one no study plan schedules. `progress.ts` matches on that same string to
 * know which rounds move the readiness count and the "N of M" it prints.
 * The other rounds still show on the practice page and still take an
 * attempt, they just don't gate anything.
 */

/** One plan's clock, as the schedules were priced: `51 h`, `7 h 14 m` a day. */
export type PlanFact = { hours: number; per_day_h: number; per_day_m: number };

export type Facts = {
  course: string;
  products: Product[];
  /** Keyed by the plan's length in days: `"7"`, `"14"`, `"30"`. */
  plans?: Record<string, PlanFact>;
  house?: string;
};

export const getFacts = cache((course: string): Facts => {
  return JSON.parse(
    readFileSync(coursePath(course, "products", "FACTS.json"), "utf8"),
  ) as Facts;
});

/* ── what a course holds ───────────────────────────────────────────────── */

/** One thing the course holds: a figure and what it counts. */
export type Holding = { noun: string; count: number };

/**
 * What is counted, and what each count is called.
 *
 * The `n` is FACTS' own product number; the noun is written here because
 * `desc` is a sentence for the downloads page ("600 questions in 8 topic
 * rounds and 2 mixed rounds, with answers and explanations") and a count
 * wants two words.
 *
 * Only the countable five: the one-sheet, the strategy, the schedules, the
 * review sheet and the rule index are single documents, with nothing in them
 * to count.
 */
const HOLDS: { n: number; noun: string }[] = [
  { n: 1, noun: "chapters" },
  { n: 2, noun: "chapter-end questions" },
  { n: 3, noun: "practice bank questions" },
  { n: 4, noun: "practice exams" },
  { n: 5, noun: "flashcards" },
];

/** The first number in a FACTS `desc`, or null when it does not carry one. */
export function leadingCount(desc: string): number | null {
  const m = /\b(\d+)\b/.exec(desc);
  return m ? Number(m[1]) : null;
}

/**
 * The five figures, counted off `FACTS.json`. The front page prints the
 * question counts from here.
 *
 * Nothing is typed: a course that grows a fifth exam or a chapter says so
 * without an edit, and a course whose `desc` stops opening with a number
 * drops that row rather than printing one that is no longer true. A course
 * with no `FACTS.json` holds nothing here rather than throwing.
 */
export function courseHoldings(course: string): Holding[] {
  let products: Product[];
  try {
    products = getFacts(course).products;
  } catch {
    return [];
  }
  return HOLDS.flatMap(({ n, noun }) => {
    const found = products.find((p) => p.n === n);
    const count = found ? leadingCount(found.desc) : null;
    return count === null ? [] : [{ noun, count }];
  });
}

/**
 * The three numbers the front page, the link preview and the page
 * descriptions lead with, off the same file.
 *
 * `questions` is what a reader can practise: the chapter-end questions and
 * the bank. The four exams' own questions are counted by the word "exams"
 * beside it, so they are not in it: a sum of all three would count them
 * twice (the owner's wording, December 2026).
 */
export type CourseCounts = { chapters: number; questions: number; exams: number };

export function courseCounts(course: string): CourseCounts {
  const held = new Map(courseHoldings(course).map((h) => [h.noun, h.count]));
  return {
    chapters: held.get("chapters") ?? 0,
    questions: (held.get("chapter-end questions") ?? 0) + (held.get("practice bank questions") ?? 0),
    exams: held.get("practice exams") ?? 0,
  };
}
