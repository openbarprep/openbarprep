/**
 * The sitemap: every page a visitor can read without an account, for every
 * course folder on disk, the same rule the public frame and the study layout
 * already follow.
 *
 * Chapters and their sections are read off the content loaders rather than
 * counted by hand, so a chapter added to the book (or a section moved
 * inside one) is a sitemap entry the next time this runs, not a line
 * somebody forgot to add.
 *
 * The six course products that are pages of their own (`rule-index`,
 * `strategy`, `one-sheet`, `schedules`, `exam-dates`, `review-sheet`) and the two static
 * practice screens (`practice`, `practice/cards`, `practice/misses`) are
 * listed once here, because they exist once per course and there is nothing
 * to enumerate under them. The practice screens that turn on a signed-in
 * reader's own state — one bank round, one subject mix, one card scope —
 * are reachable signed out too, but they are a drill, not a page with its
 * own content to be found by a search engine, so they stay out of this file
 * the same way a runner never gets a URL of its own in `robots.ts` either.
 *
 * The list of practice exams (`exams`) is in: it is a public page that says
 * what the four papers are. The papers themselves need an account and stay
 * out, here and in `robots.ts` (`Disallow: /<course>/exams/`).
 */

import type { MetadataRoute } from "next";
import { listCourses } from "@/lib/content/course";
import { getChapterList, getScreenIds } from "@/lib/content/loaders";

function site(): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
}

/** The course products that are pages, beyond the chapters themselves. */
const PRODUCT_PAGES = [
  "rule-index",
  "strategy",
  "one-sheet",
  "schedules",
  "exam-dates",
  "review-sheet",
];

/** The practice screens with no reader-specific segment in their URL. */
const PRACTICE_PAGES = ["practice", "practice/cards", "practice/misses"];

export default function sitemap(): MetadataRoute.Sitemap {
  const url = (path: string) => `${site()}${path}`;

  // The home page is the bare address, with no slash after it: that is what
  // its own canonical tag says (Next writes `alternates: { canonical: "./" }`
  // on the root as `https://openbarprep.com`), and the two should agree
  // (F4-19 in the October audit).
  //
  // No `lastModified` on any entry, on purpose. The content files carry no
  // date of their own, a file's date on disk is the day it was checked out,
  // and the git history (the one true record) is not in the worker and is cut
  // short in CI's checkout. A made-up date would be worse than none.
  const house: MetadataRoute.Sitemap = ["", "/about", "/corrections", "/terms", "/privacy"].map(
    (path) => ({ url: url(path) }),
  );

  const courses: MetadataRoute.Sitemap = listCourses().flatMap((course) => {
    const pages: MetadataRoute.Sitemap = [
      { url: url(`/${course}`) },
      { url: url(`/${course}/downloads`) },
      { url: url(`/${course}/chapters`) },
      ...PRACTICE_PAGES.map((p) => ({ url: url(`/${course}/${p}`) })),
      { url: url(`/${course}/exams`) },
      ...PRODUCT_PAGES.map((p) => ({ url: url(`/${course}/${p}`) })),
    ];
    for (const { no } of getChapterList(course)) {
      pages.push({ url: url(`/${course}/chapters/${no}`) });
      for (const section of getScreenIds(course, no)) {
        pages.push({ url: url(`/${course}/chapters/${no}/${section}`) });
      }
    }
    return pages;
  });

  return [...house, ...courses];
}
