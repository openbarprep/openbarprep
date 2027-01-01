/**
 * The two lines at the top of Today, as words.
 *
 * Here rather than in the page because a page module may only export the
 * handful of names Next knows about — and because these are the three things
 * on that screen with an edge case each, which is to say the three worth a
 * test of their own.
 */

import { daysBetween } from "@/lib/dates";

/**
 * `Tuesday · 16 September`, from the reader's own calendar date.
 *
 * UTC, and deliberately: `today` has ALREADY had the reader's zone applied to
 * it by `todayIn`, so it is a calendar date and not a moment. Formatting that
 * date's UTC noon in the zone a second time moves it — in Kiritimati (UTC+14)
 * it prints tomorrow's weekday — which is the same double-application
 * `dates.ts` exists to prevent.
 */
export function weekday(today: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    })
      .format(new Date(`${today}T12:00:00.000Z`))
      // `en-GB` gives "Tuesday 16 September"; some runtimes put a comma in.
      .replace(/^(\p{L}+),?\s/u, "$1 · ");
  } catch {
    return today;
  }
}

/** `16 September` — the short form the two out-of-plan greetings use. */
export function dayMonth(date: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    }).format(new Date(`${date}T12:00:00.000Z`));
  } catch {
    return date;
  }
}

/** `MPRE in 52 days`, or why there is no number to print. */
export function countdownLine(
  label: string,
  today: string,
  examDate: string | null,
): string {
  if (!examDate) return "no exam date set";
  const days = daysBetween(today, examDate);
  if (days < 0) return "exam date has passed";
  if (days === 0) return `${label} today`;
  return `${label} in ${days} ${days === 1 ? "day" : "days"}`;
}
