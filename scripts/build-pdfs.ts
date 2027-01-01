#!/usr/bin/env -S npx tsx --tsconfig scripts/pdf/tsconfig.pdf.json
/**
 * Rebuild the ten MPRE PDFs from courses/mpre/ sources.
 *
 * Run with `npm run build-pdfs` (which points tsx at scripts/pdf/tsconfig.pdf.json
 * so JSX in the reused site components compiles without every file needing
 * its own `import React`) plus:
 *   --only 01[,03]   build (or check) only the listed product numbers
 *   --out <dir>      write PDFs somewhere other than .build/pdfs
 *   --check          do not rebuild; compare the PDFs already in --out
 *                     against courses/mpre/files/ and print the report
 *   --cover A|B|C|D  which cover illustration to print (default B, the
 *                     keystone arch; see scripts/pdf/assets/cover-*.svg)
 *   --cover-preview  build nothing but product 01's cover page, once per
 *                     illustration, to .build/preview/cover-A.png ... -D.png
 *                     plus a 2x2 contact sheet at cover-all.png
 *
 * See courses/mpre/files/ for the ten shipped PDFs this reproduces.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, existsSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { Browser } from "@playwright/test";
import {
  COURSE_ROOT,
  REPO_ROOT,
  listChapterFiles,
  readShortChapterMd,
  readProductMd,
  findProductByPrefix,
  readFacts,
  readManifest,
  readChapterEndQuestions,
  readBankQuestions,
  readSimQuestions,
  readCards,
  type Card,
  listCardFiles,
  type TierFile,
} from "./pdf/data";
import { chapterHeadingText, parseChapter, renderChapterHtml } from "./pdf/chapter";
import { headingId, productMdToHtml, splitByH2 } from "./pdf/markdown-blocks";
import { renderQuestionHtml, renderAnswerHtml } from "./pdf/questions";
import { renderCardSide } from "./pdf/cards";
import { HEAD_FIRST, HEAD_NEXT, dealPages, deckRoom, measureCards, type DeckItem } from "./pdf/card-pages";
import { CONTENTS_ANCHOR, coverHtml, htmlDocument, pageBreak } from "./pdf/layout";
import { buildWithToc, tocIsShort, type TocSourceEntry } from "./pdf/toc";
import {
  launchBrowser,
  printPdf,
  printCoverPdf,
  joinCoverAndBody,
  checkContentsLinks,
  screenshotFirstPage,
  pdfPageCount,
  pdfFontNames,
  pdfPageTexts,
  PDFTOPPM,
  type HeaderFooter,
  type OutlineEntry,
} from "./pdf/printer";
import { COVER_KEYS, COVER_NAMES, DEFAULT_COVER, isCoverKey, type CoverKey } from "./pdf/brand";
import { chapterNo } from "../src/lib/content/questions";

type Facts = {
  products: { n: number; name: string; file: string; desc: string; rounds?: [string, string, number][] }[];
  /** The real MPRE's own numbers, which the practice papers are now built to
   * match: 60 questions, 120 minutes. */
  exam?: { questions: number; minutes: number };
};

const facts = readFacts() as unknown as Facts;
const manifest = readManifest() as { name: string; house: string; edition: string; subjects: { name: string; band: string; chapters: number[] }[] };
const COURSE = manifest.name;
const HOUSE = manifest.house;
const EDITION = manifest.edition;
/** The ten products in order, for the numbered list at the foot of every cover. */
const SET = facts.products.map((p) => ({ n: p.n, name: sentenceCase(p.name) }));

function factsFor(n: number) {
  const f = facts.products.find((p) => p.n === n);
  if (!f) throw new Error(`no FACTS.json entry for product ${n}`);
  return f;
}

/** The practice exam's own length: read off FACTS, never written down here. */
function examFacts(): { questions: number; minutes: number } {
  if (!facts.exam) throw new Error("no FACTS.json \"exam\" block");
  return facts.exam;
}

/**
 * Which illustration the covers print. Set once from --cover in main(), read
 * by every builder through cover() below, so a product does not have to
 * thread the flag down through its own arguments to reach its cover.
 */
let coverKey: CoverKey = DEFAULT_COVER;

function cover(n: number, key: CoverKey = coverKey) {
  const f = factsFor(n);
  return coverHtml({
    n,
    course: COURSE,
    product: sentenceCase(f.name),
    tally: coverTally(n),
    edition: EDITION,
    set: SET,
    cover: key,
  });
}

/**
 * The line under the course title on a cover: the product's name, then how
 * much is in it in two or three words. "Book \u00b7 24 chapters",
 * "Practice bank \u00b7 602 in 10 rounds".
 *
 * The counts come from the source files the build is about to print, not from
 * a sentence written by hand, so a cover cannot claim a number the pages
 * inside it do not add up to. FACTS.json supplies the one figure that is a
 * decision rather than a count -- how the practice bank is divided into
 * rounds -- and the rest is counted off disk. The five products that are one
 * short document have nothing worth counting; their covers print the name on
 * its own.
 */
function coverTally(n: number): string {
  switch (n) {
    case 1:
      return `${chapters.length} chapters`;
    case 2:
      return String(countQuestions(readChapterEndQuestions()));
    case 3: {
      const rounds = factsFor(3).rounds ?? [];
      const total = rounds.reduce((sum, [, , count]) => sum + count, 0);
      return `${total} in ${rounds.length} rounds`;
    }
    case 4: {
      const sims = readSimQuestions();
      const exams = new Set(sims.map((f) => f.file.split("-")[1])).size;
      return `${exams} \u00d7 ${countQuestions(sims) / exams}`;
    }
    case 5:
      return String(listCardFiles().reduce((sum, file) => sum + readCards(file).length, 0));
    default:
      return "";
  }
}

function countQuestions(files: TierFile[]): number {
  return files.reduce((sum, f) => sum + f.questions.length, 0);
}

/** "practice bank" -> "Practice bank". The product names are not titles. */
function sentenceCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** The running header: the house and the course, then this file's name. */
function hf(n: number): HeaderFooter {
  return { left: `${HOUSE} · ${COURSE}`, right: sentenceCase(factsFor(n).name) };
}

