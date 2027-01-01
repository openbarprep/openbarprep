/**
 * The plan chooser's copy: the four lines a reader compares, built from the
 * course's own FACTS.
 *
 * Its own module rather than the form's, because the form is a client
 * component and this is called on the server — a page reads the plans off
 * disk and hands the lines down. Nothing here touches the disk itself, so it
 * is safe on either side of the boundary.
 */

import type { Plan } from "@/lib/content/plans";

/**
 * One plan as the form prints it: the mono name, and its single line. `days`
 * is how long it runs (0 for self-paced), which is what the form needs to
 * grey out a plan that ends after the exam (F3-12). Optional so a list built
 * by hand (a test) can leave it out; a plan with no `days` always fits.
 */
export type PlanChoice = { id: string; name: string; line: string; days?: number };

/** Self-paced has no clock to quote, so it says what it does instead. */
const SELF_PACED_LINE =
  "no clock; Today shows the next chapter, due cards and misses";

/**
 * The word in front of a plan's daily figure, where the copy has one.
 *
 * Only the 7-day plan hedges. That is the copy as it was written and it is
 * copy, not arithmetic: seven days is the plan whose average day nobody
 * actually has, so it is the one that says "about". Change the sentence here
 * and the test that pins the four lines will say so.
 */
const HEDGE: Record<string, string> = { "7-day": "about " };

/**
 * The four plans as lines a reader can compare.
 *
 * Every number here comes from the course's FACTS — the hours the plan costs
 * and the day it asks for — so the page and the book quote the same figures
 * and neither has its own copy of them.
 *
 * The manifest names a plan `7-day plan`; the row already sits under a
 * heading that says these are plans, so the word is dropped from the name and
 * the line reads as a line rather than as "7-day plan · …".
 */
export function planChoices(plans: Plan[]): PlanChoice[] {
  return plans.map((plan) => ({
    id: plan.id,
    name: plan.name.replace(/\s+plan$/i, ""),
    days: plan.days.length,
    line:
      plan.id === "self-paced"
        ? SELF_PACED_LINE
        : `${HEDGE[plan.id] ?? ""}${plan.perDay} a day · ${plan.hoursTotal} hours`,
  }));
}
