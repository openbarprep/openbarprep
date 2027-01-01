/**
 * Reader loaders: the course folder, read once and held.
 *
 * Every loader takes the course id first, and is wrapped twice: `cache()` from
 * React memoises within one request, and a module-level Map holds the parse
 * across requests, because the content files do not change while the server
 * runs. `clearContentCache()` drops the Map (tests, and any future watcher).
 */

import { cache } from "react";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { load } from "js-yaml";
import { clearCompiledCache, compiledData } from "./compiled";
import { clearCourseCache, coursePath, courseRoot } from "./course";
import {
  chapterLocale,
  DEFAULT_LOCALE,
  localeChapterPath,
  localeCompiledDir,
} from "./locale";
import { screenForPointer } from "./pointers";
import { chapterNo, type Question } from "./questions";
import { withRowExamples } from "./row-examples";
import { SHORT_DIR, type NotesView } from "./view";
import { chapterToScreens, type Block, type Chapter, type Screen } from "./sections";

export type ChapterSummary = {
  no: number;
  title: string;
  /** The chapter's old hook title, kept as a subtitle. Null when it has none. */
  subtitle: string | null;
  topic: string;
  band: string;
  /** Section screens only — the night-before checklist is not one of them. */
  screenCount: number;
  /**
   * The chapter-end questions that point into this chapter (ten per chapter,
   * 240 in all) — the ones that sit inline in the reader. The bank (400) and
   * sims (200) tiers are phase-3 practice material, reached through
   * `getQuestionsByTier` instead of counted here.
   */
  questionCount: number;
};

export type LoadedChapter = Chapter & { file: string };

export type Link = { href: string; title: string };
export type Neighbours = { prev: Link | null; next: Link | null };

/**
 * `items` may be empty: some mnemonics are only ever spelled out in a prose
 * sentence with no sub-bullets and no `·`-separated run to split (e.g.
 * chapter 4 §4.2.1 "SPATE + J") — the rail then renders a word-only state,
 * the word with no item list under it.
 */
export type Checklist = {
  title: string;
  /** The bullets, markers removed — one tick box each. */
  items: string[];
  /** Non-list blocks above the first list, and below it. */
  before: Block[];
  after: Block[];
};

export type { Question } from "./questions";

export type Mnemonic = { word: string; items: string[] };
export type KeyPoints = { plain: string[]; mnemonic: Mnemonic | null };

export type ProductName =
  | "letter"
  | "how-to-use"
  | "about"
  /* The six that are pages of their own: see `./products`. */
  | "strategy"
  | "schedules"
  | "exam-dates"
  | "one-sheet"
  | "review-sheet"
  | "rule-index";

/* ── the store ─────────────────────────────────────────────────────────── */

const store = new Map<string, unknown>();

/**
 * Keyed on the course root too, so a test that repoints the root is safe.
 *
 * Exported so the sibling content loaders (`practice.ts`) hold their parses in
 * this same store, and `clearContentCache()` empties theirs along with these.
 */
export function held<T>(key: string, make: () => T): T {
  const k = `${courseRoot()}::${key}`;
  if (store.has(k)) return store.get(k) as T;
  const value = make();
  store.set(k, value);
  return value;
}

/** Forget everything read from disk, manifests and course folders included. */
export function clearContentCache() {
  store.clear();
  clearCourseCache();
  clearCompiledCache();
}

/**
 * Entries currently held in the content store — for tests that check a memo
 * does not keep growing (e.g. one call per caller-supplied seed).
 */
export function contentCacheSize(): number {
  return store.size;
}

/* ── files on disk ─────────────────────────────────────────────────────── */

const CHAPTER_FILE = /^\d\d-ch(\d\d)\.md$/;

/**
 * A chapter as `compiled/chapters/index.json` lists it: everything
 * `getChapterList` prints except the question count, which is a join onto the
 * chapter-end tier and is made at read time, exactly as it is from sources.
 */
export type ChapterEntry = {
  no: number;
  file: string;
  title: string;
  /** The chapter's old hook title, kept as a subtitle. Null when it has none. */
  subtitle: string | null;
  topic: string;
  band: string;
  /** Section screens only — the night-before checklist is not one of them. */
  screenCount: number;
};