/** What the right of the header says inside one part of a file: "Book · Chapter 2 · ...". */
function headFor(n: number, part: string): string {
  return `${sentenceCase(factsFor(n).name)} · ${part}`;
}

/* ── shared chapter data ──────────────────────────────────────────────── */

const chapterFiles = listChapterFiles();
const chapters = chapterFiles.map(({ no, file }) => parseChapter(readShortChapterMd(file), no));

/**
 * A hard-coded count that never matches an empty or half-read set is worth
 * more than a graceful fallback: the chapter-end bug this task started from
 * (questions keyed on the wrong field, every chapter silently getting zero
 * questions) produced a PDF that built without error and only looked wrong
 * once someone opened it. `expectCount` throws instead, with the name of
 * what came up short, so a build that produces a half-empty product fails
 * the build rather than shipping it.
 */
function expectCount(what: string, actual: number, expected: number): void {
  if (actual !== expected) {
    throw new Error(`expected ${expected} ${what}, got ${actual}`);
  }
}

expectCount("chapters", chapters.length, 24);

/**
 * Print one product: the cover as its own clean page, the rest with the
 * running header and the page number, then the two joined into the file that
 * ships. See printCoverPdf in scripts/pdf/printer.ts for why the cover cannot
 * simply be the body document's first page.
 *
 * The one-page assertion is not decoration. If a cover ever grew onto a
 * second page, every page number the contents page prints would be one out,
 * silently, across the whole product; failing the build is the only way that
 * gets noticed.
 */
async function printWithCover(
  browser: Browser,
  opts: {
    coverDocHtml: string;
    bodyDocHtml: string;
    outPath: string;
    hf: HeaderFooter;
    tmpDir: string;
    tmpName: string;
    /**
     * From buildWithToc, for a product with a contents page: the body it
     * already printed (and checked), and the bookmarks. The finished file's
     * contents page is then checked once more, row by row, against where each
     * row's link lands (checkContentsLinks), and the build stops if any is
     * wrong.
     */
    bodyPdfPath?: string;
    outline?: OutlineEntry[];
  },
): Promise<string> {
  const coverPath = path.join(opts.tmpDir, `${opts.tmpName}.cover.pdf`);
  const bodyPath = opts.bodyPdfPath ?? path.join(opts.tmpDir, `${opts.tmpName}.body.pdf`);
  await printCoverPdf(browser, opts.coverDocHtml, coverPath);
  const coverPages = pdfPageCount(coverPath);
  if (coverPages !== 1) throw new Error(`cover for ${opts.tmpName} printed ${coverPages} pages, expected 1`);
  if (!opts.bodyPdfPath) await printPdf(browser, opts.bodyDocHtml, bodyPath, opts.hf);
  joinCoverAndBody(
    coverPath,
    bodyPath,
    opts.outPath,
    HOUSE,
    opts.outline ? { entries: opts.outline, contentsAnchor: CONTENTS_ANCHOR } : undefined,
  );
  if (opts.outline) {
    const rows = checkContentsLinks(opts.outPath, opts.outline.length - 1);
    console.log(`  contents check: ${rows} rows, every printed page number matches where its link lands`);
  }
  rmSync(coverPath, { force: true });
  rmSync(bodyPath, { force: true });
  return opts.outPath;
}

/* ═══════════════════════════ 01 · BOOK ═══════════════════════════════ */

async function build01(browser: Browser, outDir: string, tmpDir: string) {
  const n = 1;
  const frontMatterMd = readProductMd("01-front-matter.md");
  const frontMatterHtml = productMdToHtml(frontMatterMd, 2);

  const entries: TocSourceEntry[] = [];
  const chapterBodies: string[] = [];
  for (const ch of chapters) {
    entries.push({ label: chapterHeadingText(ch), indent: 0, headingText: chapterHeadingText(ch) });
    // The shipped TOC numbers each H2 group "N.k Title" even though the H2
    // itself just prints "Title" -- the number is a TOC-only convenience, so
    // it goes on the label but not on `headingText` (used to find the
    // heading's page, which has to match the body's actual heading text).
    ch.groups.forEach((group, i) => {
      entries.push({ label: `${ch.no}.${i + 1} ${group.title}`, indent: 1, headingText: group.title });
    });
    // Every chapter closes on a numbered "Night-before checklist" H2
    // (renderChapterHtml prints it as "N.k Night-before checklist") -- the
    // shipped TOC lists it exactly like any other H2 group, so this needs to
    // as well; it was missing from the very first version of this TOC.
    if (ch.screens.some((s) => s.kind === "checklist")) {
      entries.push({
        label: `${ch.no}.${ch.groups.length + 1} Night-before checklist`,
        indent: 1,
        headingText: `${ch.no}.${ch.groups.length + 1} Night-before checklist`,
      });
    }
    chapterBodies.push(pageBreak(renderChapterHtml(ch), headFor(n, chapterHeadingText(ch))));
  }

  const mnemonicMd = readProductMd("mnemonic-index.md");
  const aboutFile = findProductByPrefix("31");
  const aboutMd = aboutFile ? readProductMd(aboutFile) : "";
  // The logistics appendix rides in the book rather than as an eleventh
  // download: dates, fees and passing scores belong next to the text a
  // reader prints, and a new product would need its own site page.
  const logisticsMd = readProductMd("logistics.md");
  entries.push({ label: "Mnemonic Index", indent: 0, headingText: "Mnemonic Index" });
  entries.push({ label: "MPRE logistics", indent: 0, headingText: "MPRE logistics" });
  if (aboutMd) entries.push({ label: "About Open Bar Prep", indent: 0, headingText: "About Open Bar Prep" });

  const contentHtml =
    chapterBodies.join("\n") +
    pageBreak(productMdToHtml(mnemonicMd, 1), headFor(n, "Mnemonic Index")) +
    pageBreak(productMdToHtml(logisticsMd, 1), headFor(n, "MPRE logistics")) +
    (aboutMd ? pageBreak(productMdToHtml(aboutMd, 1)) : "");

  const toc = await buildWithToc(browser, {
    docTitle: `${COURSE} — book`,
    tocTitle: "Contents",
    coverFragment: cover(n),
    frontFragment: pageBreak(frontMatterHtml),
    entries,
    contentHtml,
    hf: hf(n),
    tmpDir,
    tmpName: "01",
  });
  return printWithCover(browser, {
    ...toc,
    outPath: path.join(outDir, "01-BOOK.pdf"),
    hf: hf(n),
    tmpDir,
    tmpName: "01",
  });
}

