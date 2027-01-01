/**
 * The first screen behind a new account: when is the exam, and how much time
 * is there. Two questions, one form, and then the reader is on Today.
 *
 * Signed-in only — there is nowhere to save a plan otherwise — and the
 * middleware is what enforces that, the same way it does for Today.
 *
 * A reader who already has a plan is not sent away. This is also the screen
 * the Settings form is, and coming back to it to move the date or change the
 * plan is a thing to do, not a wrong turn.
 */

import { notFound } from "next/navigation";
import { EnrollmentForm } from "@/components/plan/EnrollmentForm";
import { planChoices } from "@/components/plan/choices";
import { listCourses } from "@/lib/content/course";
import { getPlans } from "@/lib/content/plans";
import { t } from "@/lib/messages";
import { courseHref } from "@/lib/nav";
import { saveEnrollmentAction } from "../actions";
import { readEnrollment } from "../enrollment-read";

export const metadata = { title: "Start", description: t("door.start") };

/** It reads the signed-in reader's plan, so it is never static. */
export const dynamic = "force-dynamic";

export default async function StartPage({
  params,
}: {
  params: Promise<{ course: string }>;
}) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();

  const enrolled = await readEnrollment(course);

  // A form pre-filled with nothing, on a screen whose job is to show what was
  // chosen, reads as "you have chosen nothing" — and saving it would write
  // that blank over a real plan. So when the read failed, there is no form.
  if (!enrolled.known)
    return (
      <div className="max-w-[var(--read)]">
        <p className="label">Start</p>
        <h1 className="planh1 mt-3">When is your exam?</h1>
        <p className="mt-6 text-g600">
          Your plan could not be read just now. Try again in a moment.
        </p>
      </div>
    );

  return (
    <div className="max-w-[var(--read)]">
      <p className="label">Start</p>
      <h1 className="planh1 mt-3">When is your exam?</h1>
      <div className="mt-8">
        <EnrollmentForm
          course={course}
          plans={planChoices(getPlans(course))}
          examDate={enrolled.enrollment?.examDate ?? null}
          plan={enrolled.enrollment?.plan ?? null}
          planStart={enrolled.enrollment?.planStart ?? null}
          submit="Start the plan"
          action={saveEnrollmentAction}
          next={courseHref(course, "today")}
          // Only for a reader who has a plan already: on the first day there
          // is nothing to clear and nothing to warn about.
          note={enrolled.enrollment?.plan ? t("plan.changeNote") : undefined}
        />
      </div>
    </div>
  );
}
