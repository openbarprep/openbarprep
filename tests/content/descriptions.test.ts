/**
 * What each page tells a search engine (December audit, report 07, item 9).
 *
 * Every page used to give the same sentence. Now each fixed page has its own,
 * each chapter and section has one from its own words, every one fits the
 * 155 letters a search page prints, and no two pages share one.
 */

import { describe, it, expect, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { getChapter, getChapterList } from "@/lib/content/loaders";
import { DESCRIPTION_MAX, describePage, describeSection, firstSentence } from "@/lib/content/descriptions";
import { loadManifest } from "@/lib/content/course";
import { getRounds, getSubjectSet } from "@/lib/content/practice";
import type { Screen } from "@/lib/content/sections";
import { MIXED_SIZE, mixedSetSize } from "@/lib/study/runs";

vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined }) }));

type Meta = { title?: unknown; description?: string };
type Page = {
  metadata?: Meta;
  generateMetadata?: (props: { params: Promise<Record<string, string>> }) => Promise<Meta> | Meta;
};

/** Every page that draws a screen: the old short addresses only redirect. */
function pageFiles(dir = "src/app"): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return pageFiles(path);
    return name === "page.tsx" ? [path] : [];
  });
}
const PAGES = pageFiles().filter((p) => /metadata|generateMetadata/i.test(readFileSync(p, "utf8")));

/** One real address for each page's blanks. */
const PARAMS = { course: "mpre", n: "7", section: "7.1", r: "1", subject: "0", scope: "all" };

async function metaOf(path: string): Promise<Meta> {
  const page = (await import(/* @vite-ignore */ `../../${path}`)) as Page;
  const n = path.includes("/exams/") ? "1" : PARAMS.n;
  return page.metadata ?? (await page.generateMetadata!({ params: Promise.resolve({ ...PARAMS, n }) }));
}

function fits(text: string, where: string) {
  expect(text.length, `${where}: ${text}`).toBeLessThanOrEqual(DESCRIPTION_MAX);
  expect(text.length, where).toBeGreaterThan(40);
  expect(text, where).not.toContain("—");
  expect(text, where).not.toMatch(/[{}*[\]]/);
  expect(text, where).toMatch(/[.?!]$/);
}

describe("every page's description", () => {
  it("is on every page that draws a screen, one of its own, and fits", async () => {
    // The pages with no title of their own are redirects.
    expect(PAGES.length).toBeGreaterThanOrEqual(32);
    const seen = new Map<string, string>();
    for (const path of PAGES) {
      const { description } = await metaOf(path);
      expect(description, `${path} has a description`).toBeTruthy();
      fits(description!, path);
      expect(seen.get(description!), `${path} shares its description`).toBeUndefined();
      seen.set(description!, path);
    }
  }, 60_000);

  it("the home page's title says what the site is", async () => {
    const meta = await metaOf("src/app/(public)/page.tsx");
    expect(meta.title).toEqual({ absolute: "Free MPRE prep course · Open Bar Prep" });
    expect(meta.description).toContain("24 chapters, 842 practice questions");
  });

  it("a wrong address is a title that says so, and nothing more", async () => {
    const { generateMetadata } = (await import("@/app/(study)/[course]/chapters/page")) as unknown as Page;
    expect(await generateMetadata!({ params: Promise.resolve({ course: "nope" }) })).toEqual({
      title: "Not found",
    });
  });
});

