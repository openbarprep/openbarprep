/**
 * Whole-course content check: every chapter parses to screens, every question
 * and card points at a screen that exists, every question is answerable, ids
 * are unique, the manifest covers each chapter once, and the PDFs are there.
 * Read-only — it never edits content.
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import { coursePathIn, loadManifest } from "./course";
import { readSittings, sittingsSection } from "./exam-dates";
import { screenForPointer } from "./pointers";
import { parseProduct } from "./products";
import { rowExampleIssues } from "./row-examples";
import { chapterToScreens, type Chapter } from "./sections";

type Q = {
  id: string;
  chapter: string;
  section: string;
  options: Record<string, string>;
  answer: string;
  why_right: string;
  why_wrong: Record<string, string>;
};

type Card = {
  id: string;
  chapter: string;
  section: string;
  front: string;
  back: string;
};

export type Counts = {
  chapters: number;
  screens: number;
  questions: number;
  cards: number;
  pdfs: number;
};

export type ValidationResult = {
  ok: boolean;
  errors: string[];
  counts: Counts;
};

const LETTERS = ["A", "B", "C", "D"];

/**
 * A side-by-side table's ROW EXAMPLES list (Stage 7 part 2) must give every
 * row exactly one example and every example exactly one row, matched by the
 * row's first cell. A bullet that matches nothing would never be shown on
 * the reading screen, so it fails the check loudly rather than going quiet.
 */
export function rowExampleErrors(file: string, ch: Chapter): string[] {
  return ch.screens.flatMap((s) => rowExampleIssues(s.blocks).map((e) => `${file} ${s.id}: ${e}`));
}
const TIERS = ["chapter-end", "bank", "sims"];

/**
 * The edition is written once, in the manifest: the course page and every PDF
 * cover read it there. Two pages of prose also name it in a sentence (the
 * letter and the About page), so any "first edition, 2027" in `products/` has
 * to say what the manifest says.
 */
export function editionErrors(edition: string, productsDir: string): string[] {
  if (!existsSync(productsDir)) return [];
  return readdirSync(productsDir)
    .filter((f) => f.endsWith(".md") || f.endsWith(".json"))
    .sort()
    .flatMap((f) =>
      [...readFileSync(join(productsDir, f), "utf8").matchAll(/\b\w+ edition, \d{4}/gi)]
        .filter((hit) => hit[0].toLowerCase() !== edition.toLowerCase())
        .map((hit) => `products/${f}: says "${hit[0]}", the manifest says "${edition}"`),
    );
}

