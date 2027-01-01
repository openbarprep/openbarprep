#!/usr/bin/env -S npx tsx
/**
 * Rebuilds courses/mpre/products/29-rule-index.md at chapter-AND-section
 * granularity ("8.1" = chapter 8, section 1), instead of the old
 * chapter-only granularity ("Chapter 8").
 *
 * Run with `npm run make-rule-index` (plain tsx, no special tsconfig needed).
 *
 * Source of truth: the 24 chapter files under courses/mpre/chapters/, read
 * through the same section-numbering code the site itself uses
 * (src/lib/content/sections.ts -- chapterToScreens), so a rule's section id
 * here ("8.1", "8.1.2") is exactly the id the site would use for that screen.
 *
 * The scan itself -- what counts as a mention, what counts as "taught in
 * full", how a bare "Rule N.M" is attributed to the Model Rules or the Code
 * of Judicial Conduct -- lives in src/lib/content/rule-index.ts, with its
 * reasons. Since Stage 7 part 1 the section screens use that same module to
 * link every rule mention to the bold section this file points at, so this
 * script is the file-reading and report-printing half and nothing more.
 */

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { listChapterFiles, readChapterMd, COURSE_ROOT } from "./pdf/data";
import { chapterToScreens, type Chapter } from "../src/lib/content/sections";
import { buildRuleIndex, parseRuleIndex, renderRuleIndex } from "../src/lib/content/rule-index";

const OLD_FILE = "29-rule-index.md";
const OUT_PATH = path.join(COURSE_ROOT, "products", OLD_FILE);

/* ── 1. Read the old file: canonical rule list + the exact intro copy ───── */

// Plain read, deliberately NOT the smartQuotes-applying readProductMd -- the
// intro line is reused verbatim, straight apostrophes and all, so the file
// doesn't pick up an unrelated punctuation change alongside the real edit.
const oldMd = readFileSync(OUT_PATH, "utf8");
if (!oldMd) throw new Error(`could not read ${OLD_FILE} to seed the canonical rule list`);
const parsed = parseRuleIndex(oldMd);
for (const line of parsed.unparsed) console.warn(`  [old-file parse] unparsed bullet: ${line}`);
const canonicalRules = parsed.rules;
const mrpcCount = canonicalRules.filter((r) => r.system === "MRPC").length;
const cjcCount = canonicalRules.length - mrpcCount;

/* ── 2. Walk every chapter, screen, and block; render. ──────────────────── */

const chapterFiles = listChapterFiles();
if (chapterFiles.length !== 24) {
  console.warn(`  [warn] expected 24 chapter files, found ${chapterFiles.length}`);
}

const chapters: Chapter[] = chapterFiles.map(({ no, file }) => chapterToScreens(readChapterMd(file), no));

const build = buildRuleIndex(chapters, canonicalRules);
const { md: out, misses, noFullTeaching } = renderRuleIndex(parsed, build);

writeFileSync(OUT_PATH, out);

/* ── 3. Report. ───────────────────────────────────────────────────────── */

const { logs, taughtInNotes } = build.scanner;

console.log(`\nWrote ${OUT_PATH}`);
console.log(`\n${canonicalRules.length} rules from the old file (${mrpcCount} MRPC, ${cjcCount} CJC).`);

if (misses.length) {
  console.log(`\nMISSED by the scan (zero mentions found) -- ${misses.length}:`);
  for (const r of misses) console.log(`  - ${r.system === "CJC" ? "CJC Rule" : "Rule"} ${r.number} ${r.title}`);
} else {
  console.log("\nEvery rule in the old file got at least one section hit.");
}

if (noFullTeaching.length) {
  console.log(`\nNo full-teaching section detected (mentioned, but no rule-box or heading match) -- ${noFullTeaching.length}:`);
  for (const r of noFullTeaching) console.log(`  - ${r.system === "CJC" ? "CJC Rule" : "Rule"} ${r.number} ${r.title}`);
}

if (logs.unknown.length) {
  console.log(`\nRule numbers found in the text that are NOT in the old file's canonical list -- ${logs.unknown.length} hits:`);
  for (const u of logs.unknown.slice(0, 50)) {
    console.log(`  - ${u.system} ${u.number} at ${u.screenId}: ...${u.snippet}...`);
  }
}

if (logs.ambiguous.length) {
  console.log(`\nAmbiguous bare "Rule N.M" mentions (number exists on both MRPC and CJC sides, no "CJC" prefix nearby -- defaulted to MRPC) -- ${logs.ambiguous.length} hits:`);
  for (const a of logs.ambiguous) console.log(`  - Rule ${a.number} at ${a.screenId}: ...${a.snippet}...`);
}

if (taughtInNotes.length) {
  console.log(`\n"(...taught fully in Chapter N)" notes found in the text -- informational only, NOT used to change any bolding (see the comment above extractRuleBoxRefs in rule-index.ts for why) -- ${taughtInNotes.length}:`);
  for (const n of taughtInNotes) {
    console.log(`  - at ${n.screenId} -> Chapter ${n.chapter}${n.numbers ? ` (names Rule ${n.numbers.join(", ")})` : ""}`);
  }
}

// Rules the index bolds in more than one section, and the reader deserves to
// know which rules those are. The site picks among them by subsection: a
// mention like "Rule 1.5(e)" links to the section whose heading or rule box
// names (e); a bare mention, or one no section names, links to the first in
// book order; a bare Rule 1.0, or a Rule 1.0 letter no section names, stays
// plain; a quick-review screen is never the target (`pickTarget` in
// rule-index.ts).
const twice = canonicalRules
  .map((r) => ({ r, full: build.fullSections.get(`${r.system}:${r.number}`) }))
  .filter(({ full }) => full && full.size > 1);
if (twice.length) {
  console.log(`\nTaught in full in more than one section (the site links the section that names the subsection, else the first in book order) -- ${twice.length}:`);
  for (const { r, full } of twice) {
    console.log(`  - ${r.system === "CJC" ? "CJC Rule" : "Rule"} ${r.number}: ${[...full!].length} sections`);
  }
}

console.log("");
