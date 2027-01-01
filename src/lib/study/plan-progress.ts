/**
 * What a plan day looks like on Today: one row per block, each with the words
 * to print, where it goes, and whether it is done.
 *
 * Two kinds of "done" live here, and keeping them apart is the point of the
 * file.
 *
 * DERIVED is the work itself being on file: a chapter is read when every one
 * of its sections is in `read_progress`, a chapter-end set is done when every
 * one of its questions has an answer, a round is done when the run reached
 * the end of it. Nothing is ticked by hand, and nothing can be ticked away —
 * the row reports the rows in the database, so it says the same thing on
 * every device and after every reinstall.
 *
 * TICKED is the reader saying so. Some blocks leave no trace we can read: a
 * PDF opened in another tab, an explanations pass, a run through the cards
 * marked wrong. Those rows carry a Done button, and `plan_progress` remembers
 * the press.
 *
 * A row that can be derived still takes a tick — a reader who did the reading
 * on paper is not lying — so `done` is "derived OR ticked" and `source` says
 * which, because a derived row shows its tick already set and no button to
 * press.
 *
 * Everything reaches the database through `StudyRepo`, so every rule here is
 * testable against an array; the course content is read straight from the
 * loaders, the way `cards.ts` reads the deck.
 */

import {
  chapterEndIdsByChapter,
  getChapterList,
  getScreenIds,
} from "@/lib/content/loaders";
import { getCards, getRound, getRounds } from "@/lib/content/practice";
import { productHref } from "@/lib/content/products";
import type { Block, Plan } from "@/lib/content/plans";
import { addDays, todayIn } from "@/lib/dates";
import { chapterProgressAll, practiceMisses } from "./attempts";
import { dueCount, reviewedByChapter } from "./cards";
import { isDiscarded } from "./exams";
import { chaptersRead } from "./reading";
import { allHeard, type Session, type StudyRepo } from "./repo";
import { sessionPosition } from "./sessions";

/**
 * One printed row of a day: everything the screen needs and nothing it does
 * not. The block behind the row is deliberately not one of the fields — the
 * screen renders the words, not the kind, and the self-paced rows have no
 * block behind them at all.
 */
export type RowState = {
  /** The plan day it belongs to. `0` on the self-paced rows, which have none. */
  day: number;
  /** Its index in that day's blocks, from 0 — the number `plan_progress` ticks. */
  row: number;
  title: string;
  meta: string;
  /** Where the row goes. Empty when there is nowhere left to go. */
  href: string;
  done: boolean;
  source: "derived" | "ticked" | "none";
  /**
   * The word on the row's own control — `Start`, `Review`, `Fix`.
   *
   * Only the self-paced rows carry one, and it is the answer to what they
   * were missing: a dated row ends in a Done button, and a self-paced row
   * ended in nothing at all, which made a list of things to do read as a list
   * of things that had happened. The verb goes in the same cell the Done
   * button uses, because it is the same question answered — what is there to
   * press here.
   */
  verb?: string;
  /**
   * The chapter a self-paced reading row is about: the lowest one this reader
   * has not finished. It is on the row rather than worked out twice because
   * the headline over the list says the same number, and a page that derived
   * it separately would be a page that could disagree with its own first row.
   */
  chapter?: number;
};

/** What the rules need of the world: the rows, and the reader's own today. */
export type RowDeps = {
  repo: StudyRepo;
  /** `YYYY-MM-DD` in the reader's zone. Only the self-paced rows read it. */
  today: string;
};

/* ── printing a chapter list ───────────────────────────────────────────── */

/**
 * `[10, 13, 14, 15, 11, 12, 16, 17]` → `"10, 13–15, 11–12, 16–17"`.
 *
 * The schedules write a day's reading in the order it is to be read, and the
 * plan parser expands the ranges into a flat list; this puts the ranges back
 * so the row on the screen reads the way the printed schedule does. Runs of
 * two or more consecutive numbers become `a–b`; anything else stands alone.
 * En dash, because that is what the schedules use.
 */