/* ═══════════════════ 02 · CHAPTER-END QUESTIONS ═══════════════════════ */

async function build02(browser: Browser, outDir: string, tmpDir: string) {
  const n = 2;
  const files = readChapterEndQuestions();
  // Group by the `chapter` field each question names ("03-ch01.md"), not by
  // the yaml file it was read from ("03-ch01.yaml") -- those are two
  // different strings that only look alike, and keying on the yaml filename
  // left every chapter's question list empty (a bug caught by --check
  // reporting 2% text match and a suspiciously short PDF).
  const byFile = new Map<string, TierFile["questions"]>();
  for (const q of files.flatMap((f) => f.questions)) {
    const list = byFile.get(q.chapter) ?? [];
    list.push(q);
    byFile.set(q.chapter, list);
  }
  expectCount(
    "chapter-end questions total",
    [...byFile.values()].reduce((sum, qs) => sum + qs.length, 0),
    240,
  );

  const entries: TocSourceEntry[] = [{ label: "Chapter-end questions", indent: 0, headingText: "Chapter-end questions" }];
  const part1: string[] = [];
  const part2Bodies: { no: number; title: string; qs: TierFile["questions"] }[] = [];

  for (const { no, file } of chapterFiles) {
    const ch = chapters.find((c) => c.no === no)!;
    const title = `Chapter ${no} · ${ch.title}`;
    const qs = byFile.get(file) ?? [];
    expectCount(`chapter-end questions for chapter ${no}`, qs.length, 10);
    entries.push({ label: title, indent: 1, headingText: title });
    part1.push(
      groupKicker(`Chapter ${no}`) +
        `<h2>${escape(title)}</h2>` +
        qs.map((q, i) => renderQuestionHtml(q, i + 1)).join("\n"),
    );
    part2Bodies.push({ no, title, qs });
  }

  entries.push({ label: "Part 2 — Answers and explanations", indent: 0, headingText: "Part 2 — Answers and explanations" });
  const answerSections: string[] = [];
  for (const { no, title, qs } of part2Bodies) {
    const label = `${title} — answers`;
    entries.push({ label, indent: 1, headingText: label });
    answerSections.push(
      groupKicker(`Chapter ${no} · answers`) +
        `<h3>${escape(label)}</h3>` +
        qs.map((q, i) => renderAnswerHtml(q, i + 1)).join("\n"),
    );
  }

  const contentHtml =
    withPartTitle(`<h1>Chapter-end questions</h1>`, part1, (i) => headFor(n, `Chapter ${part2Bodies[i].no}`)) +
    withPartTitle(`<h1>Part 2 — Answers and explanations</h1>`, answerSections, (i) =>
      headFor(n, `Chapter ${part2Bodies[i].no} · answers`),
    );

  const toc = await buildWithToc(browser, {
    docTitle: `${COURSE} — chapter-end questions`,
    tocTitle: "Contents",
    coverFragment: cover(n),
    entries,
    contentHtml,
    hf: hf(n),
    tmpDir,
    tmpName: "02",
  });
  return printWithCover(browser, {
    ...toc,
    outPath: path.join(outDir, "02-CHAPTER-QUESTIONS.pdf"),
    hf: hf(n),
    tmpDir,
    tmpName: "02",
  });
}

/**
 * A part title and its groups, each group on a new page. The first group
 * starts on the part title's own page (Stage 6, Part 2): the title used to
 * take a page to itself, a sheet with one line on it, in front of every part.
 */
function withPartTitle(titleHtml: string, groups: string[], head: (i: number) => string): string {
  return groups.map((g, i) => pageBreak((i === 0 ? titleHtml : "") + g, head(i))).join("\n");
}

function escape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * The small label above a group of questions: the first part of the group's
 * own name, printed on its own line before the heading that gives the name in
 * full ("Round 3" over "Round 3 · Conflicts II, roles, neutrals (49
 * questions)").
 *
 * It adds a short line of text to the page and nothing else. The heading
 * underneath keeps every word it had, on its own line, which is what the
 * contents page's page-number search matches against (see toc.ts), and the
 * label is far too short to count in the --check text comparison, which
 * ignores anything under 25 characters.
 */
function groupKicker(label: string): string {
  return `<p class="group-kicker">${escape(label)}</p>`;
}

/* ═══════════════════════ 03 · PRACTICE BANK ═══════════════════════════ */

async function build03(browser: Browser, outDir: string, tmpDir: string) {
  const n = 3;
  const files = readBankQuestions();
  const rounds = factsFor(3).rounds ?? [];

  function filesForRound(roundNo: string) {
    const pad = roundNo.padStart(2, "0");
    return files.filter((f) => f.file.startsWith(`round-${pad}`));
  }

  const entries: TocSourceEntry[] = [{ label: "Practice bank", indent: 0, headingText: "Practice bank" }];
  const part1: string[] = [];
  const roundMeta: { roundNo: string; title: string; questions: TierFile["questions"] }[] = [];

  for (const [roundNo, title, count] of rounds) {
    // File order, on purpose, and NOT sorted by id. The ids on disk are out
    // of sequence (round 1 runs 0006, 0008, 0009, then 0007), but file order
    // is the order the website serves a round in, and a reader who has the
    // PDF open beside the site must find question 9 in the same place in
    // both. The shipped PDF's own numbering predates the reorder and cannot
    // be recovered; matching the site is the order that matters now.
    const qs = filesForRound(roundNo).flatMap((f) => f.questions);
    expectCount(`bank round ${roundNo} questions (per FACTS.json)`, qs.length, count);
    const label = `Round ${roundNo} · ${title} (${count} questions)`;
    entries.push({ label, indent: 1, headingText: label });
    roundMeta.push({ roundNo, title, questions: qs });
    part1.push(
      groupKicker(`Round ${roundNo}`) +
        `<h2>${escape(label)}</h2>` +
        qs.map((q, i) => renderQuestionHtml(q, i + 1)).join("\n"),
    );
  }

  entries.push({ label: "Part 2 — Answers and explanations", indent: 0, headingText: "Part 2 — Answers and explanations" });
  const answerSections: string[] = [];
  for (const { roundNo, title, questions } of roundMeta) {
    const label = `Round ${roundNo} · ${title} — answers`;
    entries.push({ label, indent: 1, headingText: label });
    answerSections.push(
      groupKicker(`Round ${roundNo} · answers`) +
        `<h3>${escape(label)}</h3>` +
        questions.map((q, i) => renderAnswerHtml(q, i + 1)).join("\n"),
    );
  }

  const contentHtml =
    withPartTitle(`<h1>Practice bank</h1>`, part1, (i) => headFor(n, `Round ${roundMeta[i].roundNo}`)) +
    withPartTitle(`<h1>Part 2 — Answers and explanations</h1>`, answerSections, (i) =>
      headFor(n, `Round ${roundMeta[i].roundNo} · answers`),
    );

  const toc = await buildWithToc(browser, {
    docTitle: `${COURSE} — practice bank`,
    tocTitle: "Contents",
    coverFragment: cover(n),
    entries,
    contentHtml,
    hf: hf(n),
    tmpDir,
    tmpName: "03",
  });
  return printWithCover(browser, {
    ...toc,
    outPath: path.join(outDir, "03-PRACTICE-BANK.pdf"),
    hf: hf(n),
    tmpDir,
    tmpName: "03",
  });
}