/** The compiled chapter index, or null when there is none to read. */
const chapterIndex = cache((course: string): ChapterEntry[] | null =>
  held(`chapter-index:${course}`, () =>
    compiledData<ChapterEntry[]>(
      course,
      "chapters",
      compiledChapterIndexFile(chapterLocale(course)),
    ),
  ),
);

/** The chapter files in number order — from the index, or from the folder. */
const chapterFiles = cache((course: string): { no: number; file: string }[] =>
  held(`chapter-files:${course}`, () => {
    const index = chapterIndex(course);
    if (index) return index.map(({ no, file }) => ({ no, file }));
    const dir = coursePath(course, "chapters");
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .map((file) => ({ file, m: CHAPTER_FILE.exec(file) }))
      .filter((e) => e.m)
      .map((e) => ({ no: Number(e.m![1]), file: e.file }))
      .sort((a, b) => a.no - b.no);
  }),
);

/**
 * The three tiers the course ships, in the order a reader meets them.
 * Chapter-end is the only one that sits inline in the reader (counted by
 * `getChapterList` and `countQuestions`, returned whole by `getQuestions`);
 * bank and sims are phase-3 practice material, reached only through
 * `getQuestionsByTier`.
 */
export const TIERS = ["chapter-end", "bank", "sims"] as const;

export type Tier = (typeof TIERS)[number];

/** One question file of a tier: the name it was read from, and its questions. */
export type TierFile = { file: string; questions: Question[] };

/** `compiled/questions-<tier>.json`, field for field. */
export type CompiledTier = { files: TierFile[] };

/**
 * One tier's question files, in name order, each with the questions it holds.
 *
 * The file name is kept because three callers group by it and used to reach
 * for the YAML a second time to get it: the practice bank groups by round
 * (`round-0N-a.yaml`), the exams group by paper (`sim-1-a.yaml`), and the
 * reader flattens the lot. One parse now answers all three.
 */
export const tierFiles = cache((course: string, tier: Tier): TierFile[] =>
  held(`questions:files:${tier}:${course}`, () => {
    const compiled = compiledData<CompiledTier>(course, tier);
    if (compiled) return compiled.files;
    return readTierFiles(course, tier);
  }),
);

/** Every question file of one tier, parsed from YAML in name order. */
function readTierFiles(course: string, tier: Tier): TierFile[] {
  const dir = coursePath(course, "questions", tier);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()
    .map((file) => {
      const doc = load(
        readFileSync(coursePath(course, "questions", tier, file), "utf8"),
      ) as { questions?: Question[] } | null;
      return { file, questions: doc?.questions ?? [] };
    });
}

/** Every question of one tier, flattened in file order. */
function readTierFlat(course: string, tier: Tier): Question[] {
  return tierFiles(course, tier).flatMap((f) => f.questions);
}

/** One tier's questions, grouped by the chapter file they name. */
function byChapterFile(list: Question[]): Map<string, Question[]> {
  const byFile = new Map<string, Question[]>();
  for (const q of list) {
    if (!q?.chapter) continue;
    const l = byFile.get(q.chapter) ?? [];
    l.push(q);
    byFile.set(q.chapter, l);
  }
  return byFile;
}

/** The chapter-end tier alone — the ten questions written for a chapter. */
const chapterEndByChapterFile = cache((course: string): Map<string, Question[]> =>
  held(`questions:chapter-end:${course}`, () =>
    byChapterFile(readTierFlat(course, "chapter-end")),
  ),
);

/**
 * Every question of one tier, whole and in file order — phase 3's index.
 * Chapter-end is 240 across the set, bank 400, sims 200.
 */
export const getQuestionsByTier = cache((course: string, tier: Tier): Question[] =>
  held(`questions:tier:${tier}:${course}`, () => readTierFlat(course, tier)),
);

/**
 * The two answerable tiers by question id — chapter-end and bank, the only
 * ones a practice screen serves. Sims are the phase 4 exam tier, answered
 * through their own gated path, so an id from there is deliberately absent
 * and anything reading this map treats it as unknown.
 *
 * One definition for the server action that checks a posted id, the misses
 * queue that turns saved ids back into questions, and anything after them.
 * Held in the content store like every other parse, so the map is built once
 * per process rather than once per request.
 */