export function chapterRun(chapters: number[]): string {
  const parts: string[] = [];
  let i = 0;
  while (i < chapters.length) {
    let j = i;
    while (j + 1 < chapters.length && chapters[j + 1] === chapters[j] + 1) j++;
    parts.push(j > i ? `${chapters[i]}–${chapters[j]}` : `${chapters[i]}`);
    i = j + 1;
  }
  return parts.join(", ");
}

/** The same, sorted first — for the rows that are about a set of chapters
 * rather than an order to read them in. */
function sortedRun(chapters: number[]): string {
  return chapterRun([...chapters].sort((a, b) => a - b));
}

/* ── the words on a row ────────────────────────────────────────────────── */

/** `1 card` / `31 cards`, and the same for the other two counted nouns. */
function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The lowest chapter a block names — where a chapter row goes. */
function firstChapter(chapters: number[]): number | null {
  return chapters.length ? Math.min(...chapters) : null;
}

/** `Round 6 · Litigation, first half`, with the name looked up by number. */
function roundTitle(course: string, round: number, half: "first" | "second" | null): string {
  const name = getRounds(course).find((r) => r.n === round)?.name;
  const head = name ? `Round ${round} · ${name}` : `Round ${round}`;
  return half ? `${head}, ${half} half` : head;
}

/** The title, meta and href of one block. */
function describe(course: string, block: Block): { title: string; meta: string; href: string } {
  const study = (path: string) => `/${course}/${path}`;
  switch (block.kind) {
    case "read": {
      const first = block.chapters[0];
      return {
        title: `Read Ch ${chapterRun(block.chapters)}`,
        meta: `${block.minutes} min`,
        href: first ? study(`chapters/${first}`) : study("chapters"),
      };
    }
    case "chapter-end": {
      const first = firstChapter(block.chapters);
      return {
        title: `Chapter-end questions, ch ${sortedRun(block.chapters)}`,
        meta: `${block.count} q`,
        href: first ? study(`chapters/${first}`) : study("chapters"),
      };
    }
    case "round":
      return {
        title: roundTitle(course, block.round, block.half),
        meta: `${block.count} q`,
        href: study(`practice/rounds/${block.round}`),
      };
    case "exam":
      return {
        title: `Practice exam ${block.exam}`,
        meta: `${block.count} q · ${block.minutes} min`,
        href: study(`exams/${block.exam}`),
      };
    case "explanations":
      return {
        title: `Practice exam ${block.exam} explanations`,
        meta: `${block.minutes} min`,
        href: study(`exams/${block.exam}/results`),
      };
    case "cards": {
      if (block.chapters === "wrong")
        return {
          title: "Cards you marked wrong",
          meta: plural(block.count, "card"),
          // There is no "the ones I got wrong" deck: the daily queue puts
          // cards on a rule the reader is missing at the front of it, which
          // is the same run by another name.
          href: study("practice/cards/due"),
        };
      const first = firstChapter(block.chapters);
      return {
        title: `Cards, ch ${sortedRun(block.chapters)}`,
        meta: plural(block.count, "card"),
        // The scope segment is `ch-18`, not `18` — see the cards route.
        href: first ? study(`practice/cards/ch-${first}`) : study("practice/cards"),
      };
    }
    case "product": {
      // `part` is the schedules' own phrase ("first read", "ch 1-12") and the
      // parser leaves it null where the row has none. Interpolating a null is
      // how a row ends up printed as "Exam strategy, null", so the comma goes
      // with the phrase rather than being part of the name.
      const head =
        block.product === "strategy"
          ? "Exam strategy"
          : block.product === "review-sheet"
            ? "Review sheet"
            : "One-sheet";
      const name = block.part ? `${head}, ${block.part}` : head;
      return {
        title: name,
        meta: `${block.minutes} min`,
        // The page, not the PDF. All three are on the site now, and a row
        // that opens a download leaves the reader's day to do it.
        href: productHref(course, block.product),
      };
    }
  }
}