describe("a section's description", () => {
  const screen = (md: string, kind = "prose") =>
    ({ id: "9.9", title: "T", kind: "section", blocks: [{ kind, md }] }) as unknown as Screen;
  const whole = "A lawyer who holds another person's money is a fiduciary of that money.";

  it("is the section's own first sentence, without the book's label", () => {
    expect(firstSentence(screen(`**Why this rule exists.** ${whole} And more.`))).toBe(whole);
    expect(firstSentence(screen(`A lawyer who **holds** another person's money is a fiduciary of that money.`))).toBe(whole);
  });

  it("is never half a sentence: too long, too short, or cut at an abbreviation", () => {
    expect(firstSentence(screen(`${"word ".repeat(40)}end.`))).toBeNull();
    expect(firstSentence(screen("Two rules meet here. And more."))).toBeNull();
    expect(firstSentence(screen("The duty to a former client is set out in Rule 1.9 and in Rule 1.9 cmt. A second."))).toBeNull();
    expect(firstSentence(screen("**Quick review of the rule** is taught in full in another chapter of the book."))).toBeNull();
    expect(firstSentence(screen("| A | B |", "table"))).toBeNull();
  });

  it("otherwise names its place in the course", () => {
    expect(describeSection(screen("Short."), { no: 9, title: "Imputation" })).toBe(
      "Section 9.9 of the free MPRE course from Open Bar Prep. It is in chapter 9, Imputation.",
    );
  });

  it("says which chapter it is from when both fit, and is never cut to make room", () => {
    const chapter = { no: 20, title: "Safekeeping client property" };
    expect(describeSection(screen(whole), chapter)).toBe(`${whole} Chapter 20 of a free MPRE course.`);
    const long = `${"A lawyer keeps that money apart, and ".repeat(3)}gives it back.`;
    expect(long.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(describeSection(screen(long), chapter)).toBe(long);
  });

  it("fits, and is its own, on every section of the course", () => {
    const seen = new Set<string>();
    let own = 0;
    for (const { no } of getChapterList("mpre")) {
      const chapter = getChapter("mpre", no)!;
      for (const s of chapter.screens.filter((x) => x.kind === "section")) {
        const text = describeSection(s, chapter);
        fits(text, s.id);
        expect(seen.has(text), `${s.id} shares its description`).toBe(false);
        seen.add(text);
        if (firstSentence(s)) own++;
      }
    }
    expect(own).toBeGreaterThan(80);
  });
});

describe("a rule is never given without its exception", () => {
  it("names the section's place where the next sentence takes the rule back", () => {
    for (const [no, id] of [[3, "3.2.2"], [15, "15.2"], [21, "21.2.3"]] as const) {
      const chapter = getChapter("mpre", no)!;
      const screen = chapter.screens.find((s) => s.id === id)!;
      expect(firstSentence(screen), id).toBeNull();
      expect(describeSection(screen, chapter), id).toContain(`Section ${id} of the free MPRE course`);
    }
  });
});

describe("the pages one address draws many of", () => {
  it("fit for every chapter, closing checklist, deck, round and subject", () => {
    const seen = new Set<string>();
    const add = (text: string, where: string) => {
      fits(text, where);
      expect(seen.has(text), where).toBe(false);
      seen.add(text);
    };
    for (const { no, title } of getChapterList("mpre")) {
      add(describePage("meta.chapter", { no, sections: "10 sections", title }), `chapter ${no}`);
      add(describePage("meta.close", { no, title }), `close ${no}`);
      add(describePage("meta.cardsScope", { name: `Chapter ${no} · ${title}` }), `cards ${no}`);
    }
    for (const { n, name, count } of getRounds("mpre"))
      add(describePage("meta.round", { name, count }), `round ${n}`);
    loadManifest("mpre").subjects.forEach(({ name }, i) =>
      add(describePage("meta.mixed", { name, count: mixedSetSize("mpre", i) }), name),
    );
  });

  it("a mixed set's number is the number of questions in the set", () => {
    loadManifest("mpre").subjects.forEach(({ name }, i) =>
      expect(mixedSetSize("mpre", i), name).toBe(getSubjectSet("mpre", i, "seed", MIXED_SIZE).length),
    );
    // The one subject with fewer than twenty.
    const judicial = loadManifest("mpre").subjects.findIndex(({ name }) => name === "Judicial conduct");
    expect(mixedSetSize("mpre", judicial)).toBe(14);
  });
});

describe("describePage", () => {
  it("fills every blank, and stops on one it has no value for", () => {
    expect(describePage("meta.close", { no: 3, title: "X" })).toContain("chapter 3");
    expect(() => describePage("meta.close", { no: 3 })).toThrow("title");
  });
});
