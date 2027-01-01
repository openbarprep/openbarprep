/**
 * The locale switch, over a course folder built for the test.
 *
 * Every course on disk is `locales: [en]`, so a second language only exists
 * here: a temp root with the real chapters 7 and 8 in `chapters/` and a French
 * chapter 7 — and only chapter 7 — in `fr/chapters/`. That asymmetry is the
 * whole point. The fallback is per file, so a half-translated course serves
 * the French chapter it has and the English one it does not.
 *
 * Both paths are covered, because the deployed worker only ever takes one of
 * them: the sources (a checkout with no compile step, and `next dev`), and
 * `compiled/`, which on Workers is not a cache but the content itself.
 */

import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  COMPILED_VERSION,
  GROUPS,
  hashGroup,
  resetCompiledEnabled,
  setCompiledEnabled,
} from "@/lib/content/compiled";
import { coursePath, resetCourseRoot, setCourseRoot } from "@/lib/content/course";
import {
  chapterLocale,
  DEFAULT_LOCALE,
  localeChapterDirs,
  localeChapterPath,
  localeCompiledDir,
} from "@/lib/content/locale";
import {
  clearContentCache,
  compiledChapterFile,
  compiledChapterIndexFile,
  getChapter,
} from "@/lib/content/loaders";

const CH7 = "09-ch07.md";
const CH8 = "10-ch08.md";
const FRENCH_TITLE = "Le devoir, les autorisations, le point de non-retour";

let root: string;

/**
 * A two-chapter course. `locales` is the manifest's list; `french` says
 * whether `fr/chapters/09-ch07.md` exists.
 */
function build(locales: string[], french: boolean): void {
  root = mkdtempSync(join(tmpdir(), "obr-locale-"));
  const course = join(root, "mpre");
  mkdirSync(join(course, "chapters"), { recursive: true });

  const real = (f: string) => join(process.cwd(), "courses", "mpre", "chapters", f);
  for (const f of [CH7, CH8]) cpSync(real(f), join(course, "chapters", f));

  if (french) {
    mkdirSync(join(course, "fr", "chapters"), { recursive: true });
    const english = readFileSync(real(CH7), "utf8");
    writeFileSync(
      join(course, "fr", "chapters", CH7),
      english.replace(
        "# Chapter 7 · Confidentiality: the duty and its exceptions",
        `# Chapter 7 · ${FRENCH_TITLE}`,
      ),
    );
  }

  writeFileSync(
    join(course, "manifest.yaml"),
    [
      "id: mpre",
      "name: The MPRE, Complete",
      "house: Open Bar Prep",
      "edition: First edition, 2026",
      "subjects: []",
      "plans: []",
      "features:",
      "  audio: false",
      `  locales: [${locales.join(", ")}]`,
      "",
    ].join("\n"),
  );

  setCourseRoot(root);
  clearContentCache();
}

beforeEach(() => setCompiledEnabled(false));

afterEach(() => {
  resetCompiledEnabled();
  resetCourseRoot();
  clearContentCache();
  if (root) rmSync(root, { recursive: true, force: true });
});

describe("localeChapterPath", () => {
  it("uses the locale's file when the locale has that chapter", () => {
    build(["fr", "en"], true);
    expect(localeChapterPath("mpre", "fr", CH7)).toBe(coursePath("mpre", "fr", "chapters", CH7));
  });

  it("falls back to English for a chapter the locale does not have", () => {
    build(["fr", "en"], true);
    expect(localeChapterPath("mpre", "fr", CH8)).toBe(coursePath("mpre", "chapters", CH8));
  });

  it("is the English path for English, folder or no folder", () => {
    build(["fr", "en"], true);
    expect(localeChapterPath("mpre", DEFAULT_LOCALE, CH7)).toBe(
      coursePath("mpre", "chapters", CH7),
    );
  });

  it("falls back to English when the locale has no folder at all", () => {
    build(["fr", "en"], false);
    expect(localeChapterPath("mpre", "fr", CH7)).toBe(coursePath("mpre", "chapters", CH7));
  });
});

describe("chapterLocale", () => {
  it("is the manifest's first locale", () => {
    build(["fr", "en"], true);
    expect(chapterLocale("mpre")).toBe("fr");
  });

  it("is English for the course we ship, and for a course that is not there", () => {
    build(["en"], false);
    expect(chapterLocale("mpre")).toBe("en");
    expect(chapterLocale("nope")).toBe("en");
  });
});