/* ── whether a row is done ─────────────────────────────────────────────── */

/** Everything a day's rules read, fetched once for the whole day. */
type DayReads = {
  /** The rounds this reader has run, newest first. Empty when no row asks. */
  rounds: Session[];
  exams: Session[];
};

/** Is every chapter of `chapters` read right through? */
async function readDone(
  repo: StudyRepo,
  userId: string,
  course: string,
  chapters: number[],
): Promise<boolean> {
  if (!chapters.length) return false;
  const screens: Record<number, string[]> = {};
  for (const no of chapters) screens[no] = getScreenIds(course, no);
  const rows = await chaptersRead(repo, userId, course, screens);
  return rows.length > 0 && rows.every((r) => r.done);
}

/** Has every chapter-end question of `chapters` been answered? */
async function chapterEndDone(
  repo: StudyRepo,
  userId: string,
  course: string,
  chapters: number[],
): Promise<boolean> {
  const all = chapterEndIdsByChapter(course);
  const wanted = new Map<number, string[]>();
  for (const no of chapters) wanted.set(no, all.get(no) ?? []);
  if (!wanted.size) return false;
  const progress = await chapterProgressAll(repo, userId, course, wanted);
  for (const [no, ids] of wanted) {
    if (!ids.length) return false;
    if ((progress.get(no)?.answered ?? 0) < ids.length) return false;
  }
  return true;
}

/**
 * Is this round row done?
 *
 * The newest run of the round is the one that counts — open or finished —
 * because "Start again" leaves the old one on file beside it and the reader
 * is on the new one. A first half is done at its own question count; a second
 * half, or a whole round, at the round's full length, or the moment the run
 * was handed in.
 */
async function roundDone(
  repo: StudyRepo,
  userId: string,
  course: string,
  block: Extract<Block, { kind: "round" }>,
  runs: Session[],
): Promise<boolean> {
  const newest = runs.find((s) => s.ref === String(block.round));
  if (!newest) return false;
  if (block.half !== "first" && newest.submittedAt !== null) return true;

  const ids = getRound(course, block.round).map((q) => q.id);
  if (!ids.length) return false;
  const at = await sessionPosition(repo, userId, course, newest.id, ids);
  return block.half === "first" ? at >= block.count : at >= ids.length;
}

/** Has every card of these chapters been reviewed at least once? */
async function cardsDone(
  repo: StudyRepo,
  userId: string,
  course: string,
  chapters: number[],
): Promise<boolean> {
  if (!chapters.length) return false;
  const reviewed = await reviewedByChapter(repo, userId, course, chapters);
  for (const no of chapters) {
    const of = getCards(course, no).length;
    if (of === 0) return false;
    if ((reviewed.get(no) ?? 0) < of) return false;
  }
  return true;
}

/** The derived answer for one block, or false for the tick-only kinds. */
async function derived(
  deps: RowDeps,
  userId: string,
  course: string,
  block: Block,
  reads: DayReads,
): Promise<boolean> {
  const repo = deps.repo;
  switch (block.kind) {
    case "read":
      return readDone(repo, userId, course, block.chapters);
    case "chapter-end":
      return chapterEndDone(repo, userId, course, block.chapters);
    case "round":
      return roundDone(repo, userId, course, block, reads.rounds);
    // Handed in, and not thrown away: a sitting discarded after its time ran
    // out is closed too (`submitted_at` is set), but it was never graded, and
    // a paper nobody sat is not a plan row done.
    case "exam":
      return reads.exams.some(
        (s) =>
          s.ref === String(block.exam) &&
          s.submittedAt !== null &&
          !isDiscarded(s.score),
      );
    case "cards":
      return block.chapters === "wrong"
        ? false
        : cardsDone(repo, userId, course, block.chapters);
    // A PDF read in another tab and a pass over the explanations leave
    // nothing behind to read. Those rows are the reader's word.
    case "explanations":
    case "product":
      return false;
  }
}