/* ═══════════════════════ 04 · PRACTICE EXAMS ═══════════════════════════ */

async function build04(browser: Browser, outDir: string, tmpDir: string) {
  const n = 4;
  const files = readSimQuestions();
  const subjects = manifest.subjects;
  const exam = examFacts();

  const entries: TocSourceEntry[] = [];
  const bodies: string[] = [];

  for (let examNo = 1; examNo <= 4; examNo++) {
    const parts = files.filter((f) => f.file.startsWith(`sim-${examNo}-`));
    const qs = parts.flatMap((f) => f.questions);
    expectCount(`practice exam ${examNo} questions`, qs.length, exam.questions);
    const examLabel = `Practice exam ${examNo}`;
    const answerLabel = `Practice exam ${examNo} — answers and explanations`;
    entries.push({ label: examLabel, indent: 0, headingText: examLabel });
    entries.push({ label: "Answer sheet", indent: 1, headingText: `${examLabel} answer sheet` });
    entries.push({ label: answerLabel, indent: 0, headingText: answerLabel });
    entries.push({ label: "Answer key", indent: 1, headingText: `${answerLabel} — Answer key` });
    entries.push({ label: "Score by subject", indent: 1, headingText: `${answerLabel} — Score by subject` });
    entries.push({ label: "Explanations", indent: 1, headingText: `${answerLabel} — Explanations` });

    const questionsHtml = qs.map((q, i) => renderQuestionHtml(q, i + 1)).join("\n");
    const answerSheet = qs.map((_q, i) => `<span style="display:inline-block;width:19%;">${i + 1}. ____</span>`).join("");

    const answerKey = qs.map((q, i) => `<div>${i + 1}. ${q.answer}</div>`).join("");

    const bySubject = subjects
      .map((s) => {
        const count = qs.filter((q) => s.chapters.includes(chapterNo(q.chapter))).length;
        return `<tr><td>${escape(s.name)}</td><td>${count}</td><td>____</td></tr>`;
      })
      .join("");

    const explanations = qs.map((q, i) => renderAnswerHtml(q, i + 1)).join("\n");

    bodies.push(
      pageBreak(
        `<h1>${escape(examLabel)}</h1>` +
          `<p>${exam.questions} questions, ${exam.minutes} minutes. Work straight through without the book; the real exam allows two minutes a question.</p>` +
          questionsHtml,
        examLabel,
      ),
    );
    bodies.push(
      pageBreak(
        `<h2>${escape(`${examLabel} answer sheet`)}</h2><p>Answer sheet</p><div>${answerSheet}</div>`,
        `${examLabel} · answer sheet`,
      ),
    );
    bodies.push(
      pageBreak(
        `<h1>${escape(answerLabel)}</h1>` +
          `<h2>${escape(`${answerLabel} — Answer key`)}</h2><div class="answer-key">${answerKey}</div>` +
          `<h2>${escape(`${answerLabel} — Score by subject`)}</h2><table class="score-table"><thead><tr><th>Subject</th><th>Questions</th><th>Correct</th></tr></thead><tbody>${bySubject}</tbody></table>` +
          `<h2>${escape(`${answerLabel} — Explanations`)}</h2>` +
          explanations,
        `${examLabel} · answers and explanations`,
      ),
    );
  }

  const toc = await buildWithToc(browser, {
    docTitle: `${COURSE} — practice exams`,
    tocTitle: "Contents",
    coverFragment: cover(n),
    entries,
    contentHtml: bodies.join("\n"),
    hf: hf(n),
    tmpDir,
    tmpName: "04",
  });
  return printWithCover(browser, {
    ...toc,
    outPath: path.join(outDir, "04-PRACTICE-EXAMS.pdf"),
    hf: hf(n),
    tmpDir,
    tmpName: "04",
  });
}

/* ═══════════════════════════ 05 · FLASHCARDS ═══════════════════════════ */

