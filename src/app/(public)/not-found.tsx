/**
 * The 404 for a public page that does not exist, such as a one-word URL the
 * course page does not know (`/this-page-is-not-here`) or `/nope/downloads`.
 *
 * Next.js 16 draws it inside the public layout (`(public)/layout.tsx`, the
 * bar and footer, through `PublicFrame`), so this file draws only the words.
 * With only the site-wide `src/app/not-found.tsx`, which brings its own bar
 * and footer, those pages showed two of each (found 1 Nov 2026 by
 * `e2e/a11y-polish.spec.ts`). A URL that matches nothing, and a study page
 * that does not exist, still get the site-wide file.
 */
import { NotFoundBody } from "@/components/public/NotFoundBody";
import { firstCourse } from "@/lib/content/course";

export const metadata = { title: "Not found" };

export default function PublicNotFound() {
  return <NotFoundBody course={firstCourse()} />;
}
