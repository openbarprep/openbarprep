/**
 * Practice loaders: the bank rounds, mixed sets by subject, the cards.
 *
 * Held the way the reader loaders are — `cache()` from React within a request,
 * the shared module Map across them — so `clearContentCache()` in
 * `./loaders` drops these parses too.
 */

import { cache } from "react";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { load } from "js-yaml";
import { compiledData } from "./compiled";
import { coursePath, loadManifest } from "./course";
import { getFacts } from "./facts";
import { getQuestionsByTier, held, tierFiles } from "./loaders";
import { chapterNo, type Question } from "./questions";

export type { Question } from "./questions";

/** A round of the practice bank: the file name is the round, not a field. */
export type Round = {
  n: number;
  name: string;
  count: number;
  /** The chapter the schedules tell a reader to finish first. */
  readFirst: number;
};

/** A flashcard as `cards/NN-chNN.yaml` writes it, field for field. */
export type Card = {
  id: string;
  /** The chapter file it points at, e.g. `09-ch07.md`. */
  chapter: string;
  section: string;
  rule: string;
  kind: string;
  front: string;
  back: string;
  status?: string;
};

/**
 * The chapter number inside a `NN-chNN.md` pointer, or 0 if there is none.
 *
 * One definition for the whole site: a question and a card both name their
 * chapter by file, and the map, the misses list and the card player all have
 * to turn that file into the same number. Re-exported so a caller reads it
 * from the practice loaders it already imports; it lives in `questions.ts`
 * because that module is pure types and pure string work, and a client
 * component (the card player) cannot import this one — the loaders under it
 * read the disk.
 */
export { chapterNo } from "./questions";

/* ── rounds ────────────────────────────────────────────────────────────── */

/** `FACTS.json` writes each round as `[number, name, count]`. */
type RoundFact = [string, string, number];

const DEFAULT_READ_FIRST = 24;

/**
 * The round rows of the practice-bank product in `FACTS.json`.
 *
 * `Facts` types only the fields the public pages print, so `rounds` is read
 * off the product that actually carries it rather than by position.
 */
function roundFacts(course: string): RoundFact[] {
  const products = getFacts(course).products as unknown as {
    rounds?: RoundFact[];
  }[];
  return products.find((p) => Array.isArray(p?.rounds))?.rounds ?? [];
}

const ROUNDS_HEADING = /^#+\s+The practice bank rounds\s*$/;
const ROUND_ROW = /^\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|/;

let warnedMissingRoundHeader = false;

/**
 * Warn once, in dev only, that the round table's header could not be found —
 * so a schedules rewrite that drops or renames the table is noticed instead
 * of silently handing every round the chapter-24 fallback.
 */
function warnMissingRoundHeader() {
  if (warnedMissingRoundHeader || process.env.NODE_ENV === "production") return;
  warnedMissingRoundHeader = true;
  console.warn(
    "[practice] schedules.md: no table header with both \"Round\" and " +
      "\"Read first\" was found under \"The practice bank rounds\" — " +
      "readFirst is falling back to 24 for every round.",
  );
}

/**
 * The "Read first" column of the schedules' round table, by round number.
 *
 * The table's Round column reads `1 · Confidentiality and privilege` and its
 * last column `Ch 7`; the Order column is the plan's running order, which is
 * not the round number and is not what we key on.
 *
 * Checks the header row (the "Round" and "Read first" column names) before
 * trusting the columns below it — a renamed or reordered table should fall
 * back to 24 for every round rather than read the wrong column silently.
 * Exported so the fallback and the warning can be tested with a fake
 * schedules string, without a fixture course on disk.
 *
 * The table sits under "The practice bank rounds" — `ROUNDS_HEADING` below —
 * which used to say "eight" before rounds 9 and 10 (mixed sets, unscheduled)
 * joined the bank. The heading dropped the count rather than update it to
 * ten, since no plan runs rounds 9 or 10 and a reader under the heading is
 * still looking at the same eight-round table the plans schedule.
 */
