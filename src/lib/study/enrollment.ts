/**
 * What a reader signed up to, and which day of it they are on.
 *
 * Two decisions live here and nowhere else.
 *
 * The first is when a plan's day 1 is. It is the day the plan was *chosen*,
 * not the day the account was made and not counted backwards from the exam:
 * a reader who picks the 7-day plan on Tuesday is on day 1 on Tuesday. Which
 * means changing the plan restarts the count, and changing only the exam date
 * must not — moving the exam is not starting over, and a reader who nudges
 * their date should not find themselves back on day 1 with four days of work
 * silently unticked.
 *
 * The second is that the count is calendar arithmetic on `YYYY-MM-DD`
 * strings, done in `dates.ts`, never on a clock. `today` is always passed in,
 * so nothing here reads `Date.now()` and no test has to mock one.
 */

import { daysBetween } from "@/lib/dates";
import type { Plan, PlanId } from "@/lib/content/plans";
import type { Enrollment, StudyRepo } from "./repo";

export type { Enrollment };

/** Where a reader stands in their plan today. */
export type PlanPosition = {
  /** The day they are on, 1-based. `0` before the plan starts. */
  day: number;
  /** How many days the plan has. `0` for self-paced. */
  of: number;
  state: "before" | "on" | "after" | "self-paced";
};

/** What the form hands in: the two choices, and the day it was made. */
export type EnrollmentInput = {
  examDate: string | null;
  plan: PlanId;
  /** Today, in the reader's zone, as the server worked it out. */
  today: string;
};

/** This reader's choice for this course, or null before they made one. */
export function getEnrollment(
  repo: StudyRepo,
  userId: string,
  course: string,
): Promise<Enrollment | null> {
  return repo.getEnrollment(userId, course);
}

/**
 * Save the choice.
 *
 * `planStart` is today when the plan is new or different, and otherwise the
 * start already on file — so the onboarding form doubles as the "change my
 * exam date" form without costing the reader their place. A `planStart` of
 * null with a plan already set cannot happen through this function, but a
 * row written before this existed could have one, and that is treated as
 * "no start yet" rather than left null forever.
 *
 * A plan that starts today starts clean: whatever this reader ticked the last
 * time they were on that plan is cleared (December audit, report 03, claim
 * 4), or a second go at the 14-day plan would open with day 1 already done.
 * Moving only the exam date clears nothing. The form says so before the save
 * (`plan.changeNote` in `messages.ts`).
 */
export async function setEnrollment(
  repo: StudyRepo,
  userId: string,
  course: string,
  input: EnrollmentInput,
): Promise<void> {
  const current = await repo.getEnrollment(userId, course);
  const samePlan =
    current !== null && current.plan === input.plan && current.planStart !== null;
  if (samePlan)
    await repo.upsertEnrollment(userId, course, {
      examDate: input.examDate,
      plan: input.plan,
      planStart: current.planStart,
    });
  else
    await repo.startPlan(userId, course, {
      examDate: input.examDate,
      plan: input.plan,
      planStart: input.today,
    });
}

/**
 * Which day of the plan today is.
 *
 * Self-paced has no days at all, and says so rather than pretending to be on
 * day 1 of nothing. Before the start there is no day yet. Past the end the
 * day is held at the last one, because "day 9 of 7" is not a thing a page can
 * print — the state is what says the plan has run out, and the Today page
 * shows the last day's work with a line saying the plan is done.
 */
export function planDay(
  enrollment: Enrollment | null,
  plan: Plan,
  today: string,
): PlanPosition {
  const of = plan.days.length;
  if (plan.id === "self-paced" || of === 0)
    return { day: 0, of: 0, state: "self-paced" };

  const start = enrollment?.planStart ?? null;
  if (start === null) return { day: 0, of, state: "before" };

  const day = daysBetween(start, today) + 1;
  if (day < 1) return { day: 0, of, state: "before" };
  if (day > of) return { day: of, of, state: "after" };
  return { day, of, state: "on" };
}
