/**
 * The study plans, read out of `products/schedules.md`.
 *
 * The three timed plans are tables in the schedules — one row a day, five
 * columns — and this module turns each row into typed blocks the Today page
 * can render without knowing the markdown. It is the same reading the book's
 * own `check_schedules.py` does, so the two agree on what a cell means.
 *
 * Every cell item must match a known shape. An item that matches none throws,
 * naming the plan, the day and the text: a schedules rewrite that renames a
 * line should stop the build, not quietly render a blank row for it.
 *
 * Held the way the reader and practice loaders are — `cache()` from React
 * within a request, the shared module Map across them — so
 * `clearContentCache()` in `./loaders` drops this parse too.
 */

import { cache } from "react";
import { readFileSync, existsSync } from "node:fs";
import { compiledData } from "./compiled";
import { coursePath } from "./course";
import { getFacts, type Facts } from "./facts";
import { held } from "./loaders";

/** One thing a reader does on one day. */
export type Block =
  | { kind: "read"; chapters: number[]; minutes: number }
  /** The ten-question set at the end of each of the day's read chapters. */
  | { kind: "chapter-end"; chapters: number[]; count: number }
  | { kind: "round"; round: number; half: "first" | "second" | null; count: number }
  | { kind: "exam"; exam: number; count: 60; minutes: 120 }
  | { kind: "explanations"; exam: number; minutes: 60 }
  /** `"wrong"` is the run through the cards the reader marked wrong. */
  | { kind: "cards"; chapters: number[] | "wrong"; count: number }
  | {
      kind: "product";
      product: "strategy" | "review-sheet" | "one-sheet";
      /** Which read or which half — the one-sheet has neither. */
      part: string | null;
      minutes: number;
    };

/** A row of a plan table: its blocks in column order, and its Time cell. */
export type PlanDay = { day: number; blocks: Block[]; minutes: number };

export type PlanId = "7-day" | "14-day" | "1-month" | "self-paced";

export type Plan = {
  id: PlanId;
  name: string;
  /** Empty for self-paced, which has no dated rows. */
  days: PlanDay[];
  hoursTotal: number;
  /** The average day, as FACTS priced it: `"7 h 14 m"`, or `"no clock"`. */
  perDay: string;
};

/* ── the plans the schedules carry ─────────────────────────────────────── */

/** The three tables: the id the manifest uses, the H1 to find, the FACTS key. */
const TIMED = [
  { id: "7-day", name: "7-day plan", heading: "The 7-day plan", factsKey: "7" },
  { id: "14-day", name: "14-day plan", heading: "The 14-day plan", factsKey: "14" },
  { id: "1-month", name: "1-month plan", heading: "The 1-month plan", factsKey: "30" },
] as const;

const SELF_PACED: Plan = {
  id: "self-paced",
  name: "Self-paced",
  days: [],
  hoursTotal: 0,
  perDay: "no clock",
};

/* ── cells ─────────────────────────────────────────────────────────────── */

/** No block: the Read or Questions or Recall column is empty that day. */
const NONE = "—";

const READ = /^Ch\s+(.+?)\s*·\s*(\d+)\s*min$/;
const CHAPTER_END = /^Chapter-end\s*·\s*(\d+)\s*q$/;
const ROUND = /^Round\s+(\d+)\s*·\s*(?:.+?)(?:,\s*(first|second)\s+half)?\s*·\s*(\d+)\s*q$/;
const EXAM = /^Practice exam\s+(\d+)\s*·\s*60\s*q in 120\s*min$/;
const EXPLANATIONS = /^Practice exam\s+(\d+)\s+explanations\s*·\s*(\d+)\s*min$/;
const CARDS = /^Cards,\s*ch\s+(.+?)\s*·\s*(\d+)$/;
const CARDS_WRONG = /^Cards you marked wrong\s*·\s*(\d+)$/;
const STRATEGY = /^Exam strategy,\s*(.+?)\s*·\s*(\d+)\s*min$/;
const REVIEW_SHEET = /^Review sheet,\s*(ch .+?)\s*·\s*(\d+)\s*min$/;
const ONE_SHEET = /^One-sheet\s*·\s*(\d+)\s*min$/;
const TIME = /^(\d+)\s*min$/;

/** `10, 13–15, 11–12` → `[10, 13, 14, 15, 11, 12]`, in the order written. */
const RANGE = /^(\d+)\s*[–-]\s*(\d+)$/;

/* ── the parse ─────────────────────────────────────────────────────────── */

/**
 * The four plans: the three tables of `md`, then self-paced.
 *
 * Exported so the parse can be driven with a schedules string in tests,
 * without a fixture course on disk.
 */
export function parsePlans(md: string, facts: Facts): Plan[] {
  const lines = md.split("\n");
  return [
    ...TIMED.map((spec) => {
      const clock = facts.plans?.[spec.factsKey];
      if (!clock) throw new Error(`FACTS.json: no plans["${spec.factsKey}"] for the ${spec.name}`);
      return {
        id: spec.id,
        name: spec.name,
        days: parseDays(lines, spec.heading, spec.name),
        hoursTotal: clock.hours,
        perDay: `${clock.per_day_h} h ${clock.per_day_m} m`,
      } satisfies Plan;
    }),
    SELF_PACED,
  ];
}