describe("localeChapterDirs", () => {
  it("names the locale folders that exist, English aside", () => {
    build(["fr", "en"], true);
    expect(localeChapterDirs("mpre")).toEqual(["fr"]);
  });

  it("names nothing when the locale is listed but has no folder", () => {
    build(["fr", "en"], false);
    expect(localeChapterDirs("mpre")).toEqual([]);
  });
});

describe("getChapter from the sources", () => {
  it("reads the locale's chapter where there is one", () => {
    build(["fr", "en"], true);
    expect(getChapter("mpre", 7)!.title).toBe(FRENCH_TITLE);
  });

  it("reads English for a chapter the locale does not have", () => {
    build(["fr", "en"], true);
    expect(getChapter("mpre", 8)!.title).toBe("Conflicts: current and former clients");
  });

  it("reads English throughout when the manifest says English", () => {
    build(["en"], true);
    expect(getChapter("mpre", 7)!.title).toBe(
      "Confidentiality: the duty and its exceptions",
    );
  });
});

/* ── the compiled path ─────────────────────────────────────────────────── */

/** The compiled naming, which is what keeps one locale's files off another's. */
describe("where a locale's compiled chapters go", () => {
  it("leaves English exactly where it has always been", () => {
    expect(localeCompiledDir("en")).toBe("chapters");
    expect(compiledChapterFile(7)).toBe("chapters/07.json");
    expect(compiledChapterIndexFile()).toBe("chapters/index.json");
  });

  it("gives another locale a folder of its own", () => {
    expect(localeCompiledDir("fr")).toBe("fr/chapters");
    expect(compiledChapterFile(7, "fr")).toBe("fr/chapters/07.json");
    expect(compiledChapterIndexFile("fr")).toBe("fr/chapters/index.json");
  });
});

describe("getChapter from compiled/", () => {
  /** Write `compiled/` for the course at `root`, with a current hash. */
  function compile(locale: string, chapters: number[]): void {
    const dir = join(root, "mpre", "compiled");
    mkdirSync(join(dir, localeCompiledDir(locale)), { recursive: true });
    for (const no of chapters) {
      // The real parse, marked so the test can tell a compiled read from a
      // source one — reading sources could never produce this title.
      const chapter = getChapter("mpre", no)!;
      writeFileSync(
        join(dir, compiledChapterFile(no, locale)),
        `${JSON.stringify({ ...chapter, title: `COMPILED ${chapter.title}` })}\n`,
      );
    }
    const groups: Record<string, string> = {};
    for (const g of GROUPS) groups[g] = hashGroup("mpre", g);
    writeFileSync(
      join(dir, "manifest.json"),
      `${JSON.stringify({ version: COMPILED_VERSION, course: "mpre", groups })}\n`,
    );
    clearContentCache();
  }

  it("reads the locale's folder, and falls back to the sources file by file", () => {
    build(["fr", "en"], true);
    // Chapter 7 is compiled under `fr/`; chapter 8 is not compiled at all.
    compile("fr", [7]);
    setCompiledEnabled(true);

    expect(getChapter("mpre", 7)!.title).toBe(`COMPILED ${FRENCH_TITLE}`);
    expect(getChapter("mpre", 8)!.title).toBe("Conflicts: current and former clients");
  });

  it("does not read one locale's compiled chapter for another", () => {
    build(["fr", "en"], true);
    // Compiled under English, while the manifest reads French: the French
    // folder is empty, so the sources are parsed rather than the wrong file.
    compile("en", [7]);
    setCompiledEnabled(true);

    expect(getChapter("mpre", 7)!.title).toBe(FRENCH_TITLE);
  });

  it("notices a translated chapter that changed, and stops trusting the compile", () => {
    build(["fr", "en"], true);
    compile("fr", [7]);
    setCompiledEnabled(true);
    expect(getChapter("mpre", 7)!.title).toBe(`COMPILED ${FRENCH_TITLE}`);

    // Edit the French source. The hash covers every locale's chapters, so the
    // compiled folder is stale and the loaders go back to the file.
    const path = join(root, "mpre", "fr", "chapters", CH7);
    writeFileSync(
      path,
      readFileSync(path, "utf8").replace(`# Chapter 7 · ${FRENCH_TITLE}`, "# Chapter 7 · Encore"),
    );
    clearContentCache();

    expect(getChapter("mpre", 7)!.title).toBe("Encore");
  });
});
