/**
 * robots.txt, generated rather than a static file, so the disallow list is
 * always the same list the sitemap works from.
 *
 * The site address comes from `NEXT_PUBLIC_SITE_URL`, the same env var and
 * the same fallback the auth actions already use, so a dev server with
 * nothing set still prints a real file rather than throwing.
 */

import type { MetadataRoute } from "next";
import { listCourses } from "@/lib/content/course";

function site(): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
}

/**
 * Everything behind a login, plus the auth, api and file routes under it.
 * `/api` covers the health address, `/api/health`, which is for the uptime
 * checker and no one else (`tests/api/health.test.ts` holds that).
 * `start`, `today`, `progress` and `settings` are the screens under the
 * course that need an account, and `exams/` is every paper and its results.
 *
 * `exams/` with its closing slash, on purpose: the list of papers,
 * `/mpre/exams`, is a public page (the middleware protects below it, not it:
 * `src/lib/supabase/middleware.ts`), so it may be found and it is in the
 * sitemap. `Disallow: /mpre/exams` without the slash kept it out along with
 * the papers (December audit, report 03).
 */
function disallowed(): string[] {
  const needAccount = ["start", "today", "exams/", "progress", "settings"];
  const perCourse = listCourses().flatMap((course) =>
    needAccount.map((path) => `/${course}/${path}`),
  );
  return [...perCourse, "/sign-in", "/sign-up", "/reset", "/auth", "/api", "/files"];
}

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: disallowed(),
    },
    sitemap: `${site()}/sitemap.xml`,
  };
}
