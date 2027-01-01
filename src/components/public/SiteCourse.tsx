"use client";

/**
 * The course the house bar names, for the one page that cannot look it up.
 *
 * `error.tsx` has to be a client component, so it cannot read the course
 * folders on disk the way `PublicFrame` and the 404 do. The root layout reads
 * them once and holds the answer here; the error page reads it back and draws
 * the same bar as every other house page (F2-22 in the October audit).
 */

import { createContext, useContext } from "react";
import type { PublicCourse } from "./PublicChrome";

const Ctx = createContext<PublicCourse>(null);

export function SiteCourseProvider({
  course,
  children,
}: {
  course: PublicCourse;
  children: React.ReactNode;
}) {
  return <Ctx.Provider value={course}>{children}</Ctx.Provider>;
}

export function useSiteCourse(): PublicCourse {
  return useContext(Ctx);
}
