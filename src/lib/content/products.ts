/**
 * The products that are pages: five that are PDFs too, and the exam dates.
 *
 * The exam dates (`exam-dates.md`) are a page and nothing else. They go out of
 * date, so no PDF carries them; `./exam-dates` reads the table in the file.
 *
 * The exam strategy, the study schedules, the one-sheet, the review sheet and
 * the rule index are each one markdown file in `products/`, written to be
 * printed. Nothing here rewrites them: this module cuts a file into the parts
 * a screen needs — the title, the lead, the sections, the contents list — and
 * the pages print those parts in the reader's own grammar.
 *
 * Where the sections are cut is the one decision worth writing down. The
 * brief says "the H2 headings", and for four of the five files that is what
 * happens; the schedules write their sections as H1s, and the review sheet
 * writes its 24 chapter checklists as H3s. So the level is the shallowest one
 * the body uses rather than the number 2, and `shift` says how far the body
 * has to move to print at H2 — which is what makes the same rail work over
 * all five files instead of over four of them.
 *
 * Held through `held()` in `./loaders`, so `clearContentCache()` drops these
 * parses with the rest.
 */

import { cache } from "react";
import { fileSizes } from "@/lib/files";
import { getFacts } from "./facts";
import { getProductMd, held } from "./loaders";
import { slugify } from "./slug";

/** The six, in the order the menus print them. */
export const PAGE_PRODUCTS = [
  "strategy",
  "schedules",
  "exam-dates",
  "one-sheet",
  "review-sheet",
  "rule-index",
] as const;

export type PageProduct = (typeof PAGE_PRODUCTS)[number];

export function isPageProduct(name: string): name is PageProduct {
  return (PAGE_PRODUCTS as readonly string[]).includes(name);
}

/**
 * Which FACTS product each page is the text of: the `n` on the download. The
 * exam dates have none.
 */
export const PRODUCT_PDF: Partial<Record<PageProduct, number>> = {
  "one-sheet": 6,
  strategy: 7,
  schedules: 8,
  "review-sheet": 9,
  "rule-index": 10,
};

/**
 * The second half of the label line, at the time the schedules give the
 * product: the strategy is twenty-five minutes the first time, the one-sheet
 * twenty, the review sheet ten minutes a half. The schedules and the rule
 * index are not read at all — they are opened when something is wanted from
 * them — and a minute count on either would be an invented number.
 */
export const PRODUCT_TIME: Record<PageProduct, string> = {
  strategy: "25 min",
  schedules: "lookup",
  "exam-dates": "lookup",
  "one-sheet": "20 min",
  "review-sheet": "10 min a half",
  "rule-index": "lookup",
};

/** `/mpre/strategy` — where a plan row and a downloads row send the reader. */
export function productHref(course: string, name: PageProduct): string {
  return `/${course}/${name}`;
}

/**
 * The download behind a page: its route, the name FACTS gives it, and how big
 * it is. Null for a page with no PDF, and for a course with no `FACTS.json` — a page without a download
 * line is worth serving; a page that throws is not.
 */
export function productPdf(
  course: string,
  name: PageProduct,
): { href: string; name: string; bytes: number | undefined } | null {
  const n = PRODUCT_PDF[name];
  if (n === undefined) return null;
  let found;
  try {
    found = getFacts(course).products.find((p) => p.n === n);
  } catch {
    return null;
  }
  if (!found) return null;
  return {
    href: `/files/${course}/${found.file}`,
    name: found.name,
    bytes: fileSizes(course)[found.file],
  };
}

/* ── the document ──────────────────────────────────────────────────────── */

/** One entry of the contents rail: the heading, and the id it jumps to. */
export type TocEntry = { id: string; text: string };

/** One section of a product: its heading, its markdown, and its bullets. */
export type ProductSection = TocEntry & {
  /** The heading level it was written at, before the shift. */
  level: number;
  /** Everything under the heading, up to the next one at the same level. */
  md: string;
  /** Its top-level bullets, markers removed — what the review sheet ticks. */
  items: string[];
};

/**
 * A heading that sits in the lead, above the first section, with the file's
 * own text under it.
 *
 * The schedules open with "How to use these plans" before the first plan —
 * written a level below the sections, so it is not one — and a reader who
 * cannot reach it from the contents cannot reach it at all on a page eight
 * screens long. `md` is the slice of the file from the heading line down, so
 * it prints at the level it was written at and is not rebuilt from parts.
 */
export type LeadPart = TocEntry & { md: string };

export type ProductDoc = {
  /** The file's H1, which the page prints as its title. */
  title: string;
  /** The prose between the title and the first heading of any kind. */
  lead: string;
  /** The headings inside the lead, in the order they are written. */
  leadParts: LeadPart[];
  sections: ProductSection[];
  /** How far the body's headings move to print at H2. Never negative. */
  shift: number;
};