async function build05(browser: Browser, outDir: string, tmpDir: string) {
  const n = 5;
  const entries: TocSourceEntry[] = [{ label: "Flashcards", indent: 0, headingText: "Flashcards" }];

  // The deck in order: a chapter's heading, then its cards.
  type Item = { no: number; label: string; card?: { card: Card; displayNo: number } };
  const deck: Item[] = [];
  for (const file of listCardFiles()) {
    const cards = readCards(file);
    const no = chapterNo(file);
    const ch = chapters.find((c) => c.no === no);
    if (!ch || !cards.length) continue;
    const label = `Chapter ${no} · ${ch.title} (${cards.length} cards)`;
    entries.push({ label, indent: 1, headingText: label });
    deck.push({ no, label });
    cards.forEach((card, i) => deck.push({ no, label, card: { card, displayNo: i + 1 } }));
  }
  const cardItems = deck.flatMap((d) => (d.card ? [d.card] : []));
  expectCount("flashcards total", cardItems.length, 342);

  // Every page of prompts is followed by the page of their answers, row for
  // row at the same height (card-pages.ts).
  const sides = cardItems.map(({ card, displayNo }) => ({
    prompt: renderCardSide(card, displayNo, "prompt"),
    answer: renderCardSide(card, displayNo, "answer"),
  }));
  const heights = await measureCards(browser, sides);
  let at = 0;
  const sideOf = new Map<Item, { prompt: string; answer: string; height: number }>();
  for (const d of deck) if (d.card) sideOf.set(d, { ...sides[at], height: heights[at++] });
  const items: DeckItem[] = deck.map((d, i) =>
    d.card ? { kind: "card", height: sideOf.get(d)!.height } : { kind: "head", height: i === 0 ? HEAD_FIRST : HEAD_NEXT },
  );
  const pairs = dealPages(items, deckRoom());

  const pairPage = (pair: number[], side: "prompt" | "answer"): string => {
    const rows = pair.map((i, k) => {
      const d = deck[i];
      const style = `style="height: ${items[i].height}pt"`;
      if (!d.card)
        return side === "prompt"
          ? `<div class="card-head" ${style}><h2>${escape(d.label)}</h2></div>`
          : `<div class="card-head" ${style}><h3>Chapter ${d.no} · answers</h3></div>`;
      const first = k === 0 || !deck[pair[k - 1]].card;
      return `<div class="card-row ${side}${first ? " first" : ""}" ${style}>${sideOf.get(d)![side]}</div>`;
    });
    const nos = [...new Set(pair.map((i) => deck[i].no))];
    const range = nos.length === 1 ? `Chapter ${nos[0]}` : `Chapters ${nos[0]} to ${nos[nos.length - 1]}`;
    return pageBreak(rows.join("\n"), headFor(n, `${range} · ${side}s`));
  };
  const contentHtml = pairs.map((pair) => pairPage(pair, "prompt") + pairPage(pair, "answer")).join("\n");

  const toc = await buildWithToc(browser, {
    docTitle: `${COURSE} — flashcards`,
    tocTitle: "Contents",
    coverFragment: cover(n),
    frontFragment: pageBreak(
      `<h1>Flashcards</h1>` +
        `<p>One fact a card. Read the prompt, say or write the answer, then check it on the page that follows: every page of prompts has its answers on the next page, in the same order and in the same places. Mark the cards you miss and run those again the next day.</p>` +
        `<p><strong>To print them as cards:</strong> print this file on both sides of the paper, flipped on the long edge. Each answer then lands behind its own prompt, and you can cut along the lines. To print only a few pages, start from a page of prompts.</p>`,
    ),
    // The title and its lines are not a page on their own: the contents
    // follows them on the same sheet.
    tocBreak: false,
    entries,
    contentHtml,
    hf: hf(n),
    tmpDir,
    tmpName: "05",
  });
  // The cover, one page of title and contents, then the pairs. Any other
  // count means a page ran over, and from there on every answer would print
  // behind the wrong prompt.
  expectCount("body pages in the flashcards", pdfPageCount(toc.bodyPdfPath), 1 + 2 * pairs.length);
  return printWithCover(browser, {
    ...toc,
    outPath: path.join(outDir, "05-FLASHCARDS.pdf"),
    hf: hf(n),
    tmpDir,
    tmpName: "05",
  });
}

/* ═══════════════════════════ 06 · ONE-SHEET ═══════════════════════════ */

async function build06(browser: Browser, outDir: string, tmpDir: string) {
  const n = 6;
  const md = readProductMd("one-sheet.md");
  const { intro, sections } = splitByH2(md);
  const h1 = /^#\s+(.*)$/m.exec(md)?.[1]?.trim() ?? "The one-sheet";

  // A real two-cell table, not a CSS `columns` flow: Chromium's multi-column
  // fragmentation reorders text in the PDF content stream in a way pdftotext
  // cannot read back in visual order (confirmed by hand -- a `columns: 2`
  // version of this page came back from pdftotext with the right column's
  // text spliced into the middle of the left column's sentences). A table
  // row's two cells stay two clean, non-overlapping regions for their whole
  // height, which both extracts correctly AND is what the shipped one-sheet
  // itself did (its own pdftotext dump reads column-by-column, not
  // interleaved). One long row, split left/right in reading order; the
  // browser fragments the row across the two printed pages on its own.
  const left = sections.filter((_s, i) => i % 2 === 0);
  const right = sections.filter((_s, i) => i % 2 === 1);
  const cellHtml = (list: typeof sections) =>
    list.map((s) => productMdToHtml(`## ${s.heading}\n${s.body}`, 2)).join("\n");

  // Title and both intro lines go inside one band div, which print.css fills
  // with black and reverses the type out of. They stay in the same
  // order and the same words, so pdftotext reads the page back unchanged.
  const bodyHtml =
    `<div class="sheet-band"><h1>${escape(h1)}</h1>` +
    productMdToHtml(intro, 2) +
    `</div>` +
    `<table class="sheet-cols"><tbody><tr>` +
    `<td>${cellHtml(left)}</td>` +
    `<td>${cellHtml(right)}</td>` +
    `</tr></tbody></table>`;

  // No cover page: the shipped one-sheet is two sides and spends none of them
  // on a title splash -- the running header (still printed) carries that.
  const html = htmlDocument(
    `${COURSE} — one-sheet`,
    bodyHtml,
    "@page { margin: 0.4in 0.5in 0.45in 0.5in; }",
    "doc compact-sheet",
  );
  const outPath = path.join(outDir, "06-ONE-SHEET.pdf");
  const printedPath = path.join(tmpDir, "06.body.pdf");
  await printPdf(browser, html, printedPath, { ...hf(n), gap: 6 });
  // No cover to join, but the same last step: the author into the file.
  joinCoverAndBody(null, printedPath, outPath, HOUSE);
  rmSync(printedPath, { force: true });
  return { outPath, html };
}

/* ═══════════════════════════ 07 · EXAM STRATEGY ═══════════════════════ */

async function build07(browser: Browser, outDir: string, tmpDir: string) {
  const n = 7;
  const md = readProductMd("strategy.md");
  return buildSimpleTocProduct(browser, outDir, tmpDir, {
    n,
    slug: "07-EXAM-STRATEGY",
    docTitle: `${COURSE} — exam strategy`,
    md,
  });
}