/** The rows of one plan's table, from its H1 to the next one. */
function parseDays(lines: string[], heading: string, plan: string): PlanDay[] {
  const start = lines.findIndex((l) => l.trim() === `# ${heading}`);
  if (start === -1) throw new Error(`schedules.md: no "# ${heading}" heading for the ${plan}`);
  const end = lines.findIndex((l, i) => i > start && /^#\s/.test(l.trim()));
  const body = lines.slice(start + 1, end === -1 ? lines.length : end);

  const rows = body
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|") && !l.includes("---"))
    .map(cells);
  // The first row is the `| Day | Read | ... |` header.
  return rows.slice(1).map((row) => parseDay(row, plan));
}

/** `| a | b |` → `["a", "b"]`. No cell of these tables contains a pipe. */
function cells(row: string): string[] {
  return row
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function parseDay(row: string[], plan: string): PlanDay {
  const [dayCell, read, questions, recall, time] = row;
  const day = Number(dayCell);
  const where = `${plan} day ${dayCell}`;
  if (!Number.isInteger(day) || day < 1) {
    throw new Error(`schedules.md: ${plan}: cannot read the day of row "${row.join(" | ")}"`);
  }

  const readBlock = read === NONE ? null : readCell(read, where);
  const blocks: Block[] = readBlock ? [readBlock] : [];
  for (const item of items(questions)) {
    blocks.push(questionBlock(item, readBlock?.chapters ?? null, where));
  }
  for (const item of items(recall)) blocks.push(recallBlock(item, where));

  const minutes = TIME.exec(time)?.[1];
  if (minutes === undefined) throw new Error(`schedules.md: ${where}: cannot read the Time cell "${time}"`);
  return { day, blocks, minutes: Number(minutes) };
}

/** A cell's items — `—` is none, everything else splits on `; `. */
function items(cell: string): string[] {
  return cell === NONE ? [] : cell.split("; ").map((i) => i.trim()).filter(Boolean);
}

function readCell(cell: string, where: string): Extract<Block, { kind: "read" }> {
  const m = READ.exec(cell);
  if (!m) throw unreadable(where, cell);
  return { kind: "read", chapters: chapters(m[1], where, cell), minutes: Number(m[2]) };
}

function questionBlock(item: string, read: number[] | null, where: string): Block {
  const end = CHAPTER_END.exec(item);
  if (end) {
    // The set belongs to the chapters this day reads; a day with none is a
    // schedules error, not a chapter-end set with nothing behind it.
    if (!read) throw new Error(`schedules.md: ${where}: "${item}" but no chapters are read that day`);
    return { kind: "chapter-end", chapters: read, count: Number(end[1]) };
  }

  const round = ROUND.exec(item);
  if (round) {
    return {
      kind: "round",
      round: Number(round[1]),
      half: (round[2] as "first" | "second" | undefined) ?? null,
      count: Number(round[3]),
    };
  }

  const explanations = EXPLANATIONS.exec(item);
  if (explanations) {
    if (Number(explanations[2]) !== 60) throw unreadable(where, item);
    return { kind: "explanations", exam: Number(explanations[1]), minutes: 60 };
  }

  const exam = EXAM.exec(item);
  if (exam) return { kind: "exam", exam: Number(exam[1]), count: 60, minutes: 120 };

  throw unreadable(where, item);
}

function recallBlock(item: string, where: string): Block {
  const cards = CARDS.exec(item);
  if (cards) {
    return { kind: "cards", chapters: chapters(cards[1], where, item), count: Number(cards[2]) };
  }

  const wrong = CARDS_WRONG.exec(item);
  if (wrong) return { kind: "cards", chapters: "wrong", count: Number(wrong[1]) };

  const strategy = STRATEGY.exec(item);
  if (strategy) {
    return { kind: "product", product: "strategy", part: strategy[1], minutes: Number(strategy[2]) };
  }

  const sheet = REVIEW_SHEET.exec(item);
  if (sheet) {
    return { kind: "product", product: "review-sheet", part: sheet[1], minutes: Number(sheet[2]) };
  }

  const one = ONE_SHEET.exec(item);
  if (one) return { kind: "product", product: "one-sheet", part: null, minutes: Number(one[1]) };

  throw unreadable(where, item);
}

/** `1–9` and `10, 13–15` alike, kept in the order the schedules write them. */
function chapters(list: string, where: string, item: string): number[] {
  const out: number[] = [];
  for (const raw of list.split(",")) {
    const token = raw.trim();
    if (!token) continue;
    const range = RANGE.exec(token);
    if (range) {
      for (let c = Number(range[1]); c <= Number(range[2]); c++) out.push(c);
    } else if (/^\d+$/.test(token)) {
      out.push(Number(token));
    } else {
      throw unreadable(where, item);
    }
  }
  if (out.length === 0) throw unreadable(where, item);
  return out;
}

function unreadable(where: string, item: string): Error {
  return new Error(`schedules.md: ${where}: cannot read "${item}"`);
}

/* ── the loaders ───────────────────────────────────────────────────────── */

/** `compiled/plans.json`, field for field. */
export type CompiledPlans = { plans: Plan[] };

/** The four plans of a course, parsed once and held. */
export const getPlans = cache((course: string): Plan[] =>
  held(`plans:${course}`, () => {
    const compiled = compiledData<CompiledPlans>(course, "plans");
    if (compiled) return compiled.plans;
    const path = coursePath(course, "products", "schedules.md");
    if (!existsSync(path)) throw new Error(`no products/schedules.md for course "${course}"`);
    return parsePlans(readFileSync(path, "utf8"), getFacts(course));
  }),
);

/** One plan by the id the manifest uses, or null. */
export const getPlan = cache(
  (course: string, id: string): Plan | null =>
    getPlans(course).find((p) => p.id === id) ?? null,
);