const HEADING = /^(#{1,6})\s+(.*?)\s*#*$/;
const FENCE = /^\s*(```|~~~)/;
const BULLET = /^(\s*)(?:\d+[.)]|[-*])\s+(.*)$/;

type Found = { line: number; level: number; text: string };

/** Every heading in the file, skipping anything inside a fenced block. */
function headings(lines: string[]): Found[] {
  const out: Found[] = [];
  let fenced = false;
  lines.forEach((line, i) => {
    if (FENCE.test(line)) fenced = !fenced;
    if (fenced) return;
    const m = HEADING.exec(line);
    if (m) out.push({ line: i, level: m[1].length, text: m[2].trim() });
  });
  return out;
}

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

/** Two sections with the same words get `-2`, `-3`: an id is an address. */
function uniqueId(text: string, taken: Set<string>): string {
  const base = slugify(text) || "section";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

export function parseProduct(md: string): ProductDoc {
  const empty: ProductDoc = {
    title: "",
    lead: "",
    leadParts: [],
    sections: [],
    shift: 0,
  };
  if (!md.trim()) return empty;

  const lines = md.split("\n");
  const all = headings(lines);
  // The title is an H1 on the first line of prose; a file without one keeps
  // everything as body rather than promoting a section to the title.
  const first = all[0];
  const hasTitle = first !== undefined && first.level === 1;
  const title = hasTitle ? first.text : "";
  const bodyFrom = hasTitle ? first.line + 1 : 0;
  const body = all.filter((h) => h.line >= bodyFrom);
  if (!body.length)
    return { ...empty, title, lead: lines.slice(bodyFrom).join("\n").trim() };

  const level = Math.min(...body.map((h) => h.level));
  const cuts = body.filter((h) => h.level === level);

  // Ids are handed out in the order they appear on the page, lead first, so
  // two headings with the same words get `-2` in reading order.
  const taken = new Set<string>();

  // Anything headed above the first section. The lead's own cut is the
  // shallowest level IT uses, which is always deeper than `level` — a heading
  // at `level` would have been the first section.
  const inLead = body.filter((h) => h.line < cuts[0].line);
  const leadLevel = inLead.length ? Math.min(...inLead.map((h) => h.level)) : 0;
  const leadCuts = inLead.filter((h) => h.level === leadLevel);
  const leadEnd = leadCuts.length ? leadCuts[0].line : cuts[0].line;
  const lead = lines.slice(bodyFrom, leadEnd).join("\n").trim();

  const leadParts = leadCuts.map((h, i) => {
    const end = i + 1 < leadCuts.length ? leadCuts[i + 1].line : cuts[0].line;
    return {
      id: uniqueId(h.text, taken),
      text: h.text,
      // The heading line and everything under it, so it renders at the level
      // the file wrote it at rather than at the sections' level.
      md: lines.slice(h.line, end).join("\n").trim(),
    };
  });

  const sections = cuts.map((h, i) => {
    const end = i + 1 < cuts.length ? cuts[i + 1].line : lines.length;
    const text = h.text;
    const sectionMd = lines.slice(h.line + 1, end).join("\n").trim();
    return {
      id: uniqueId(text, taken),
      text,
      level,
      md: sectionMd,
      items: listItems(sectionMd),
    };
  });

  return { title, lead, leadParts, sections, shift: Math.max(0, 2 - level) };
}

/** One product, cut up. */
export const getProductDoc = cache((course: string, name: PageProduct): ProductDoc =>
  held(`product-doc:${course}:${name}`, () => parseProduct(getProductMd(course, name))),
);

/**
 * The contents rail: every heading on the page, and the id it jumps to, in
 * the order they are printed — the lead's own headings first, then the
 * sections. A file whose lead has no headings is its sections and nothing
 * else, which is four of the five.
 */
export const getProductToc = cache((course: string, name: PageProduct): TocEntry[] => {
  const doc = getProductDoc(course, name);
  return [...doc.leadParts, ...doc.sections].map(({ id, text }) => ({ id, text }));
});

/* ── the rule index ────────────────────────────────────────────────────── */

/** One line of the rule index: `**Rule 1.6** Confidentiality — **Ch 6, 7**`. */
export type RuleLine = {
  /** The page anchor: `rule-1-6`, `cjc-rule-2-11`. */
  id: string;
  /** The bold span the line opens with: `Rule 1.6`. */
  label: string;
  /** The number alone, for the jump list: `1.6`. */
  no: string;
  /**
   * Everything after the bold number, markdown and all: the title, the em
   * dash, and the chapters. The register prints it in its own column beside
   * the number, which is why it is cut here rather than at the screen.
   */
  rest: string;
  /** The whole line, markdown and all, for printing. */
  md: string;
};

const RULE_LINE = /^\s*[-*]\s+\*\*((?:CJC\s+)?Rule\s+[^*]+?)\*\*\s*(.*)$/;

/**
 * The rules of one code, in the order the index prints them.
 *
 * A bullet that does not open with a bold rule number is not a rule line and
 * is skipped rather than guessed at: the two headed lists are the whole file,
 * and a prose bullet under one of them would otherwise become an anchor
 * nobody can name.
 */
export function ruleLines(md: string): RuleLine[] {
  const out: RuleLine[] = [];
  for (const line of md.split("\n")) {
    const m = RULE_LINE.exec(line);
    if (!m) continue;
    const label = m[1].replace(/\s+/g, " ").trim();
    out.push({
      id: slugify(label),
      label,
      no: label.replace(/^(?:CJC\s+)?Rule\s+/, ""),
      rest: m[2].trim(),
      md: line.replace(/^\s*[-*]\s+/, ""),
    });
  }
  return out;
}

/* ── the schedules' tables ─────────────────────────────────────────────── */

/** A markdown table, cells kept as written so the page can render them. */
export type Table = { head: string[]; rows: string[][] };

/** `| a | b |` → `["a", "b"]`. */
function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

const DIVIDER = /^\s*\|?[\s:|-]+\|[\s:|-]*$/;

/**
 * A section split around its table.
 *
 * The plan tables carry a row per day, and the schedules page marks the
 * reader's own day in one of them — so that table is rendered as a table and
 * not as markdown, and the prose on either side of it still goes through the
 * markdown renderer. A section with no table comes back as all `before`.
 */
export function splitTable(md: string): {
  before: string;
  table: Table | null;
  after: string;
} {
  const lines = md.split("\n");
  const start = lines.findIndex(
    (l, i) => l.trim().startsWith("|") && DIVIDER.test(lines[i + 1] ?? ""),
  );
  if (start === -1) return { before: md, table: null, after: "" };
  let end = start + 2;
  while (end < lines.length && lines[end].trim().startsWith("|")) end++;
  return {
    before: lines.slice(0, start).join("\n").trim(),
    table: {
      head: cells(lines[start]),
      rows: lines.slice(start + 2, end).map(cells),
    },
    after: lines.slice(end).join("\n").trim(),
  };
}

/** Just enough of a plan to recognise its heading: what it is called, and the
 * id an enrollment stores. `Plan` from `content/plans` satisfies it. */
export type PlanNaming = { id: string; name: string };

/**
 * Lower case, no leading article, one space between words, nothing trailing.
 *
 * The one place a heading and a plan name are made comparable, so "The 7-day
 * plan" over a table and "7-day plan" in the plan list are the same string by
 * the time they meet.
 */
function fold(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/^(?:the|a|an)\s+/, "")
    .replace(/\s+/g, " ")
    .replace(/[.:;,]+$/, "");
}

/**
 * The id of the plan a section heading names, or null for a section that is
 * not a plan at all.
 *
 * It used to be one regular expression with `7-day|14-day|1-month` written
 * into it, which is three English headings of one course hard-coded in the
 * renderer: rename a plan in the course file and its reader's plan would go
 * untagged on the schedules page, with nothing failing to say so.
 *
 * So the match comes off the course's own plans instead. A heading matches
 * when it folds to the plan's name or to its id, which is what makes "The
 * 7-day plan" find the plan called "7-day plan" without either string being
 * repeated here. A heading that matches nothing gets no tag, which is the
 * honest answer rather than a wrong one.
 */
export function planIdForHeading(
  text: string,
  plans: readonly PlanNaming[],
): string | null {
  const heading = fold(text);
  if (!heading) return null;
  for (const plan of plans) {
    if (heading === fold(plan.name) || heading === fold(plan.id)) return plan.id;
  }
  return null;
}

/* ── what each product opens on ────────────────────────────────────────── */

/**
 * A one-sheet band: `Conflicts of Interest · 12–18%`.
 *
 * The one-sheet's sections are its twelve subjects, written in exam weight
 * order with the weight on the heading. The page draws the heaviest one as a
 * rule, so the range has to come off the heading rather than be typed.
 */
export type SubjectBand = { name: string; low: number; high: number };

const BAND = /^(.*?)\s*·\s*(\d+)\s*[–-]\s*(\d+)\s*%$/;

/** The band a heading carries, or null for a heading with no weight on it. */
export function subjectBand(text: string): SubjectBand | null {
  const m = BAND.exec(text.trim());
  if (!m) return null;
  return { name: m[1].trim(), low: Number(m[2]), high: Number(m[3]) };
}

/**
 * The count the one-sheet's own lead claims: "the 28 rules that carry most of
 * the marks".
 *
 * Read rather than typed, because the number is the page's opening figure and
 * a rewrite that changes the sheet must change the figure with it. Null when
 * the sentence is not there, and the page then opens on its title alone
 * rather than on a number nobody wrote.
 */
export function leadRuleCount(lead: string): number | null {
  const m = /\bthe\s+(\d+)\s+rules\b/i.exec(lead);
  return m ? Number(m[1]) : null;
}

/**
 * How many rules the index actually indexes, counted off the parsed lines.
 *
 * The figure at the top of that page is this number, so it is counted and
 * never written down: a rule added to the file moves it without anyone
 * editing a component.
 */
export function ruleCount(doc: ProductDoc): number {
  return doc.sections.reduce((n, s) => n + ruleLines(s.md).length, 0);
}