export const questionsById = cache((course: string): Map<string, Question> =>
  held(`questions:by-id:${course}`, () => {
    const out = new Map<string, Question>();
    for (const tier of ["chapter-end", "bank"] as const)
      for (const q of getQuestionsByTier(course, tier)) out.set(q.id, q);
    return out;
  }),
);

/**
 * The chapter-end question ids of every chapter, keyed by chapter number —
 * ten per chapter, in file order.
 *
 * What the chapter map and the chapter landing need to say `2 of 10
 * answered`: the ids to ask the repository about, already bucketed, so the
 * map costs one read of the attempts table rather than one per chapter.
 */
export const chapterEndIdsByChapter = cache(
  (course: string): Map<number, string[]> =>
    held(`questions:chapter-end-ids:${course}`, () => {
      const out = new Map<number, string[]>();
      for (const q of getQuestionsByTier(course, "chapter-end")) {
        const no = chapterNo(q.chapter);
        if (no === 0) continue;
        const list = out.get(no) ?? [];
        list.push(q.id);
        out.set(no, list);
      }
      return out;
    }),
);

/* ── chapters ──────────────────────────────────────────────────────────── */

/**
 * The compiled file one chapter sits in: `compiled/chapters/07.json`, or
 * `compiled/fr/chapters/07.json` for a course read in another locale.
 */
export function compiledChapterFile(no: number, locale = DEFAULT_LOCALE): string {
  return `${localeCompiledDir(locale)}/${String(no).padStart(2, "0")}.json`;
}

/** The compiled chapter index of one locale: `compiled/chapters/index.json`. */
export function compiledChapterIndexFile(locale = DEFAULT_LOCALE): string {
  return `${localeCompiledDir(locale)}/index.json`;
}

/**
 * One chapter, parsed into screens, with the file it came from.
 *
 * One compiled file per chapter, not one for all 24: a reader opens one
 * chapter, and 24 chapters of parsed blocks is 800 KB to `JSON.parse` for the
 * 35 KB they asked for.
 */
export const getChapter = cache((course: string, no: number): LoadedChapter | null =>
  held(`chapter:${course}:${no}`, () => {
    const entry = chapterFiles(course).find((f) => f.no === no);
    if (!entry) return null;
    // One locale per course, and the fallback to English is per file — which
    // the compile has already made when it wrote these, and `localeChapterPath`
    // makes here when there is nothing compiled to read.
    const locale = chapterLocale(course);
    const compiled = compiledData<LoadedChapter>(
      course,
      "chapters",
      compiledChapterFile(no, locale),
    );
    if (compiled) return compiled;
    const md = readFileSync(localeChapterPath(course, locale, entry.file), "utf8");
    return { ...chapterToScreens(md, no), file: entry.file };
  }),
);

/** The compiled file one short chapter sits in: `compiled/short/chapters/07.json`. */
export function compiledShortChapterFile(no: number): string {
  return `${SHORT_DIR}/chapters/${String(no).padStart(2, "0")}.json`;
}

/**
 * The short text of one chapter, or null when the course has none for it. Its
 * tables carry the full notes' tap-to-open row examples (`withRowExamples`).
 */
export const getShortChapter = cache((course: string, no: number): LoadedChapter | null =>
  held(`chapter-short:${course}:${no}`, () => {
    const entry = chapterFiles(course).find((f) => f.no === no);
    if (!entry) return null;
    const compiled = compiledData<LoadedChapter>(course, "chapters", compiledShortChapterFile(no));
    if (compiled) return compiled;
    const path = coursePath(course, SHORT_DIR, "chapters", entry.file);
    if (!existsSync(path)) return null;
    const short = chapterToScreens(readFileSync(path, "utf8"), no);
    const full = getChapter(course, no);
    const screens = short.screens.map((s) => ({
      ...s,
      blocks: withRowExamples(s.blocks, full?.screens.find((f) => f.id === s.id)?.blocks ?? []),
    }));
    return { ...short, screens, file: entry.file };
  }),
);