/* ── the rows ──────────────────────────────────────────────────────────── */

/**
 * The rows of one day of one plan.
 *
 * `day` is 1-based, the way the schedules number their rows; a day outside
 * the plan comes back empty. Self-paced has no days at all and takes the
 * branch below instead, whatever `day` says.
 */
export async function rowStates(
  deps: RowDeps,
  userId: string,
  course: string,
  plan: Plan,
  day: number,
): Promise<RowState[]> {
  if (plan.id === "self-paced" || plan.days.length === 0)
    return selfPacedRows(deps, userId, course);

  const today = plan.days.find((d) => d.day === day);
  if (!today) return [];

  const ticked = new Set(
    (await deps.repo.tickedRows(userId, course, plan.id))
      .filter((t) => t.day === day)
      .map((t) => t.row),
  );

  // One read of each table the day's blocks ask about, not one per row.
  const kinds = new Set(today.blocks.map((b) => b.kind));
  const reads: DayReads = {
    rounds: kinds.has("round")
      ? await deps.repo.listSessions(userId, course, "round")
      : [],
    exams: kinds.has("exam")
      ? await deps.repo.listSessions(userId, course, "exam")
      : [],
  };

  const out: RowState[] = [];
  for (const [row, block] of today.blocks.entries()) {
    const isDerived = await derived(deps, userId, course, block, reads);
    const isTicked = ticked.has(row);
    out.push({
      day,
      row,
      ...describe(course, block),
      done: isDerived || isTicked,
      source: isDerived ? "derived" : isTicked ? "ticked" : "none",
    });
  }
  return out;
}

/**
 * The same day, printed from the schedules alone — no database at all.
 *
 * This is what Today falls back to when the reader's own rows cannot be read.
 * Every row comes back not done, which is the honest answer: "we could not
 * find out" belongs on the screen as an unticked row with a line saying so,
 * not as a day with nothing in it. A reader whose database blinked still
 * knows what today's work is, because today's work is a file on disk.
 */
export function plainRows(course: string, plan: Plan, day: number): RowState[] {
  const today = plan.days.find((d) => d.day === day);
  if (!today) return [];
  return today.blocks.map((block, row) => ({
    day,
    row,
    ...describe(course, block),
    done: false,
    source: "none" as const,
  }));
}

/**
 * Self-paced: what there is to do, rather than what the day says to do.
 *
 * Three rows at most, and only the ones with something in them: the next
 * chapter that is not finished, the cards owed today, and the misses. A
 * reader who has read the whole book gets a row saying so rather than an
 * empty first line.
 *
 * `day` is 0 on every one of these and `block` is null: there is no plan day
 * behind them, so there is nothing for a Done tick to be filed against — the
 * rows go away by themselves when the work is done.
 */
async function selfPacedRows(
  deps: RowDeps,
  userId: string,
  course: string,
): Promise<RowState[]> {
  const repo = deps.repo;
  const chapters = getChapterList(course).map((c) => c.no);
  const screens: Record<number, string[]> = {};
  for (const no of chapters) screens[no] = getScreenIds(course, no);
  const read = await chaptersRead(repo, userId, course, screens);
  const next = read.find((r) => !r.done) ?? null;

  // Where `Start` goes: the first section of that chapter this reader has not
  // opened, so the row resumes the chapter rather than restarting it. The
  // rows behind this are the ones `chaptersRead` has already read — a request
  // holds one copy of them (`shareReads`) — so asking again costs nothing,
  // and a chapter whose sections are all somehow read falls back to the
  // chapter's own page rather than to a section that does not exist.
  let readHref = "";
  if (next) {
    const seen = new Set(
      (await repo.sectionsRead(userId, course)).map((r) => r.section),
    );
    const from = (screens[next.chapter] ?? []).find((id) => !seen.has(id));
    readHref = from
      ? `/${course}/chapters/${next.chapter}/${from}`
      : `/${course}/chapters/${next.chapter}`;
  }

  const rows: RowState[] = [];
  rows.push(
    next
      ? {
          day: 0,
          row: 0,
          title: `Read Ch ${next.chapter}`,
          meta: `${plural(next.of - next.read, "section")} left`,
          href: readHref,
          done: false,
          source: "none",
          verb: "Start",
          chapter: next.chapter,
        }
      : {
          day: 0,
          row: 0,
          title: "Every chapter read",
          meta: plural(chapters.length, "chapter"),
          href: "",
          done: true,
          source: "derived",
        },
  );

  const due = await dueCount(repo, userId, course, deps.today);
  if (due > 0)
    rows.push({
      day: 0,
      row: rows.length,
      title: "Cards due today",
      meta: plural(due, "card"),
      href: `/${course}/practice/cards/due`,
      done: false,
      source: "none",
      verb: "Review",
    });

  // `practiceMisses`, not `listMisses`: this number sits over a link to the
  // misses page, so it has to be the number of rows that page will show.
  const misses = (await practiceMisses(repo, userId, course)).length;
  if (misses > 0)
    rows.push({
      day: 0,
      row: rows.length,
      title: "Misses",
      meta: plural(misses, "question"),
      href: `/${course}/practice/misses`,
      done: false,
      source: "none",
      verb: "Fix",
    });

  return rows;
}

