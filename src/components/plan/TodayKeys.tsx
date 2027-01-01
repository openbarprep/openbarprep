"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * The two keys Today prints: S starts the first thing that is not done, M
 * opens the misses.
 *
 * A component that renders nothing and only listens. It is the same posture
 * the question card's number keys take, including the one rule that matters:
 * a letter typed into a field is a letter, not a shortcut, so anything with a
 * cursor in it keeps its own keystrokes. Modified keys are the browser's
 * (⌘S is Save), and those are left alone too.
 */
export function TodayKeys({
  startHref,
  missesHref,
}: {
  /** Where S goes, or null when every row is done. */
  startHref: string | null;
  missesHref: string;
}) {
  const router = useRouter();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // Shift too: `S` and `s` are one key to a reader, but a shifted letter
      // is on its way somewhere else often enough — a browser shortcut, a
      // capital being typed — that it is not ours to take.
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        el?.isContentEditable
      )
        return;
      const key = e.key.toLowerCase();
      if (key === "s" && startHref) {
        e.preventDefault();
        router.push(startHref);
      } else if (key === "m") {
        e.preventDefault();
        router.push(missesHref);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, startHref, missesHref]);

  return null;
}
