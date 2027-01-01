import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  getChapter,
  getChapterView,
  getChecklist,
  getScreen,
  getShortChapter,
} from "@/lib/content/loaders";
import { isRowExamples, rowExampleIssues } from "@/lib/content/row-examples";
import { chapterToScreens } from "@/lib/content/sections";
import { notesView } from "@/lib/content/view";

const ROOT = join(process.cwd(), "courses", "mpre");
const FULL = join(ROOT, "chapters");
const SHORT = join(ROOT, "short", "chapters");
const files = readdirSync(FULL).filter((f) => /^\d\d-ch\d\d\.md$/.test(f)).sort();
const no = (f: string) => Number(/ch(\d\d)/.exec(f)![1]);
const parse = (dir: string, f: string) => chapterToScreens(readFileSync(join(dir, f), "utf8"), no(f));
const words = (dir: string, f: string) => readFileSync(join(dir, f), "utf8").split(/\s+/).length;

/** Every rule the short text names (`Rule 1.7`, without its letters)... */
const namedInShort = (f: string) => [
  ...new Set([...readFileSync(join(SHORT, f), "utf8").matchAll(/\bRules? (\d{1,2}\.\d{1,2})\b/g)].map((m) => m[1])),
];

/** ...that the full one does not, looked at and right: a pointer a law reader asked for. */
const POINTERS: Record<string, string[]> = { "21-ch19.md": ["3.6"] };

describe("the short chapters", () => {
  it("there is one for every full chapter, under the same file name", () => {
    expect(files).toHaveLength(24);
    expect(readdirSync(SHORT).sort()).toEqual(files);
  });

  // Questions, cards, rule links, progress and the address of every page hang
  // on the full chapter's headings. A short chapter that moved one would put a
  // question under the wrong reading, silently.
  it.each(files)("%s has the full chapter's title, screens and groups", (f) => {
    const [full, short] = [parse(FULL, f), parse(SHORT, f)];
    const shape = (c: typeof full) => ({
      title: c.title,
      subtitle: c.subtitle,
      topic: c.topic,
      band: c.band,
      groups: c.groups,
      screens: c.screens.map(({ id, title, kind }) => ({ id, title, kind })),
    });
    expect(shape(short)).toEqual(shape(full));
  });

  it.each(files)("%s is shorter than the full chapter, and names no rule it does not", (f) => {
    expect(words(SHORT, f)).toBeLessThan(words(FULL, f) * 0.9);
    const full = readFileSync(join(FULL, f), "utf8");
    const known = (r: string) => full.includes(r) || POINTERS[f]?.includes(r);
    expect(namedInShort(f).filter((r) => !known(r))).toEqual([]);
  });

  it("no screen that teaches something in full is empty in short", () => {
    const empty = files.flatMap((f) => {
      const full = parse(FULL, f);
      return parse(SHORT, f)
        .screens.filter((s, i) => !s.blocks.length && full.screens[i].blocks.length)
        .map((s) => s.id);
    });
    expect(empty).toEqual([]);
  });
});

describe("row examples in the short view", () => {
  // The lists of 5.1.4, 7.3.3 and 8.3.1: not in the short files (the book
  // prints none), and on the site under the same tables.
  it("every screen that has them in full has them in short, row for row", () => {
    const having = files.flatMap((f) =>
      getChapter("mpre", no(f))!
        .screens.filter((s) => s.blocks.some((b) => isRowExamples(b.md)))
        .map((s) => s.id),
    );
    expect(having.length).toBeGreaterThanOrEqual(3);
    for (const id of having) {
      const blocks = getScreen("mpre", Number(id.split(".")[0]), id, "short")!.screen.blocks;
      expect(blocks.some((b) => isRowExamples(b.md)), id).toBe(true);
      expect(rowExampleIssues(blocks), id).toEqual([]);
    }
    for (const f of files) expect(readFileSync(join(SHORT, f), "utf8")).not.toContain("ROW EXAMPLES");
  });
});

describe("the two views", () => {
  it("short unless the cookie says full", () => {
    expect(notesView(undefined)).toBe("short");
    expect(notesView("short")).toBe("short");
    expect(notesView("full")).toBe("full");
    expect(notesView("FULL")).toBe("short");
    expect(notesView("")).toBe("short");
  });

  it("each view prints its own text, at the same place in the chapter", () => {
    const short = getScreen("mpre", 7, "7.1", "short")!;
    const full = getScreen("mpre", 7, "7.1", "full")!;
    expect({ index: short.index, total: short.total }).toEqual({ index: full.index, total: full.total });
    expect(getShortChapter("mpre", 7)).not.toEqual(getChapter("mpre", 7));
    expect(getChapterView("mpre", 7, "short")).toEqual(getShortChapter("mpre", 7));
    expect(getChapterView("mpre", 7, "full")).toEqual(getChapter("mpre", 7));
  });

  it("the full text is what a caller gets that names no view", () => {
    expect(getScreen("mpre", 7, "7.1")).toEqual(getScreen("mpre", 7, "7.1", "full"));
    expect(getChecklist("mpre", 7)).toEqual(getChecklist("mpre", 7, "full"));
    expect(getChecklist("mpre", 7, "short")!.items.length).toBeGreaterThan(3);
  });

  it("a chapter that does not exist is null in both", () => {
    expect(getChapterView("mpre", 99, "short")).toBeNull();
    expect(getChapterView("mpre", 99, "full")).toBeNull();
  });
});