/**
 * One chapter in the view the reader asked for. No short text means the full
 * one: a missing file costs the short view, never the page.
 */
export function getChapterView(course: string, no: number, view: NotesView): LoadedChapter | null {
  return (view === "short" ? getShortChapter(course, no) : null) ?? getChapter(course, no);
}

/** Every chapter in reading order, with its screen and question counts. */
export const getChapterList = cache((course: string): ChapterSummary[] =>
  held(`chapter-list:${course}`, () => {
    const questions = chapterEndByChapterFile(course);
    const index = chapterIndex(course);
    if (index) {
      // The index carries the chapter parse; the question count is the same
      // join onto the chapter-end tier that the source path makes below.
      return index.map(({ no, file, title, subtitle, topic, band, screenCount }) => ({
        no,
        title,
        subtitle,
        topic,
        band,
        screenCount,
        questionCount: (questions.get(file) ?? []).length,
      }));
    }
    return chapterFiles(course).flatMap(({ no }) => {
      const ch = getChapter(course, no);
      if (!ch) return [];
      return [
        {
          no,
          title: ch.title,
          subtitle: ch.subtitle,
          topic: ch.topic,
          band: ch.band,
          screenCount: sections(ch).length,
          questionCount: (questions.get(ch.file) ?? []).length,
        },
      ];
    });
  }),
);

function sections(ch: LoadedChapter): Screen[] {
  return ch.screens.filter((s) => s.kind === "section");
}

/* ── screens ───────────────────────────────────────────────────────────── */

/**
 * The section screen ids of one chapter, in reading order.
 *
 * What "has this chapter been read" is counted against: the night-before
 * checklist is not one of them, so a chapter is read when its sections are.
 * A chapter this course does not have is an empty list rather than an error —
 * the caller is a plan row naming chapters, and a plan that names a chapter
 * the book dropped should print a row, not take the page down.
 */
export const getScreenIds = cache((course: string, no: number): string[] =>
  held(`screen-ids:${course}:${no}`, () => {
    const ch = getChapter(course, no);
    return ch ? sections(ch).map((s) => s.id) : [];
  }),
);

/** A section screen with its place in the chapter. The checklist is not one. */
export const getScreen = cache(
  (
    course: string,
    no: number,
    id: string,
    view: NotesView = "full",
  ): { screen: Screen; index: number; total: number } | null => {
    const ch = getChapter(course, no);
    if (!ch) return null;
    const list = sections(ch);
    const i = list.findIndex((s) => s.id === id);
    if (i === -1) return null;
    // The place is the full chapter's; the words are the view's. A section the
    // short text lacks prints in full: every address answers in both views.
    const own = getChapterView(course, no, view)?.screens.find((s) => s.id === id);
    return { screen: own ?? list[i], index: i + 1, total: list.length };
  },
);

/**
 * The chapter close: the night-before checklist.
 *
 * `items` are the bullets, as plain texts, to be ticked. The screen is not
 * only bullets, though: a lead-in sentence sits above the list, and chapter 17
 * closes with the "Who Can I Talk To?" Quick Grid table below it. Those blocks
 * are handed back in `before` and `after` — everything that is not a list,
 * split on the first list block — so the close can print the whole screen
 * instead of only the part that ticks.
 */
export const getChecklist = cache(
  (course: string, no: number, view: NotesView = "full"): Checklist | null => {
    const ch = getChapterView(course, no, view);
    const screen = ch?.screens.find((s) => s.kind === "checklist");
    if (!screen) return null;
    const items = screen.blocks
      .filter((b) => b.kind === "list")
      .flatMap((b) => listItems(b.md));
    const first = screen.blocks.findIndex((b) => b.kind === "list");
    const rest = first === -1 ? screen.blocks : screen.blocks.slice(0, first);
    const notList = (b: Block) => b.kind !== "list";
    return {
      title: screen.title,
      items,
      before: rest.filter(notList),
      after: first === -1 ? [] : screen.blocks.slice(first + 1).filter(notList),
    };
  },
);