/* ═══════════════════════════ 08 · STUDY SCHEDULES ══════════════════════ */

async function build08(browser: Browser, outDir: string, tmpDir: string) {
  const n = 8;
  const md = readProductMd("schedules.md");
  return buildSimpleTocProduct(browser, outDir, tmpDir, {
    n,
    slug: "08-STUDY-SCHEDULES",
    docTitle: `${COURSE} — study schedules`,
    md,
    // Mostly day-by-day tables that a reader opens every day and ticks off,
    // so they are set larger, with more room in a row, than the shared table
    // CSS, which is sized for the occasional table in a mostly-prose product.
    //
    // Fix 4 (pre-beta audit): the plan tables' Read and Time columns were
    // wrapping their own numbers onto a second line ("172" then "min"),
    // which is the table a reader opens every day. `:has(th:nth-child(5))`
    // reaches only the five-column plan tables (Day, Read, Questions,
    // Recall, Time) and leaves the four-column rounds table alone -- it has
    // no fifth column to match. `nowrap` is the actual fix; the widths are
    // what the review asked for and read as the reason the cell has room.
    extraCss:
      ".doc table { font-size: 11pt; } .doc td, .doc th { padding-top: 7pt !important; padding-bottom: 7pt !important; }" +
      " .doc table:has(th:nth-child(5)) :is(td, th):nth-child(2) { min-width: 90pt; white-space: nowrap; }" +
      " .doc table:has(th:nth-child(5)) :is(td, th):nth-child(5) { min-width: 60pt; white-space: nowrap; }",
  });
}

/* ═══════════════════════════ 09 · REVIEW SHEET ══════════════════════════ */

async function build09(browser: Browser, outDir: string, tmpDir: string) {
  const n = 9;
  const file = findProductByPrefix("27");
  const md = readProductMd(file);
  const bodyHtml = productMdToHtml(md, 1);
  const coverDocHtml = htmlDocument(`${COURSE} — review sheet`, cover(n), "", "doc checklist-body");
  const bodyDocHtml = htmlDocument(`${COURSE} — review sheet`, bodyHtml, "", "doc checklist-body");
  const outPath = await printWithCover(browser, {
    coverDocHtml,
    bodyDocHtml,
    outPath: path.join(outDir, "09-REVIEW-SHEET.pdf"),
    hf: hf(n),
    tmpDir,
    tmpName: "09",
  });
  return { outPath, html: bodyDocHtml };
}

/* ═══════════════════════════ 10 · RULE INDEX ═══════════════════════════ */

async function build10(browser: Browser, outDir: string, tmpDir: string) {
  const n = 10;
  const md = readProductMd("29-rule-index.md");
  return buildSimpleTocProduct(browser, outDir, tmpDir, {
    n,
    slug: "10-RULE-INDEX",
    docTitle: `${COURSE} — rule index`,
    md,
  });
}

