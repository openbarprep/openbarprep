/**
 * The site-wide 404. It sits inside a public-style frame rather than on a
 * bare column, the same reasoning `(public)/layout.tsx` gives for the auth
 * pages: a reader who follows a bad link should land on the same site they
 * were reading, top bar and footer included, not on a page with nothing
 * around it.
 *
 * This file is also the one Next renders for a `notFound()` thrown deep
 * inside a study route (a chapter, section, round or card scope that does
 * not exist) — there is no closer `not-found.tsx` under `(study)`, so Next
 * walks all the way up to this one and renders it in place of the whole
 * matched tree, root layout included.
 *
 * THE BUG (found 20 September): a wrong URL inside the course — a chapter,
 * section, round or card scope that does not exist — rendered this exact
 * page but `curl` still read back status 200. The top-level 404 (a path
 * that matches no route at all) always worked; only a `notFound()` called
 * from partway down a study route was affected.
 *
 * Root cause, confirmed by removing pieces one at a time and re-running
 * `curl` after `npm run build && npm run start`: `(study)/[course]/loading.tsx`
 * wraps every route under the course in an implicit `<Suspense>` boundary
 * (that is what a `loading.tsx` file does). Next starts streaming that
 * boundary's fallback — and commits the 200 status header — before it knows
 * whether the page inside it will render normally or call `notFound()`. By
 * the time a page like the chapter or section screen decides the URL is
 * wrong, the status line is already on the wire; only the body can still
 * change, which is why the 404 copy showed up under a 200. This is a known
 * Next.js App Router limitation (streamed responses cannot change their
 * status after the shell starts), not something particular to this site's
 * code, and it is why the check `(study)/[course]/layout.tsx` does for a
 * course id (`notFound()` BEFORE `cookies()`, on line 30 above `cookies()`
 * on line 32) still works correctly: that check runs before the loading
 * boundary, not inside it.
 *
 * Fix: `loading.tsx` was removed. It only ever bought a one-line "Loading"
 * label during a slow client-side move between study pages, which nothing
 * asked for by name; a real 404 status is worth more than that label, and
 * no test or spec depended on it. Every nested `notFound()` under `(study)`
 * now renders synchronously, so a wrong URL gets a real 404 again.
 *
 * This file was also changed at the same time, as a second, independent
 * precaution: it used to wrap itself in `PublicFrame`, an async server
 * component that reads the session cookie and, for a signed-in reader,
 * queries the display name. That extra await is not what caused the bug
 * above (removing `loading.tsx` alone fixes it), but a 404 boundary has no
 * good reason to need a database round trip either, so the chrome here is
 * now drawn straight from the public CSS classes, the same way `error.tsx`
 * already has to (it is a client component and cannot reach for an async
 * server component at all — see its own comment). The one visible cost: a
 * signed-in reader who hits a bad link now sees the signed-out header (a
 * plain "Sign in" link, not their account box).
 *
 * 9 October (F2-11, F2-25): the bar and footer are now `PublicChrome`, the
 * same pieces `PublicFrame` draws, so the menu no longer drifts (the copy here
 * had lost Downloads). Next sends this page as its bare error shell and draws
 * it in the browser, so the root layout's pre-paint theme script never runs
 * here; the bar's theme switch applies the reader's theme instead, before the
 * browser paints (`applyStoredTheme` in `@/lib/theme`). Still no session
 * read: the chrome is handed a course and nothing else.
 *
 * 1 November (Next.js 16): a 404 from a public page is drawn inside the
 * public layout, which has its own bar and footer, so it now comes from
 * `(public)/not-found.tsx`, which draws only the words. The words live in
 * `NotFoundBody`, shared by both files.
 */

import { NotFoundBody } from "@/components/public/NotFoundBody";
import { PublicChrome } from "@/components/public/PublicChrome";
import { firstCourse } from "@/lib/content/course";

export const metadata = { title: "Not found" };

export default function NotFound() {
  const course = firstCourse();
  return (
    <PublicChrome course={course}>
      <NotFoundBody course={course} />
    </PublicChrome>
  );
}
