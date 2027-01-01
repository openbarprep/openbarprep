import Link from "next/link";
import type { PublicCourse } from "./PublicChrome";

/**
 * The words of the 404 page, without the bar and footer around them.
 *
 * Two files draw it (1 Nov 2026, Next.js 16): `src/app/not-found.tsx` puts
 * the public bar and footer around it, for a URL that matches nothing and for
 * a study page that does not exist; `src/app/(public)/not-found.tsx` does
 * not, because under Next.js 16 a 404 from a public page (a one-word URL such
 * as `/this-page-is-not-here`, which the course page answers) is drawn inside
 * the public layout, which already has them. Before, that page showed two
 * bars and two footers.
 */
export function NotFoundBody({ course }: { course: PublicCourse }) {
  return (
    <div className="pubprose">
      <p className="label">404</p>
      <h1 className="pubh1 pubh1-sm">This page does not exist.</h1>
      <div className="pubacts">
        <Link href="/" className="pubbtn">
          Back to the home page
        </Link>
        {course ? (
          <Link href={`/${course.id}`} className="pubbtn pubbtn-quiet">
            Go to the course
          </Link>
        ) : null}
      </div>
    </div>
  );
}
