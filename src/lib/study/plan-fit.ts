/**
 * Does a plan end before the exam? (F3-12 in the October audit.)
 *
 * One rule, shared by the plan form (which greys out the plans that do not
 * fit) and the server (which refuses them whatever the form says). Pure date
 * arithmetic on `YYYY-MM-DD` strings, so it is safe on either side of the
 * wire and needs no clock.
 *
 * The schedules sit the last practice exam two days before the test and fill
 * the final day with review, so a plan's last day must fall BEFORE the exam
 * day: a 7-day plan started on the 1st fits an exam on the 8th, not the 7th.
 */

import { addDays } from "@/lib/dates";

/** The day a plan of `days` days started on `start` ends on. */
export function planEnd(start: string, days: number): string {
  return addDays(start, days - 1);
}

/**
 * True when the plan's last day is before the exam, and always true when
 * there is no exam date or no clock (self-paced has no days).
 */
export function planFits(days: number, start: string, examDate: string | null): boolean {
  if (!examDate || days <= 0) return true;
  return planEnd(start, days) < examDate;
}

/**
 * The plan to pick for a reader who has typed a date: the longest timed plan
 * that fits, or the one with no clock when none does. `fits` is the caller's
 * answer per plan, so the start day each plan counts from stays the caller's.
 */
export function longestFitting<T extends { id: string; days: number }>(
  plans: T[],
  fits: (plan: T) => boolean,
): T | null {
  const timed = plans.filter((p) => p.days > 0 && fits(p));
  if (timed.length) return timed.reduce((a, b) => (b.days > a.days ? b : a));
  return plans.find((p) => p.days <= 0) ?? null;
}
