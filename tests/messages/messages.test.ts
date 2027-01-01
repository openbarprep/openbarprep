/**
 * The message dictionary, and the two promises that keep it honest.
 *
 * The first is that `t` behaves: every key answers, and a locale that has only
 * some of the words gets the rest in English rather than a blank.
 *
 * The second is the half that rots. A component that prints a word directly is
 * invisible to any test of the dictionary, so the frame's own files are read
 * and checked — twice. Once for the words already in the dictionary, over all
 * three directories, which catches a migrated word creeping back. And once for
 * the surface itself, over the files that ARE the frame, which catches a word
 * that was never migrated: any JSX text node or `aria-label` there holding an
 * English word longer than three letters has to come from `t()`.
 *
 * The second check is the narrower of the two on purpose. `Corrections.tsx`
 * sits in `src/components/public` and is a screen, not the frame: its prose is
 * written where it is printed, which is the line this file's header draws. So
 * the surface rule names the frame's files, and the dictionary rule covers the
 * rest of the folder.
 */

import { describe, it, expect, afterEach } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_LOCALE,
  MESSAGES,
  locales,
  registerLocale,
  resetLocales,
  t,
  type MessageKey,
} from "@/lib/messages";

const KEYS = Object.keys(MESSAGES) as MessageKey[];

describe("the English dictionary", () => {
  it("has a non-empty string for every key", () => {
    expect(KEYS.length).toBeGreaterThan(0);
    for (const key of KEYS) {
      expect(typeof MESSAGES[key]).toBe("string");
      expect(MESSAGES[key].length).toBeGreaterThan(0);
    }
  });

  it("is what `t` returns with no locale, and with en", () => {
    for (const key of KEYS) {
      expect(t(key)).toBe(MESSAGES[key]);
      expect(t(key, DEFAULT_LOCALE)).toBe(MESSAGES[key]);
    }
  });

  it("names the five nav words and Settings", () => {
    expect(
      ["nav.today", "nav.chapters", "nav.practice", "nav.exams", "nav.progress", "nav.settings"].map(
        (k) => t(k as MessageKey),
      ),
    ).toEqual(["Today", "Chapters", "Practice", "Exams", "Progress", "Settings"]);
  });

  it("starts with English and nothing else", () => {
    expect(locales()).toEqual([DEFAULT_LOCALE]);
  });
});

describe("a locale that is not English", () => {
  afterEach(() => resetLocales());

  it("falls back to English for every key when the locale is unknown", () => {
    for (const key of KEYS) expect(t(key, "fr")).toBe(MESSAGES[key]);
  });

  // Per key, not per dictionary: half a translation should print the half it
  // has, and a missing word should cost that word and nothing else.
  it("uses what a partial dictionary has and English for the rest", () => {
    registerLocale("fr", { "nav.today": "Aujourd'hui" });
    expect(locales()).toContain("fr");
    expect(t("nav.today", "fr")).toBe("Aujourd'hui");
    for (const key of KEYS) {
      if (key === "nav.today") continue;
      expect(t(key, "fr")).toBe(MESSAGES[key]);
    }
  });

  // A key left as "" is a word nobody has written yet, not a word that is
  // deliberately nothing. Printing the empty string would be a blank on screen.
  it("treats an empty translation as missing", () => {
    registerLocale("fr", { "nav.today": "" });
    expect(t("nav.today", "fr")).toBe("Today");
  });

  it("forgets a registered locale when the store is reset", () => {
    registerLocale("fr", { "nav.today": "Aujourd'hui" });
    resetLocales();
    expect(locales()).toEqual([DEFAULT_LOCALE]);
    expect(t("nav.today", "fr")).toBe("Today");
  });
});

/* ── the frame goes through the dictionary ──────────────────────────────── */

/** Where a word of the chrome may be printed. A screen's prose is not chrome. */
const CHROME = ["src/components/shell", "src/components/public", "src/app/(auth)"];

