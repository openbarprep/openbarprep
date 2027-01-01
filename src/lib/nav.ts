import type { PageProduct } from "@/lib/content/products";
import { t } from "@/lib/messages";

/**
 * Every study URL carries the course id in the first segment, so no component
 * hardcodes `/chapters` any more: it asks for `courseHref(course, "chapters")`
 * and gets `/mpre/chapters`.
 */
export type StudyPath =
  | ""
  | "start"
  | "today"
  | "chapters"
  | "practice"
  | "exams"
  | "progress"
  | "settings";

/** `courseHref("mpre", "chapters")` → `/mpre/chapters`; `""` → `/mpre`. */
export function courseHref(course: string, path: StudyPath): string {
  return path ? `/${course}/${path}` : `/${course}`;
}

/**
 * The finished study documents, as one group — B2 in the pre-beta
 * audit found them reachable only from a small grey link on Downloads, with
 * the site's own front matter telling a reader to start with the strategy
 * module. Named here once, so the sidebar, the chapters index and the
 * practice hub print the same links in the same order rather than each
 * writing its own list.
 *
 * The names and their `/course/name` routes are the same ones
 * `@/lib/content/products` exports as `PAGE_PRODUCTS` and `productHref` —
 * only `PageProduct`, a type, is imported from there. `nav.ts` is imported
 * by client components (`Sidebar.tsx`, `Header.tsx`), and `products.ts`
 * reaches for `node:fs` to read the files it parses; a runtime import of
 * even one of its values would pull that whole chain into the browser
 * bundle. A type import costs nothing at runtime, so the names are
 * written again here, and the two lists are kept in the same order on
 * purpose.
 */
export const STUDY_AIDS: PageProduct[] = [
  "strategy",
  "schedules",
  "exam-dates",
  "one-sheet",
  "review-sheet",
  "rule-index",
];

const STUDY_AID_LABEL: Record<PageProduct, string> = {
  strategy: t("studyAids.strategy"),
  schedules: t("studyAids.schedules"),
  "exam-dates": t("studyAids.examDates"),
  "one-sheet": t("studyAids.oneSheet"),
  "review-sheet": t("studyAids.reviewSheet"),
  "rule-index": t("studyAids.ruleIndex"),
};

/** The six, as `{ href, label }` pairs for one course, in the set's order. */
export function studyAidLinks(course: string): { href: string; label: string }[] {
  return STUDY_AIDS.map((name) => ({
    href: `/${course}/${name}`,
    label: STUDY_AID_LABEL[name],
  }));
}

/**
 * The item is current for its own URL and everything under it, so a section
 * screen deep inside `/mpre/chapters/7/7.1` still marks Chapters. The href is
 * course-scoped, so `/mbe/chapters` never lights up the `/mpre` sidebar.
 */
export function isCurrent(path: string, href: string): boolean {
  return path === href || path.startsWith(href + "/");
}