export function validateCourse(courseId: string, root?: string): ValidationResult {
  const errors: string[] = [];
  const m = loadManifest(courseId, root);

  const chDir = coursePathIn(root, courseId, "chapters");
  const files = readdirSync(chDir)
    .filter((f) => /^\d\d-ch\d\d\.md$/.test(f))
    .sort();

  const screensByChapter = new Map<number, Set<string>>();
  const bandByChapter = new Map<number, string>();
  for (const f of files) {
    const no = Number(f.match(/ch(\d\d)/)![1]);
    const ch = chapterToScreens(readFileSync(join(chDir, f), "utf8"), no);
    const ids = new Set(ch.screens.map((s) => s.id));
    screensByChapter.set(no, ids);
    bandByChapter.set(no, ch.band);
    if (![...ids].some((i) => i !== `${no}.checklist`))
      errors.push(`${f}: no section screens`);
    if (!ids.has(`${no}.checklist`))
      errors.push(`${f}: no night-before checklist`);
    errors.push(...rowExampleErrors(f, ch));
  }

  const covered = m.subjects.flatMap((s) => s.chapters).sort((a, b) => a - b);
  const expected = Array.from({ length: files.length }, (_, i) => i + 1);
  if (covered.join() !== expected.join())
    errors.push("manifest subjects do not cover chapters 1..N exactly once");

  /**
   * The manifest's percentage band and the chapter opener's have to agree, or
   * the same subject is advertised two ways. The book writes the range with a
   * hyphen and the manifest with an en dash, so compare on the hyphen form.
   */
  const band = (b: string) => b.replace(/\u2013/g, "-").trim();
  for (const s of m.subjects) {
    for (const no of s.chapters) {
      const opener = bandByChapter.get(no);
      if (opener === undefined) continue; // no such chapter: the coverage check says so
      if (band(opener) !== band(s.band))
        errors.push(
          `chapter ${no}: band mismatch (opener ${opener}, manifest ${s.band} for "${s.name}")`,
        );
    }
  }

  /**
   * A pointer is good when it resolves to a screen under the one rule the
   * loaders count by (`screenForPointer`): the deepest screen at or above the
   * pointer, or failing that the first screen under it — an H2 with only H3
   * children has no `N.k` screen of its own, so "6.1" is satisfied by "6.1.1".
   */
  const sectionOk = (chNo: number, sec: string) => {
    const ids = screensByChapter.get(chNo);
    return !!ids && screenForPointer([...ids], sec) !== null;
  };

  /** Extracts the chapter number from a `chNN`-bearing pointer, or null if unreadable. */
  const chapterNo = (chapter: string): number | null => {
    const match = String(chapter).match(/ch(\d\d)/);
    return match ? Number(match[1]) : null;
  };

  const seen = new Set<string>();
  let questions = 0;
  let cards = 0;

  for (const tier of TIERS) {
    const dir = coursePathIn(root, courseId, "questions", tier);
    if (!existsSync(dir)) {
      errors.push(`missing ${tier}`);
      continue;
    }
    for (const f of readdirSync(dir)
      .filter((x) => x.endsWith(".yaml"))
      .sort()) {
      let doc: { questions?: Q[] } | Q[];
      try {
        doc = load(readFileSync(join(dir, f), "utf8")) as
          | { questions?: Q[] }
          | Q[];
      } catch (e) {
        errors.push(`${tier}/${f}: unreadable YAML (${(e as Error).message})`);
        continue;
      }
      const qs = Array.isArray(doc) ? doc : (doc?.questions ?? []);
      for (const q of qs) {
        questions++;
        if (seen.has(q.id)) errors.push(`${tier}/${f}: duplicate id ${q.id}`);
        seen.add(q.id);
        const chNo = chapterNo(q.chapter);
        if (chNo === null) {
          errors.push(`${tier}/${f}: ${q.id} has no readable chapter (${q.chapter})`);
        } else if (!sectionOk(chNo, String(q.section))) {
          errors.push(
            `${tier}/${f}: ${q.id} points at missing section ${q.section}`,
          );
        }
        for (const L of LETTERS)
          if (!q.options?.[L]) errors.push(`${tier}/${f}: ${q.id} missing option ${L}`);
        if (!LETTERS.includes(q.answer))
          errors.push(`${tier}/${f}: ${q.id} bad answer`);
        if (!q.why_right) errors.push(`${tier}/${f}: ${q.id} no why_right`);
        for (const L of LETTERS.filter((x) => x !== q.answer))
          if (!q.why_wrong?.[L])
            errors.push(`${tier}/${f}: ${q.id} no why_wrong ${L}`);
      }
    }
  }

  // Card ids are deduped the way question ids are, in their own namespace: a
  // repeat id means two cards fight over one row of progress.
  const seenCards = new Set<string>();
  const cdir = coursePathIn(root, courseId, "cards");
  for (const f of readdirSync(cdir)
    .filter((x) => x.endsWith(".yaml"))
    .sort()) {
    let doc: { cards?: Card[] };
    try {
      doc = load(readFileSync(join(cdir, f), "utf8")) as { cards?: Card[] };
    } catch (e) {
      errors.push(`cards/${f}: unreadable YAML (${(e as Error).message})`);
      continue;
    }
    for (const c of doc?.cards ?? []) {
      cards++;
      if (seenCards.has(c.id)) errors.push(`cards/${f}: duplicate card id ${c.id}`);
      seenCards.add(c.id);
      const chNo = chapterNo(c.chapter);
      if (chNo === null) {
        errors.push(`cards/${f}: ${c.id} has no readable chapter (${c.chapter})`);
      } else if (!sectionOk(chNo, String(c.section))) {
        errors.push(`cards/${f}: ${c.id} points at missing section ${c.section}`);
      }
      if (!c.front || !c.back) errors.push(`cards/${f}: ${c.id} empty side`);
    }
  }

  const fdir = coursePathIn(root, courseId, "files");
  const pdfs = existsSync(fdir)
    ? readdirSync(fdir).filter((f) => f.endsWith(".pdf")).length
    : 0;
  if (pdfs !== 10) errors.push(`expected 10 PDFs, found ${pdfs}`);

  // The exam dates page reads its table by the calendar, so every date in it
  // has to be one it can read. A course without the page has nothing to check.
  if (existsSync(coursePathIn(root, courseId, "products", "exam-dates.md"))) {
    try {
      const dated = sittingsSection(
        parseProduct(readFileSync(coursePathIn(root, courseId, "products", "exam-dates.md"), "utf8")),
      );
      if (!dated) throw new Error("exam-dates.md: no table of sittings");
      readSittings(dated.table);
    } catch (e) {
      errors.push(`products/${(e as Error).message}`);
    }
  }

  errors.push(...editionErrors(m.edition, coursePathIn(root, courseId, "products")));

  return {
    ok: errors.length === 0,
    errors,
    counts: {
      chapters: files.length,
      screens: [...screensByChapter.values()].reduce((a, s) => a + s.size, 0),
      questions,
      cards,
      pdfs,
    },
  };
}
