/**
 * Read-only access to courses/mpre/ for the PDF/DOCX build.
 *
 * This intentionally does NOT go through src/lib/content/loaders.ts: those
 * loaders decide between "compiled" JSON and source files based on the
 * running app's course-root/env setup, which this standalone script does not
 * have. The build has to read courses/mpre/ directly, every time, so a PDF
 * always reflects the source files on disk.
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { load } from "js-yaml";
import type { Question } from "../../src/lib/content/questions";
import { smartQuotes } from "./typography";

export const REPO_ROOT = path.resolve(__dirname, "..", "..");
export const COURSE_ROOT = path.join(REPO_ROOT, "courses", "mpre");

function p(...parts: string[]): string {
  return path.join(COURSE_ROOT, ...parts);
}

/* ── chapters ─────────────────────────────────────────────────────────── */

const CHAPTER_FILE = /^\d\d-ch(\d\d)\.md$/;

export type ChapterFile = { no: number; file: string };

export function listChapterFiles(): ChapterFile[] {
  return readdirSync(p("chapters"))
    .map((file) => ({ file, m: CHAPTER_FILE.exec(file) }))
    .filter((e): e is { file: string; m: RegExpExecArray } => Boolean(e.m))
    .map((e) => ({ no: Number(e.m[1]), file: e.file }))
    .sort((a, b) => a.no - b.no);
}

/** The full notes: what the rule index is made from. */
export function readChapterMd(file: string): string {
  return smartQuotes(readFileSync(p("chapters", file), "utf8"));
}

/**
 * The short text, which is what the book prints. No fallback to the full one:
 * a book with one long chapter in it is a mistake, so a missing file stops
 * the build.
 */
export function readShortChapterMd(file: string): string {
  return smartQuotes(readFileSync(p("short", "chapters", file), "utf8"));
}

/* ── products ─────────────────────────────────────────────────────────── */

export function readProductMd(file: string): string {
  const full = p("products", file);
  if (!existsSync(full)) return "";
  return smartQuotes(readFileSync(full, "utf8"));
}

/** Find the one products/ file starting with a two-digit prefix, e.g. "27-". */
export function findProductByPrefix(prefix: string): string {
  const dir = p("products");
  const hit = readdirSync(dir)
    .sort()
    .find((f) => f.startsWith(`${prefix}-`) && f.endsWith(".md"));
  return hit ?? "";
}

export function readFacts(): Record<string, unknown> {
  return JSON.parse(readFileSync(p("products", "FACTS.json"), "utf8"));
}

/** Recursively apply smartQuotes to every string in a parsed YAML/JSON value. */
function smartQuotesDeep<T>(value: T): T {
  if (typeof value === "string") return smartQuotes(value) as unknown as T;
  if (Array.isArray(value)) return value.map(smartQuotesDeep) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = smartQuotesDeep(v);
    return out as T;
  }
  return value;
}

export function readManifest(): Record<string, unknown> {
  // manifest.yaml's subject names ("Lawyers' duties to the public...") print
  // straight onto covers and the practice-exam score-by-subject table, same
  // as any other product text, so they get the same typographic pass.
  return smartQuotesDeep(load(readFileSync(p("manifest.yaml"), "utf8")) as Record<string, unknown>);
}

/* ── questions ────────────────────────────────────────────────────────── */

export type TierFile = { file: string; questions: Question[] };

function readYamlQuestionDir(dir: string): TierFile[] {
  const full = p("questions", dir);
  if (!existsSync(full)) return [];
  return readdirSync(full)
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()
    .map((file) => {
      const doc = load(readFileSync(path.join(full, file), "utf8")) as {
        questions?: Question[];
      } | null;
      return { file, questions: (doc?.questions ?? []).map(smartQuotesQuestion) };
    });
}

function smartQuotesQuestion(q: Question): Question {
  const options: Record<string, string> = {};
  for (const k of Object.keys(q.options ?? {})) options[k] = smartQuotes(q.options[k]);
  const whyWrong: Record<string, string> = {};
  for (const k of Object.keys(q.why_wrong ?? {})) whyWrong[k] = smartQuotes(q.why_wrong[k]);
  return {
    ...q,
    stem: smartQuotes(q.stem),
    why_right: smartQuotes(q.why_right),
    options,
    why_wrong: whyWrong,
  };
}

export function readChapterEndQuestions(): TierFile[] {
  return readYamlQuestionDir("chapter-end");
}

export function readBankQuestions(): TierFile[] {
  return readYamlQuestionDir("bank");
}

export function readSimQuestions(): TierFile[] {
  return readYamlQuestionDir("sims");
}

/* ── cards ────────────────────────────────────────────────────────────── */

export type Card = {
  id: string;
  chapter: string;
  section: string;
  rule?: string;
  kind?: string;
  front: string;
  back: string;
  status?: string;
};

export function readCards(file: string): Card[] {
  const full = p("cards", file);
  if (!existsSync(full)) return [];
  const doc = load(readFileSync(full, "utf8")) as { cards?: Card[] } | null;
  return (doc?.cards ?? []).map((c) => ({ ...c, front: smartQuotes(c.front), back: smartQuotes(c.back) }));
}

export function listCardFiles(): string[] {
  return readdirSync(p("cards"))
    .filter((f) => /^\d\d-ch\d\d\.yaml$/.test(f))
    .sort();
}