/**
 * The line over a self-paced list, which has to move.
 *
 * A dated plan's greeting counts down by itself — `Day 4 of 7` is a different
 * sentence every morning. `Self-paced.` was the same sentence forever, which
 * made the one screen a reader opens daily look like a screen that had not
 * noticed them. So it says the thing that does change: the chapter they are
 * on, and then, once, that there are no more.
 *
 * Read off the rows rather than the database, because the rows were read from
 * the database a moment ago and two reads can disagree. No rows at all means
 * the read did not come back — the page says so under the heading, and the
 * heading goes back to naming the plan rather than inventing a chapter.
 */
export function selfPacedHeadline(rows: RowState[]): string {
  const reading = rows.find((r) => r.chapter !== undefined);
  if (reading) return `Chapter ${reading.chapter} next.`;
  return rows.length ? "Every chapter read." : "Self-paced.";
}

/* ── the streak ────────────────────────────────────────────────────────── */

/**
 * How many days running this reader has done something.
 *
 * Something is an answer OR a card turned over: an evening spent on the deck
 * is a day's work, and a streak that only counted questions would call it a
 * day off. Both rows carry a moment, and which calendar day a moment falls on
 * is a question only the reader's own zone can answer, so the zone is applied
 * to each row rather than to the pile. The streak ends at today, or at
 * yesterday for a reader who has not started yet this morning: a streak that
 * broke the instant the clock struck midnight would be a scoreboard, not an
 * encouragement.
 *
 * A card's row holds its LAST review, so a card rated on three days counts
 * once, for the last of them. That undercounts a streak in one direction only
 * — it can never invent a day — and the alternative is keeping every review
 * of every card forever to draw one number.
 */
export async function streakDays(
  repo: StudyRepo,
  userId: string,
  course: string,
  today: string,
  tz: string,
): Promise<number> {
  // `allHeard`, not `Promise.all`: a database that is not answering fails both
  // of these, and the second rejection would arrive with nothing listening.
  const [rows, cards] = await allHeard([
    repo.attemptsFor(userId, course),
    repo.cardStates(userId, course),
  ]);

  const days = new Set<string>();
  const add = (at: Date | undefined) => {
    const ms = at?.getTime();
    // A row whose stamp will not parse is not a day. `todayIn` would hand a
    // NaN to Intl, which throws, and one bad row must not cost the page.
    if (ms === undefined || !Number.isFinite(ms)) return;
    days.add(todayIn(tz, ms));
  };
  for (const row of rows) add(row.at);
  for (const card of Object.values(cards)) add(card.reviewedAt);
  if (!days.size) return 0;

  let cursor = days.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(cursor)) {
    n++;
    cursor = addDays(cursor, -1);
  }
  return n;
}
