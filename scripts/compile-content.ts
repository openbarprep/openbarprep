/**
 * Parse the course content once, here, so the worker never has to.
 *
 * Every Cloudflare isolate that served a page used to run `js-yaml` over
 * 2.45 MB of question files and the markdown parser over 614 KB of chapters
 * before it could answer — measured at ~50 ms of CPU locally and 790 ms on the
 * live worker's first signed-in render. The parse never differs: the files do
 * not change while the server runs, or between one isolate and the next.
 *
 * So this script runs the SAME parsers the loaders use — it imports them, it
 * does not reimplement them — and writes what they produced to
 * `courses/<id>/compiled/`. `src/lib/content/compiled.ts` reads it back.
 * Because the parsers are the source of truth, the JSON cannot drift from what
 * a fresh parse would give: there is only one parse in the repo.
 *
 * The output is committed. A deploy that depended on somebody remembering a
 * step is a deploy that eventually ships a stale book, so CI runs
 * `compile-content` and fails on a diff. That only works if the output is
 * byte-stable, which is what the sorted keys and the single trailing newline
 * are for: the same sources always write the same bytes.
 *
 *   npm run compile-content            write it
 *   npm run compile-content -- --check fail if what is on disk is not current
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

/** Every file the compile would write, as `path under compiled/` -> bytes. */
type Output = Map<string, string>;

/**
 * Sorted keys, no indentation, one trailing newline.
 *
 * Sorted because two parses of the same file must write the same bytes for the
 * CI check to mean anything; unindented because these are 1.2 MB machine files
 * that travel in the worker bundle, where every byte is uploaded, and nobody
 * reads them by eye.
 */
function stable(value: unknown): string {
  const sorted = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sorted);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as object).sort()) {
        out[k] = sorted((v as Record<string, unknown>)[k]);
      }
      return out;
    }
    return v;
  };
  return `${JSON.stringify(sorted(value))}\n`;
}

async function main() {
  const check = process.argv.includes("--check");

  // Before anything imports the loaders: they read `compiled/` when it is
  // there, and a compile of the last compile is not a compile.
  process.env.OBR_CONTENT_COMPILED = "off";

  const { GROUPS, GROUP_FILE, COMPILED_DIR, COMPILED_VERSION, hashGroup, setCompiledEnabled } =
    await import("../src/lib/content/compiled");
  const { listCourses, coursePath } = await import("../src/lib/content/course");
  const {
    getChapter,
    getChapterList,
    getShortChapter,
    tierFiles,
    compiledChapterFile,
    compiledChapterIndexFile,
    compiledShortChapterFile,
  } = await import("../src/lib/content/loaders");
  const { chapterLocale } = await import("../src/lib/content/locale");
  const { getCards } = await import("../src/lib/content/practice");
  const { getPlans } = await import("../src/lib/content/plans");
  setCompiledEnabled(false);

  let stale = 0;
  for (const course of listCourses()) {
    const out: Output = new Map();

    for (const tier of ["chapter-end", "bank", "sims"] as const) {
      out.set(GROUP_FILE[tier], stable({ files: tierFiles(course, tier) }));
    }
    out.set(GROUP_FILE.cards, stable({ cards: getCards(course) }));
    out.set(GROUP_FILE.plans, stable({ plans: getPlans(course) }));

    // One file per chapter plus an index. A reader opens one chapter, and 24
    // chapters of parsed blocks is 800 KB to `JSON.parse` for the 35 KB they
    // asked for. The index carries everything `getChapterList` prints except
    // the question count, which is a join onto the chapter-end tier and is
    // made when it is read, exactly as it is from sources.
    //
    // A course read in another locale compiles to a folder of its own
    // (`compiled/fr/chapters/`), and what goes in it is what the loaders
    // resolved — the locale's file where there is one, English where there is
    // not. The per-file fallback is therefore made once, here, and the worker
    // reads one file per chapter either way. Every course today is `en`, which
    // is the folder these files have always been written to.
    const locale = chapterLocale(course);
    const index = [];
    for (const summary of getChapterList(course)) {
      const chapter = getChapter(course, summary.no);
      if (!chapter) continue;
      out.set(compiledChapterFile(summary.no, locale), stable(chapter));
      // The same chapter's short text, where the course has one.
      const short = getShortChapter(course, summary.no);
      if (short) out.set(compiledShortChapterFile(summary.no), stable(short));
      index.push({
        no: summary.no,
        file: chapter.file,
        title: summary.title,
        subtitle: summary.subtitle,
        topic: summary.topic,
        band: summary.band,
        screenCount: summary.screenCount,
      });
    }
    out.set(compiledChapterIndexFile(locale), stable(index));

    const groups: Record<string, string> = {};
    for (const g of GROUPS) groups[g] = hashGroup(course, g);
    out.set("manifest.json", stable({ version: COMPILED_VERSION, course, groups }));

    const dir = coursePath(course, COMPILED_DIR);
    stale += check ? report(course, dir, out) : write(course, dir, out);
  }

  if (check && stale) {
    console.error(
      "compile-content: the compiled content is not current. " +
        "Run `npm run compile-content` and commit the result.",
    );
    process.exit(1);
  }
}

/** Everything currently under `compiled/`, as paths relative to it. */
function onDisk(dir: string): Set<string> {
  const out = new Set<string>();
  const walk = (at: string) => {
    if (!existsSync(at)) return;
    for (const e of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, e.name);
      if (e.isDirectory()) walk(path);
      else out.add(relative(dir, path));
    }
  };
  walk(dir);
  return out;
}

/**
 * Write what changed, and only what changed.
 *
 * A file whose bytes already match is left alone, so re-running the compile
 * touches nothing and `git status` stays clean. A file that is there and is
 * not ours goes: a chapter the book dropped must not keep serving from an
 * older compile.
 */
function write(course: string, dir: string, out: Output): number {
  let written = 0;
  for (const [rel, bytes] of out) {
    const path = join(dir, rel);
    if (existsSync(path) && readFileSync(path, "utf8") === bytes) continue;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
    written++;
  }
  let removed = 0;
  for (const rel of onDisk(dir)) {
    if (out.has(rel)) continue;
    rmSync(join(dir, rel));
    removed++;
  }
  console.log(
    `compiled ${course}: ${out.size} files (${written} written, ${removed} removed)`,
  );
  return 0;
}

/** Say which files are not current, and how many. */
function report(course: string, dir: string, out: Output): number {
  const wrong: string[] = [];
  for (const [rel, bytes] of out) {
    const path = join(dir, rel);
    if (!existsSync(path)) wrong.push(`missing  compiled/${rel}`);
    else if (readFileSync(path, "utf8") !== bytes) wrong.push(`stale    compiled/${rel}`);
  }
  for (const rel of onDisk(dir)) if (!out.has(rel)) wrong.push(`orphan   compiled/${rel}`);

  if (!wrong.length) {
    console.log(`compiled ${course}: current (${out.size} files)`);
    return 0;
  }
  console.error(`compiled ${course}: ${wrong.length} file(s) not current`);
  for (const line of wrong.slice(0, 20)) console.error(`  - ${line}`);
  if (wrong.length > 20) console.error(`  … and ${wrong.length - 20} more`);
  return wrong.length;
}

void main();
