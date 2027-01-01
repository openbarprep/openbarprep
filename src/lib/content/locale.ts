/**
 * Which file a chapter is read from, when a course is written in more than one
 * language.
 *
 * The shape is a folder per locale beside the English one:
 *
 *   courses/mpre/chapters/09-ch07.md        the book
 *   courses/mpre/fr/chapters/09-ch07.md     the same chapter in French
 *
 * English has no folder of its own — it is the default and it is where the
 * book already is — and the resolution is PER FILE. A course that has been
 * half translated serves the translated chapters and the English ones, in one
 * reading order, with no configuration saying which is which: the file is
 * there or it is not.
 *
 * Which locale a course is read in is `features.locales[0]` in its manifest,
 * and for every course on disk today that is `en` — so every call below
 * returns the English path and nothing about the reader's experience changes.
 */

import { existsSync } from "node:fs";
import { coursePath, loadManifest } from "./course";

/** The locale the book itself is written in, and the fallback for every file. */
export const DEFAULT_LOCALE = "en";

/**
 * The locale this course's chapters are read in: the first entry of the
 * manifest's `features.locales`, or English when there is no manifest to ask.
 *
 * First and not "best match for the reader": one course is one book, and the
 * day a reader chooses their own language it will be a saved preference read
 * here, not a header guessed at in the middleware.
 */
export function chapterLocale(course: string): string {
  try {
    return loadManifest(course).features.locales[0] ?? DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

/**
 * The chapter file to read: the locale's copy when it exists, English when it
 * does not.
 */
export function localeChapterPath(course: string, locale: string, file: string): string {
  if (locale && locale !== DEFAULT_LOCALE) {
    const path = coursePath(course, locale, "chapters", file);
    if (existsSync(path)) return path;
  }
  return coursePath(course, "chapters", file);
}

/**
 * Where a locale's compiled chapters sit, relative to `compiled/`.
 *
 * English keeps the path it has always had, so nothing already committed moves;
 * another locale gets a folder of its own. The path carries the locale on
 * purpose: a course whose manifest switches language has not changed a single
 * source file, so no hash would notice — but the compiled files it asks for
 * are somewhere else, and "somewhere else is empty" falls back to parsing the
 * sources, which is the safe direction to be wrong in.
 */
export function localeCompiledDir(locale: string): string {
  return locale === DEFAULT_LOCALE ? "chapters" : `${locale}/chapters`;
}

/**
 * The locales a course carries a chapter folder for, English aside — what the
 * staleness hash has to cover and what the compile has to look at.
 */
export function localeChapterDirs(course: string): string[] {
  let locales: string[] = [];
  try {
    locales = loadManifest(course).features.locales ?? [];
  } catch {
    return [];
  }
  return locales.filter(
    (l) => l !== DEFAULT_LOCALE && existsSync(coursePath(course, l, "chapters")),
  );
}
