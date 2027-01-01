"use client";

/**
 * The client error boundary Next mounts around a page that threw while
 * rendering. It has to be a client component, which means it cannot reach
 * for `PublicFrame` (an async server component), so the styling here is
 * drawn straight from the same public classes rather than the frame itself.
 * Same tone as `not-found.tsx`: one sentence, and a way out.
 *
 * 9 October (F2-22): it was a bare column, with no bar and no footer, unlike
 * the 404. It now draws the same `PublicChrome` the 404 does; the course for
 * the menu comes from the root layout (`SiteCourse.tsx`), since a client
 * component cannot read the course folders.
 */

import { useEffect } from "react";
import Link from "next/link";
import { PublicChrome } from "@/components/public/PublicChrome";
import { useSiteCourse } from "@/components/public/SiteCourse";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // The reader sees one sentence; the console gets the thing that actually
  // broke, the same as any other uncaught error would print.
  useEffect(() => {
    console.error(error);
  }, [error]);

  const course = useSiteCourse();

  return (
    <PublicChrome course={course}>
      <div className="pubprose">
        <p className="label">Error</p>
        <h1 className="pubh1 pubh1-sm">Something went wrong.</h1>
        <div className="pubacts">
          <button type="button" className="pubbtn" onClick={() => reset()}>
            Try again
          </button>
          <Link href="/" className="pubbtn pubbtn-quiet">
            Back to the home page
          </Link>
        </div>
      </div>
    </PublicChrome>
  );
}