/** Previous and next within a chapter; the last section leads to the close. */
export const getNeighbours = cache(
  (course: string, no: number, id: string): Neighbours => {
    const ch = getChapter(course, no);
    if (!ch) return { prev: null, next: null };
    const list = sections(ch);
    const base = `/${course}/chapters/${no}`;
    const close: Link = { href: `${base}/close`, title: "Night-before checklist" };
    const landing: Link = { href: base, title: ch.title };
    const link = (s: Screen): Link => ({ href: `${base}/${s.id}`, title: s.title });

    if (id === `${no}.checklist` || id === "close")
      return { prev: list.length ? link(list[list.length - 1]) : landing, next: null };

    const i = list.findIndex((s) => s.id === id);
    if (i === -1) return { prev: null, next: null };
    return {
      prev: i === 0 ? landing : link(list[i - 1]),
      next: i === list.length - 1 ? close : link(list[i + 1]),
    };
  },
);

/* ── questions ────────────────────────────────────────────────── */

/** The section screen ids of a chapter, in reading order. */
function screenIds(ch: LoadedChapter): string[] {
  return sections(ch).map((s) => s.id);
}

/**
 * The questions of `list` that belong to `sectionId` under the one rule in
 * `screenForPointer`. A question belongs to exactly one screen, so a parent
 * never counts its children a second time and a pointer left at a group H2 is
 * not lost.
 */
function onScreen(
  list: Question[],
  ids: string[],
  sectionId: string,
): Question[] {
  return list.filter((q) => screenForPointer(ids, String(q.section)) === sectionId);
}

/** How many chapter-end questions hang off this section screen. */
export const countQuestions = cache(
  (course: string, no: number, sectionId: string): number => {
    const ch = getChapter(course, no);
    if (!ch) return 0;
    const list = chapterEndByChapterFile(course).get(ch.file) ?? [];
    return onScreen(list, screenIds(ch), sectionId).length;
  },
);

/**
 * The chapter-end questions on a section screen, whole and in file order —
 * what phase 3 prints under the blocks.
 */
export const getQuestions = cache(
  (course: string, no: number, sectionId: string): Question[] => {
    const ch = getChapter(course, no);
    if (!ch) return [];
    const list = chapterEndByChapterFile(course).get(ch.file) ?? [];
    return onScreen(list, screenIds(ch), sectionId);
  },
);

/* ── key points ────────────────────────────────────────────────────────── */

const BULLET = /^(\s*)(?:\d+[.)]|[-*])\s+(.*)$/;

/** Top-level items of a markdown list, markers removed, inline markdown kept. */
function listItems(md: string): string[] {
  const rows = md
    .split("\n")
    .map((l) => BULLET.exec(l))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => ({ indent: m[1].length, text: m[2].trim() }));
  if (!rows.length) return [];
  const top = Math.min(...rows.map((r) => r.indent));
  return rows.filter((r) => r.indent === top).map((r) => r.text);
}

const PLAIN_ENGLISH = /^\*\*Plain English[.:]?\*\*/;
const MNEMONIC_LINE = /^\s*(?:[-*]\s+)?\*\*\s*Mnemonic\b/;
const MNEMONIC_WORD = /\*\*\s*Mnemonic\s*(?:[—–:-])\s*([^*:]+?)\s*:?\*\*/;
const ALL_CAPS = /\b([A-Z][A-Z+ ]*[A-Z])\b/;

/**
 * The rail's two lists. `plain` is the list under the screen's Plain English
 * paragraph (fallback: the screen's first list); `mnemonic` is a mnemonic
 * block, or the mnemonic line inside a rule box, with its own sub-bullets.
 */
export function getKeyPoints(screen: Screen): KeyPoints {
  return { plain: plainPoints(screen), mnemonic: screenMnemonic(screen) };
}

/**
 * The screen's mnemonic on its own — a mnemonic block, or the mnemonic line
 * inside one of its rule boxes. The rail prints this; `getKeyPoints` keeps the
 * pair for the practice screens of the phases after this one.
 */
export function getMnemonic(screen: Screen): Mnemonic | null {
  return screenMnemonic(screen);
}

