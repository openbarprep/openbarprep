"use client";

import { useEffect, useRef } from "react";

/**
 * A mark at the end of a section's reading: the one line that says the
 * section was read.
 *
 * A reader is never asked to tick a section off. Reaching the end is the
 * evidence (F3-14 in the October audit): the page puts this right after the
 * reading, and when it comes into view the section is posted, once. It used
 * to post on open, so a reader who opened a section for five seconds to
 * check one rule had it counted as read, and "Chapters read" and the
 * readiness line overstated the work. A short section whose end is already
 * on screen when it opens is read on open, which is right: the whole of it
 * is in front of the reader.
 *
 * The answer is deliberately ignored — a failed write is worth nothing on a
 * reader's screen. `markRead` inserts ON CONFLICT DO NOTHING, so a reopened
 * section, a refresh, and React's own double effect in development are all
 * the same one row.
 *
 * With no `IntersectionObserver` (a very old browser) it posts on open, as it
 * always did, rather than never.
 *
 * The action arrives as a prop rather than an import for the same reason it
 * does in `InlineQuestions`: the action's module reaches the database client,
 * and nothing that reaches the database client should be reachable from a
 * client component's import graph.
 */

/**
 * The observer's root, stretched 100000px above the screen and not at all
 * below it: everything above the bottom edge of the screen is "reached".
 * Exported for the unit test.
 */
export const REACHED_MARGIN = "100000px 0px 0px 0px";

export type MarkReadFn = (input: {
  course: string;
  chapter: number;
  section: string;
}) => Promise<{ ok: boolean }>;

export function ReadBeacon({
  course,
  chapter,
  section,
  onMark,
}: {
  course: string;
  chapter: number;
  section: string;
  onMark: MarkReadFn;
}) {
  // Which section this has already posted. Next.js keeps the component
  // mounted across a soft navigation between two sections, so the guard is
  // the section's own name rather than a plain "have I run yet".
  const marked = useRef<string | null>(null);
  const end = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const here = `${course}/${chapter}/${section}`;
    if (marked.current === here) return;
    const post = () => {
      if (marked.current === here) return;
      marked.current = here;
      // Fire and forget, and swallow a rejection: an unhandled one would show
      // up in the console of a page that is working perfectly well.
      void onMark({ course, chapter, section }).catch(() => {});
    };
    const el = end.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      post();
      return;
    }
    // Reached means on screen OR already above it. A reader who presses End,
    // or flings a phone hard, carries the mark from below the screen to above
    // it between two frames, so it is never on screen when the browser looks;
    // that reader has still reached the end (the questions sit below it). The
    // root is stretched far upward (`rootMargin`), so a mark anywhere above
    // the bottom of the screen counts as in view, and the jump from below to
    // above is a change the observer reports. The `top < 0` test is the same
    // rule read off the entry, for a browser that ignores the margin.
    const seen = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting || e.boundingClientRect.top < 0)) {
          seen.disconnect();
          post();
        }
      },
      { rootMargin: REACHED_MARGIN },
    );
    seen.observe(el);
    return () => seen.disconnect();
  }, [course, chapter, section, onMark]);

  // A 1px-high mark (`.read-end` in section.css), hidden from screen readers:
  // it is a place on the page, not content.
  return <span ref={end} className="read-end" aria-hidden="true" data-read-end="" />;
}