/**
 * The files that ARE the frame — the ones the surface rule applies to. Every
 * page on the site renders these, whatever it is about.
 */
const FRAME = [
  "src/components/shell",
  "src/components/public/PublicFrame.tsx",
  // The bar and footer PublicFrame, the 404 and the error page all draw.
  "src/components/public/PublicChrome.tsx",
  "src/app/(auth)",
];

function sources(path: string, out: string[] = []): string[] {
  if (statSync(path).isFile()) {
    if (/\.tsx?$/.test(path)) out.push(path);
    return out;
  }
  for (const name of readdirSync(path)) sources(join(path, name), out);
  return out;
}

/**
 * Comments stripped, because a comment that quotes a word is prose about the
 * code and not a word the browser prints — `PublicFrame` explains itself by
 * naming "Sign in", and that is not a hard-coded string.
 */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

describe("no file in the chrome prints a word the dictionary already has", () => {
  const files = CHROME.flatMap((dir) => sources(dir));

  it("finds the chrome's files at all", () => {
    expect(files.length).toBeGreaterThan(8);
  });

  it.each(KEYS)("%s", (key) => {
    const word = MESSAGES[key];
    // A double-quoted literal, or a whole JSX text node. Not a bare substring:
    // "About page" is its own phrase and is not the footer's "About".
    const literal = new RegExp(`"${escape(word)}"`);
    const jsxText = new RegExp(`>\\s*${escape(word)}\\s*<`);
    const offenders = files.filter((path) => {
      const text = code(path);
      return literal.test(text) || jsxText.test(text);
    });
    expect(offenders).toEqual([]);
  });
});

/**
 * The house name, which is not a word of English and is the same in every
 * language — the way Le Monde is Le Monde in English. Its two halves are
 * listed as well, in case a wordmark ever breaks it over two lines again.
 */
const NOT_ENGLISH = ["Open Bar Prep", "Open Bar", "Prep"];

/** An English word of four letters or more — what the surface rule looks for. */
const WORD = /[A-Za-z]{4,}/;

describe("no file in the frame prints a word that is not in the dictionary", () => {
  const files = FRAME.flatMap((path) => sources(path));

  it("finds the frame's files at all", () => {
    expect(files.length).toBeGreaterThan(8);
  });

  /**
   * Every JSX text node: the text between a `>` and the next `<` with no
   * expression in it. A run that is interleaved with `{…}` is not matched and
   * is the known limit of reading JSX with a regular expression; the
   * dictionary rule above is what stands behind those.
   */
  it.each(files)("%s prints no untranslated text", (path) => {
    const found = [...code(path).matchAll(/>([^<>{}]*)</g)]
      .map((m) => m[1].trim())
      .filter((text) => WORD.test(text) && !NOT_ENGLISH.includes(text));
    expect(found).toEqual([]);
  });

  /**
   * Read aloud rather than printed, which makes them easy to forget and no
   * less part of the frame.
   *
   * Both spellings, because they are the two a label is written in: the plain
   * attribute, `aria-label="Sidebar"`, and the template literal,
   * aria-label={`Sidebar`} — which is how a label that interpolates a name is
   * written, and which the plain-attribute pattern walked straight past. There
   * is no instance of the second today; there was no test of it either, which
   * is the only reason to write one.
   *
   * A literal's `${…}` holes are dropped before the words are counted, the
   * same allowance the text rule makes: what is under test is the English
   * spelled out in the file, not the key of the call that fills a hole.
   */
  it.each(files)("%s hard-codes no aria-label", (path) => {
    const text = code(path);
    const found = [
      ...text.matchAll(/aria-label="([^"]*)"/g),
      ...text.matchAll(/aria-label=\{`([^`]*)`\}/g),
    ]
      .map((m) => m[1].replace(/\$\{[^}]*\}/g, " ").trim())
      .filter((label) => WORD.test(label) && !NOT_ENGLISH.includes(label));
    expect(found).toEqual([]);
  });
});