/** Shared shape for 07/08/10: a single markdown file, H1 title, H2 sections in the TOC. */
async function buildSimpleTocProduct(
  browser: Browser,
  outDir: string,
  tmpDir: string,
  opts: { n: number; slug: string; docTitle: string; md: string; extraCss?: string },
) {
  const h1 = /^#\s+(.*)$/m.exec(opts.md)?.[1]?.trim() ?? opts.slug;
  const h2s = [...opts.md.matchAll(/^##\s+(.*)$/gm)].map((m) => m[1].trim());
  const entries: TocSourceEntry[] = [{ label: h1, indent: 0, headingText: h1, anchor: headingId(h1) }];
  for (const h of h2s) entries.push({ label: h, indent: 1, headingText: h, anchor: headingId(h) });

  // Fix 6 (pre-beta audit): 07, 08 and 10 all carry short contents -- seven,
  // two and three rows -- and each one used to buy its own near-empty sheet.
  // A short one folds onto the first content page instead.
  const body = productMdToHtml(opts.md, 1);
  const contentHtml = tocIsShort(entries) ? body : pageBreak(body);

  const toc = await buildWithToc(browser, {
    docTitle: opts.docTitle,
    tocTitle: "Contents",
    coverFragment: cover(opts.n),
    entries,
    contentHtml,
    hf: hf(opts.n),
    tmpDir,
    tmpName: opts.slug,
    extraCss: opts.extraCss,
  });
  const outPath = await printWithCover(browser, {
    ...toc,
    outPath: path.join(outDir, `${opts.slug}.pdf`),
    hf: hf(opts.n),
    tmpDir,
    tmpName: opts.slug,
  });
  return { outPath, html: toc.bodyDocHtml };
}

/* ═══════════════════════════════ CLI ═══════════════════════════════════ */

const BUILDERS: Record<string, (browser: Browser, outDir: string, tmpDir: string) => Promise<unknown>> = {
  "01": build01,
  "02": build02,
  "03": build03,
  "04": build04,
  "05": build05,
  "06": build06,
  "07": build07,
  "08": build08,
  "09": build09,
  "10": build10,
};

const SHIPPED_FILES: Record<string, string> = {
  "01": "01-BOOK.pdf",
  "02": "02-CHAPTER-QUESTIONS.pdf",
  "03": "03-PRACTICE-BANK.pdf",
  "04": "04-PRACTICE-EXAMS.pdf",
  "05": "05-FLASHCARDS.pdf",
  "06": "06-ONE-SHEET.pdf",
  "07": "07-EXAM-STRATEGY.pdf",
  "08": "08-STUDY-SCHEDULES.pdf",
  "09": "09-REVIEW-SHEET.pdf",
  "10": "10-RULE-INDEX.pdf",
};

function parseArgs(argv: string[]) {
  const args = {
    only: null as string[] | null,
    out: path.join(REPO_ROOT, ".build", "pdfs"),
    check: false,
    cover: DEFAULT_COVER,
    coverPreview: false,
  };
  const need = (flag: string, i: number): string => {
    const v = argv[i];
    if (v === undefined) throw new Error(`${flag} needs a value (got nothing after it)`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--only") args.only = need("--only", ++i).split(",").map((s) => s.trim().padStart(2, "0"));
    else if (argv[i] === "--out") args.out = path.resolve(need("--out", ++i));
    else if (argv[i] === "--check") args.check = true;
    else if (argv[i] === "--cover") {
      const v = need("--cover", ++i).trim().toUpperCase();
      // A typo here would otherwise print a whole 300 page book with the
      // wrong cover, or crash deep inside coverArtSvg on a missing file.
      if (!isCoverKey(v)) throw new Error(`--cover must be one of ${COVER_KEYS.join(", ")} (got "${v}")`);
      args.cover = v;
    } else if (argv[i] === "--cover-preview") args.coverPreview = true;
    else throw new Error(`unrecognised argument: ${argv[i]}`);
  }
  return args;
}

/** One page's PNG, straight out of the printed PDF rather than the browser. */
function pdfPageToPng(pdfPath: string, pngPathNoExt: string, dpi = 100): string {
  // -singlefile makes pdftoppm write exactly <pngPathNoExt>.png; without it
  // the name carries a page-number suffix whose width depends on how many
  // pages the document has, which is not something a caller can predict.
  execFileSync(PDFTOPPM, ["-png", "-r", String(dpi), "-f", "1", "-l", "1", "-singlefile", pdfPath, pngPathNoExt]);
  return `${pngPathNoExt}.png`;
}

/**
 * The four cover PNGs laid out 2x2 on one sheet, so the owner can choose
 * from a single image. Pillow only; no new npm package, and nothing here
 * depends on the contact sheet existing (a machine without PIL still gets
 * its four separate PNGs, and a warning).
 */
function contactSheet(pngs: string[], outPath: string): boolean {
  const script = [
    "import sys",
    "from PIL import Image",
    "paths, out = sys.argv[1:-1], sys.argv[-1]",
    'ims = [Image.open(p).convert("RGB") for p in paths]',
    "w = max(i.width for i in ims)",
    "h = max(i.height for i in ims)",
    "gap = 20",
    'sheet = Image.new("RGB", (w * 2 + gap * 3, h * 2 + gap * 3), "#c8ccd2")',
    "for n, im in enumerate(ims):",
    "    sheet.paste(im, (gap + (n % 2) * (w + gap), gap + (n // 2) * (h + gap)))",
    "sheet.save(out)",
  ].join("\n");
  try {
    execFileSync("python3", ["-c", script, ...pngs, outPath]);
    return true;
  } catch (err) {
    console.warn(`  (no contact sheet: ${(err as Error).message.split("\n")[0]})`);
    return false;
  }
}

/** --cover-preview: product 01's cover page alone, once per illustration. */
async function runCoverPreview(browser: Browser) {
  const previewDir = path.join(REPO_ROOT, ".build", "preview");
  const tmpDir = path.join(REPO_ROOT, ".build", "tmp");
  mkdirSync(previewDir, { recursive: true });
  mkdirSync(tmpDir, { recursive: true });

  const pngs: string[] = [];
  for (const key of COVER_KEYS) {
    // printCoverPdf, the same call the real build makes: a cover prints at
    // the body's page box but with no running header and no page number, and
    // a preview taken any other way would not be the page the book carries.
    const html = htmlDocument(`${COURSE} — cover ${key}`, cover(1, key));
    const pdfPath = path.join(tmpDir, `cover-${key}.pdf`);
    await printCoverPdf(browser, html, pdfPath);
    const png = pdfPageToPng(pdfPath, path.join(previewDir, `cover-${key}`));
    rmSync(pdfPath, { force: true });
    pngs.push(png);
    console.log(`  -> ${png}  (${key}: ${COVER_NAMES[key]})`);
  }
  const sheet = path.join(previewDir, "cover-all.png");
  if (contactSheet(pngs, sheet)) console.log(`  -> ${sheet}`);
}

const norm = (l: string) => l.replace(/\s+/g, " ").trim();

/** The most frequent value in a non-empty array (ties keep the first one seen). */
function mode(values: number[]): number {
  const counts = new Map<number, number>();
  let best = values[0];
  let bestCount = 0;
  for (const v of values) {
    const c = (counts.get(v) ?? 0) + 1;
    counts.set(v, c);
    if (c > bestCount) {
      bestCount = c;
      best = v;
    }
  }
  return best;
}

/** One page's pdftotext lines, normalised, deduplicated, short ones dropped. */
function longLinesOfPage(pageText: string): string[] {
  // A short line -- a page number, a bare "TRAP.", a lone bullet glyph --
  // matches almost anything by accident and tells you nothing about whether
  // the actual prose survived; 25 characters is short enough to keep real
  // sentence fragments and long enough to drop that noise.
  return [...new Set(pageText.split("\n").map(norm).filter((l) => l.length >= 25))];
}

/**
 * Two percentages:
 *
 * - `forwardPct`: what share of the shipped PDF's own long lines (>=25
 *   chars, deduplicated per page) show up anywhere in the new PDF, checked
 *   PAGE by page with a forward-only cursor over the new PDF's pages -- a
 *   shipped page's lines are searched only from the new page the cursor
 *   already reached onward, and the cursor then advances to whichever new
 *   page most of that shipped page's own lines matched (a plurality vote,
 *   not the furthest one any single line reached). A first version of
 *   this check ran the same idea at the LINE level (one shared cursor over
 *   the whole flattened document), and a single sentence that legitimately
 *   repeats -- a stem's own facts quoted again in its explanation, which
 *   this content does constantly -- was enough to drag the cursor to the
 *   far side of a 300-page PDF and fail almost everything after it. A page
 *   is dozens of lines, so one repeated sentence can no longer decide where
 *   the cursor lands; the page it belongs with, by a show of hands from all
 *   its own lines, does.
 * - `reversePct`: what share of the NEW PDF's own long lines do NOT appear
 *   anywhere in the shipped PDF (no ordering -- just presence) -- content
 *   this build invented, duplicated, or ran two questions together, which a
 *   forward-only check on the shipped side alone would never catch.
 */
function textMatch(
  shippedPath: string,
  newPath: string,
): { forwardPct: number; reversePct: number; shippedLines: number; newLines: number } {
  const shippedPagesRaw = pdfPageTexts(shippedPath);
  const newPagesRaw = pdfPageTexts(newPath);
  // One flattened (newline-free) string per new page, for the substring
  // search below; kept separate from `newPagesRaw`, which still has its own
  // line breaks and is what `longLinesOfPage` needs to find individual lines.
  const newPagesFlat = newPagesRaw.map(norm);

  let cursor = 0;
  let totalLines = 0;
  let hitLines = 0;
  for (const rawPage of shippedPagesRaw) {
    const matchedPages: number[] = [];
    for (const line of longLinesOfPage(rawPage)) {
      totalLines++;
      for (let j = cursor; j < newPagesFlat.length; j++) {
        if (newPagesFlat[j].includes(line)) {
          hitLines++;
          matchedPages.push(j);
          break;
        }
      }
    }
    // The cursor moves to the page most of this shipped page's OWN lines
    // agreed on, not the furthest one any single line happened to match.
    // A shipped page is dozens of lines, nearly all of which belong
    // together on one new page; the odd one that also matches far ahead is
    // usually the same sentence quoted again in an explanation many pages
    // later (this content does that constantly -- a stem's facts restated
    // in its own "why right"), and letting that one outlier drag the
    // cursor forward broke almost every match after it, on both this
    // product and the practice bank, before this used a plurality instead
    // of a maximum.
    if (matchedPages.length) cursor = mode(matchedPages);
  }
  const forwardPct = totalLines ? Math.round((hitLines / totalLines) * 1000) / 10 : 100;

  const newLines = [...new Set(newPagesRaw.flatMap(longLinesOfPage))];
  const shippedBlob = norm(shippedPagesRaw.join("\n"));
  const extra = newLines.filter((l) => !shippedBlob.includes(l)).length;
  const reversePct = newLines.length ? Math.round((extra / newLines.length) * 1000) / 10 : 0;

  return { forwardPct, reversePct, shippedLines: totalLines, newLines: newLines.length };
}

async function runCheck(keys: string[], outDir: string) {
  const rows: string[] = [];
  rows.push(
    [
      "#",
      "product",
      "shipped pp",
      "new pp",
      "within 15%",
      "CharisSIL",
      "InstrumentSans",
      "Bricolage",
      "other fonts",
      "fwd match % (ordered, >=25 chars)",
      "new-not-in-shipped %",
    ].join(" | "),
  );
  for (const k of keys) {
    const shippedPath = path.join(COURSE_ROOT, "files", SHIPPED_FILES[k]);
    const newPath = path.join(outDir, SHIPPED_FILES[k]);
    if (!existsSync(newPath)) {
      rows.push(`${k} | ${SHIPPED_FILES[k]} | -- | MISSING | -- | -- | -- | -- | -- | -- | --`);
      continue;
    }
    const shippedPages = pdfPageCount(shippedPath);
    const newPages = pdfPageCount(newPath);
    const within = Math.abs(newPages - shippedPages) / shippedPages <= 0.15;
    const fonts = pdfFontNames(newPath);
    // The three faces the set is printed in (scripts/pdf/fonts.ts), and any
    // other font Chromium had to reach for: a machine font standing in for a
    // glyph the three files lack (DejaVu, Liberation, Helvetica, ...), which
    // would make the PDF differ from one machine to the next.
    const ours = [/charissil/i, /instrumentsans/i, /bricolagegrotesque/i];
    const has = ours.map((re) => (fonts.some((f) => re.test(f)) ? "yes" : "NO"));
    const others = [
      ...new Set(fonts.filter((f) => !ours.some((re) => re.test(f))).map((f) => f.replace(/^[A-Z]{6}\+/, ""))),
    ];
    const { forwardPct, reversePct } = textMatch(shippedPath, newPath);
    rows.push(
      `${k} | ${SHIPPED_FILES[k]} | ${shippedPages} | ${newPages} | ${within ? "yes" : "NO"} | ${has.join(" | ")} | ${others.length ? others.join(", ") : "none"} | ${forwardPct}% | ${reversePct}%`,
    );
  }
  console.log(rows.join("\n"));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  mkdirSync(args.out, { recursive: true });
  const keys = args.only ?? Object.keys(BUILDERS);
  coverKey = args.cover;

  if (args.check) {
    await runCheck(keys, args.out);
    return;
  }

  if (args.coverPreview) {
    const browser = await launchBrowser();
    try {
      await runCoverPreview(browser);
    } finally {
      await browser.close();
    }
    return;
  }

  const tmpDir = path.join(REPO_ROOT, ".build", "tmp");
  mkdirSync(tmpDir, { recursive: true });
  const browser = await launchBrowser();
  try {
    for (const [i, k] of keys.entries()) {
      const started = Date.now();
      const builder = BUILDERS[k];
      if (!builder) {
        console.error(`unknown product number: ${k}`);
        continue;
      }
      console.log(`[${i + 1} of ${keys.length}] building ${SHIPPED_FILES[k]} ...`);
      const result = await builder(browser, args.out, tmpDir);
      const built = path.join(args.out, SHIPPED_FILES[k]);
      console.log(
        `  -> ${built}: ${pdfPageCount(built)} pages, ${(statSync(built).size / 1e6).toFixed(2)} MB, ` +
          `${Math.round((Date.now() - started) / 1000)} seconds`,
      );
      // Work order step 2: a page-1 PNG of the smallest product (one-sheet),
      // for the owner to eyeball fonts/header/footer without opening a PDF.
      if (k === "06" && result && typeof result === "object" && "html" in result) {
        const previewDir = path.join(REPO_ROOT, ".build", "preview");
        mkdirSync(previewDir, { recursive: true });
        await screenshotFirstPage(browser, (result as { html: string }).html, path.join(previewDir, "06-ONE-SHEET.page1.png"));
        console.log(`  -> ${path.join(previewDir, "06-ONE-SHEET.page1.png")}`);
        // And the same page as the PDF actually prints it -- the screenshot
        // above is the browser's own idea of a Letter page, which is close
        // but does not carry the printed margins or the running header.
        const styled = pdfPageToPng(
          (result as unknown as { outPath: string }).outPath,
          path.join(previewDir, "06-ONE-SHEET-styled"),
        );
        console.log(`  -> ${styled}`);
      }
    }
  } finally {
    await browser.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