/** The titles of the screen's rule boxes, in the order they appear. */
export function getRuleTitles(screen: Screen): string[] {
  return screen.blocks.flatMap((b) =>
    b.kind === "rule" && b.label ? [b.label.replace(/\.$/, "")] : [],
  );
}

function plainPoints(screen: Screen): string[] {
  const blocks = screen.blocks;
  const peIndex = blocks.findIndex(
    (b) => b.kind === "prose" && PLAIN_ENGLISH.test(b.md.trim()),
  );
  if (peIndex !== -1) {
    // The list need not be the very next block — a screen sometimes drops an
    // extra prose paragraph between the Plain English paragraph and its list.
    const after = blocks.slice(peIndex + 1).find((b) => b.kind === "list");
    if (after) return listItems(after.md);
  }
  const first = blocks.find((b) => b.kind === "list");
  return first ? listItems(first.md) : [];
}

function screenMnemonic(screen: Screen): Mnemonic | null {
  const own = screen.blocks.find((b) => b.kind === "mnemonic");
  if (own) {
    const found = parseMnemonic(own.md);
    if (found) return found;
  }
  for (const b of screen.blocks) {
    if (b.kind !== "rule") continue;
    const found = parseMnemonic(b.md);
    if (found) return found;
  }
  return null;
}

/** Pull `word` and `items` out of the first mnemonic line in a block. */
function parseMnemonic(md: string): Mnemonic | null {
  const lines = md.split("\n");
  const i = lines.findIndex((l) => MNEMONIC_LINE.test(l));
  if (i === -1) return null;
  const line = lines[i];

  const bold = /\*\*(.*?)\*\*/.exec(line);
  const rest = bold ? line.slice(bold.index + bold[0].length) : "";
  const word =
    MNEMONIC_WORD.exec(line)?.[1]?.trim() || ALL_CAPS.exec(rest)?.[1]?.trim() || "";
  if (!word || word.length > 40) return null;

  return { word, items: mnemonicItems(lines, i, rest, word) };
}

/** Escape a string for embedding literally inside a `RegExp`. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Sub-bullets under the mnemonic line; failing that, its `·` separated run. */
function mnemonicItems(lines: string[], i: number, rest: string, word: string): string[] {
  const indent = BULLET.exec(lines[i])?.[1].length ?? 0;
  const nested: string[] = [];
  for (let j = i + 1; j < lines.length; j++) {
    if (!lines[j].trim()) break;
    const m = BULLET.exec(lines[j]);
    if (!m || m[1].length <= indent) break;
    nested.push(plainText(m[2]));
  }
  if (nested.length) return nested;
  if (!rest.includes("·")) return [];
  // When the word sits in plain text before the dash (not inside the bold
  // "**Mnemonic — WORD**" span, so still present in `rest`), e.g. "CLAW —
  // Competent and diligent work …", with or without a label before the word,
  // the first `·`-separated part still carries that lead-in.
  // Strip everything up to and including the word and its dash.
  const leadIn = new RegExp(`^.*?\\b${escapeRegExp(word)}\\b\\s*[—–-]\\s*`);
  return rest
    .split("·")
    .map((part, idx) => {
      const text = idx === 0 ? plainText(part).replace(leadIn, "") : plainText(part);
      return text.replace(/^[—–-]\s*/, "").replace(/\.$/, "").trim();
    })
    .filter(Boolean);
}

/** Drop bold markers; a mnemonic item is a label, not a sentence. */
function plainText(s: string): string {
  return s.replace(/\*\*/g, "").trim();
}

/* ── products ──────────────────────────────────────────────────────────── */

const FRONT_MATTER = "01-front-matter.md";
const ABOUT = "31-about-open-bar-review.md";

/**
 * The file each product is read out of, or the prefix that finds it.
 *
 * Most of them are named for what they are and the name is the name. The
 * review sheet is not: it is an export of chapter 27, named after that
 * chapter's TITLE, and a title is a sentence somebody edits. Writing the
 * whole of it here — `27-the-last-48-hours-every-night-before-che.md` —
 * made the product page depend on a sentence in the book, and the page went
 * blank the first time the title moved.
 *
 * So its entry is the two-digit prefix and nothing else: `27-` means "the
 * `27-` file in the products folder, whatever it is called today". The
 * folder holds one file per prefix, which is what makes the prefix an
 * address. `29-rule-index.md` keeps its literal because it has one — the
 * chapter is called "Rule index" and the name is not a sentence.
 */