export function readFirstFromSchedules(md: string): Map<number, number> {
  const out = new Map<number, number>();
  const lines = md.split("\n");
  const start = lines.findIndex((l) => ROUNDS_HEADING.test(l.trim()));
  if (start === -1) {
    warnMissingRoundHeader();
    return out;
  }
  const rest = lines.slice(start + 1);
  const headerIndex = rest.findIndex((l) => l.trim().startsWith("|"));
  const header = headerIndex === -1 ? "" : rest[headerIndex];
  if (!header.includes("Round") || !header.includes("Read first")) {
    warnMissingRoundHeader();
    return out;
  }
  for (const line of rest.slice(headerIndex + 1)) {
    const trimmed = line.trim();
    // The table ends at the next heading; blank lines sit around it.
    if (/^#+\s/.test(trimmed)) break;
    const m = ROUND_ROW.exec(trimmed);
    if (!m) continue;
    const n = Number(/^\s*(\d+)/.exec(m[2])?.[1]);
    const first = Number(/(\d+)/.exec(m[4])?.[1]);
    if (n && first) out.set(n, first);
  }
  return out;
}

function readFirstByRound(course: string): Map<number, number> {
  const path = coursePath(course, "products", "schedules.md");
  if (!existsSync(path)) return new Map();
  return readFirstFromSchedules(readFileSync(path, "utf8"));
}

/** Every round in number order, eight topic rounds and two mixed rounds:
 * name and count from FACTS, chapter from the schedules table (24, the last
 * chapter, when the table is silent). */
export const getRounds = cache((course: string): Round[] =>
  held(`practice:rounds:${course}`, () => {
    const readFirst = readFirstByRound(course);
    return roundFacts(course)
      .map(([n, name, count]) => ({
        n: Number(n),
        name,
        count,
        readFirst: readFirst.get(Number(n)) ?? DEFAULT_READ_FIRST,
      }))
      .sort((a, b) => a.n - b.n);
  }),
);

/* ── one round ─────────────────────────────────────────────────────────── */

const BANK_FILE = /^round-(\d+)(?:-[a-z])?\.ya?ml$/;

/**
 * Every bank question, grouped by the round its file name names.
 *
 * Grouped off `tierFiles`, which is the one parse of the bank the whole app
 * makes: this used to open and parse the same 400 questions a second time for
 * nothing but the file names, which the tier already keeps.
 */
const bankByRound = cache((course: string): Map<number, Question[]> =>
  held(`practice:bank-by-round:${course}`, () => {
    const out = new Map<number, Question[]>();
    for (const { file, questions } of tierFiles(course, "bank")) {
      const m = BANK_FILE.exec(file);
      if (!m) continue;
      const n = Number(m[1]);
      const list = out.get(n) ?? [];
      list.push(...questions);
      out.set(n, list);
    }
    return out;
  }),
);

/**
 * One round's questions, in file order — `round-0N-a.yaml`, then `-b`, `-c`.
 * A round written as a single file (`round-08.yaml`) reads the same way.
 *
 * A copy of the held array, never the array itself — a caller free to
 * `.sort()` its result must not be able to reorder every future call too.
 */
export const getRound = cache((course: string, n: number): Question[] =>
  (bankByRound(course).get(n) ?? []).slice(),
);

/* ── mixed sets ────────────────────────────────────────────────────────── */

/** A 32-bit hash of the seed string, so any seed can start the generator. */
function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32: small, fast, and the same everywhere — the shuffle must be
 * identical on the server and on a later visit with the same seed. */
function mulberry32(a: number): () => number {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates over a copy, drawing from the seeded generator. */
function shuffled<T>(list: T[], seed: string): T[] {
  const out = list.slice();
  const rand = mulberry32(hashSeed(seed));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Every bank question of one manifest subject, in file order. */
const subjectPool = cache((course: string, subjectIndex: number): Question[] =>
  held(`practice:subject-pool:${course}:${subjectIndex}`, () => {
    const subject = loadManifest(course).subjects[subjectIndex];
    if (!subject) return [];
    const chapters = new Set(subject.chapters);
    return getQuestionsByTier(course, "bank").filter((q) =>
      chapters.has(chapterNo(q.chapter)),
    );
  }),
);

/**
 * A mixed set for one subject: the subject's bank questions, shuffled by the
 * seed and cut to `size`. The same seed always draws the same set in the same
 * order, so a reload is the same run; `size` is capped at the pool.
 *
 * Only the pool (`subjectPool`) is held in the permanent store — a caller
 * mints a fresh seed on every visit (a session id, say), and memoising the
 * shuffle itself there would add one entry per seed forever. The shuffle and
 * slice are cheap, so they're recomputed each call, deduped only by React's
 * `cache()` within a single request.
 */
export const getSubjectSet = cache(
  (course: string, subjectIndex: number, seed: string, size = 20): Question[] => {
    const pool = subjectPool(course, subjectIndex);
    return shuffled(pool, seed).slice(0, Math.min(size, pool.length));
  },
);

/**
 * How many bank questions one subject has, without drawing a set from them.
 *
 * `getSubjectSet` shuffles the pool and cuts it, which is work a caller that
 * only wants the SIZE of a set has no reason to pay for — and the size does
 * not depend on the seed anyway. The pool itself is held, so this is a map
 * lookup and a `.length`.
 */
export const subjectPoolSize = cache(
  (course: string, subjectIndex: number): number =>
    subjectPool(course, subjectIndex).length,
);

/** The manifest subject a question's chapter sits in, or -1 if none does. */
export const subjectOfQuestion = cache((course: string, q: Question): number => {
  const no = chapterNo(q?.chapter);
  return loadManifest(course).subjects.findIndex((s) => s.chapters.includes(no));
});

/* ── cards ─────────────────────────────────────────────────────────────── */

const CARD_FILE = /^\d\d-ch\d\d\.ya?ml$/;

/** `compiled/cards.json`, field for field. */
export type CompiledCards = { cards: Card[] };

/** The whole deck, every chapter file in chapter order. */
const allCards = cache((course: string): Card[] =>
  held(`practice:cards:${course}`, () => {
    const compiled = compiledData<CompiledCards>(course, "cards");
    if (compiled) return compiled.cards;
    const dir = coursePath(course, "cards");
    if (!existsSync(dir)) return [];
    const out: Card[] = [];
    for (const file of readdirSync(dir).filter((f) => CARD_FILE.test(f)).sort()) {
      const doc = load(readFileSync(coursePath(course, "cards", file), "utf8")) as {
        cards?: Card[];
      } | null;
      out.push(...(doc?.cards ?? []));
    }
    return out;
  }),
);

/**
 * The deck, or one chapter's part of it, in file order.
 *
 * A copy every call, never the held array — a caller free to `.sort()` its
 * result (the player does, for review order) must not reorder the deck for
 * everyone else.
 */
export const getCards = cache((course: string, chapter?: number): Card[] => {
  if (chapter === undefined) return allCards(course).slice();
  return held(`practice:cards:${course}:${chapter}`, () =>
    allCards(course).filter((c) => chapterNo(c.chapter) === chapter),
  ).slice();
});

const cardsById = cache((course: string): Map<string, Card> =>
  held(
    `practice:cards-by-id:${course}`,
    () => new Map(allCards(course).map((c) => [c.id, c])),
  ),
);

/** One card by id, or null — the deck ids are unique across the course. */
export const getCard = cache((course: string, id: string): Card | null =>
  cardsById(course).get(id) ?? null,
);