export const PRODUCT_FILES: Record<ProductName, string> = {
  letter: FRONT_MATTER,
  "how-to-use": FRONT_MATTER,
  about: ABOUT,
  strategy: "strategy.md",
  schedules: "schedules.md",
  "exam-dates": "exam-dates.md",
  "one-sheet": "one-sheet.md",
  "review-sheet": "27-",
  "rule-index": "29-rule-index.md",
};

/** The products that are pages of their own, printed file and all. */
const WHOLE_FILE = new Set<ProductName>([
  "strategy",
  "schedules",
  "exam-dates",
  "one-sheet",
  "review-sheet",
  "rule-index",
]);

/**
 * A product's markdown.
 *
 * The letter, the how-to and the about page are printed under a heading the
 * page already wrote, so their H1 is dropped and the letter and the how-to
 * are slices of the front matter. The page products are the file whole,
 * H1 and all: the page takes its title from that line and `./products` cuts
 * the contents out of the same text, so dropping it here would mean reading
 * the file twice to get it back.
 *
 * Read from `products/` and not from `compiled/`: the product markdown is a
 * handful of small files that `stage-bundle.ts` puts next to the worker, and
 * the compile deliberately leaves them alone (see `compiled.ts`).
 */
export const getProductMd = cache((course: string, name: ProductName): string =>
  held(`product:${course}:${name}`, () => {
    if (WHOLE_FILE.has(name)) return readProduct(course, productFile(course, name)).trim();
    if (name === "about") return withoutH1(readProduct(course, ABOUT));
    const lines = readProduct(course, FRONT_MATTER).split("\n");
    if (lines.length <= 1) return "";
    if (name === "letter") {
      const end = lines.findIndex((l) => l.trim() === "---");
      return withoutH1(lines.slice(0, end === -1 ? lines.length : end).join("\n"));
    }
    const start = lines.findIndex((l) => /^#\s+How to use this course\s*$/.test(l));
    if (start === -1) return "";
    const rest = lines.slice(start + 1);
    const nextH1 = rest.findIndex((l) => /^#\s/.test(l));
    return (nextH1 === -1 ? rest : rest.slice(0, nextH1)).join("\n").trim();
  }),
);

function readProduct(course: string, file: string): string {
  if (!file) return "";
  const path = coursePath(course, "products", file);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

/** A `PRODUCT_FILES` entry that starts with a chapter's two-digit prefix. */
const NUMBERED = /^(\d\d)-/;

/** ...and one that is ONLY that prefix, so there is no name to try first. */
const PREFIX_ONLY = /^\d\d-$/;

/**
 * The name on disk.
 *
 * A listed spelling that exists wins and costs nothing. A prefix-only entry
 * (`27-`) has no spelling to try, so the folder is read: the one `.md` file
 * whose name starts with that prefix, which is the address the entry meant.
 * A listed spelling that has GONE falls back the same way, so a renamed
 * export empties no page.
 *
 * Sorted before the search, so a folder that somehow holds two files under
 * one prefix answers the same way twice rather than however the directory
 * happens to be laid out. A course with no products folder is an empty name,
 * not a throw, and an empty name reads as empty markdown.
 */
function productFile(course: string, name: ProductName): string {
  const listed = PRODUCT_FILES[name];
  if (!PREFIX_ONLY.test(listed) && existsSync(coursePath(course, "products", listed)))
    return listed;
  const prefix = NUMBERED.exec(listed)?.[1];
  const dir = coursePath(course, "products");
  if (!prefix || !existsSync(dir)) return "";
  return (
    readdirSync(dir)
      .sort()
      .find((f) => f.startsWith(`${prefix}-`) && f.endsWith(".md")) ?? ""
  );
}

function withoutH1(md: string): string {
  return md.replace(/^#\s.*$/m, "").trim();
}
