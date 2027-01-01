import Link from "next/link";
import { notFound } from "next/navigation";
import { currentUser } from "@/lib/supabase/server";
import { signOut } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/Button";
import { DisplayNameForm } from "@/components/plan/DisplayNameForm";
import { DeleteAccountForm } from "@/components/plan/DeleteAccountForm";
import { EnrollmentForm } from "@/components/plan/EnrollmentForm";
import { planChoices } from "@/components/plan/choices";
import { listCourses } from "@/lib/content/course";
import { getPlans } from "@/lib/content/plans";
import { t } from "@/lib/messages";
import {
  deleteAccountAction,
  saveDisplayNameAction,
  saveEnrollmentAction,
} from "../actions";
import { readDisplayName, readEnrollment } from "../enrollment-read";

export const metadata = { title: "Settings", description: t("door.settings") };

/** It reads the signed-in reader's plan, so it is never static. */
export const dynamic = "force-dynamic";

export default async function Settings({
  params,
}: {
  params: Promise<{ course: string }>;
}) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();

  const user = await currentUser();
  const [enrolled, displayName] = await Promise.all([
    readEnrollment(course),
    readDisplayName(),
  ]);

  return (
    <div className="max-w-[var(--read)]">
      <p className="label">Settings</p>
      {/* 800, not the browser's 700: corrections and downloads both set
          their 42px heading at 800, and Settings sat a weight lighter than
          the pages either side of it in the same chrome. */}
      <h1 className="mt-3 text-42 font-extrabold">Settings</h1>
      <section className="mt-10 border-t border-g200 pt-6">
        <p className="label">Account</p>
        <p className="mt-3">{user?.email ?? "Not signed in"}</p>
        {/* F3-15: the new-password page already asks for the current
            password on an ordinary session, so this is a link, not a second
            form. Changing the email waits: it sends a link of the old kind. */}
        {user && (
          <p className="mt-3">
            <Link
              href="/reset/update"
              className="underline decoration-g400 underline-offset-2 hover:decoration-ink"
            >
              Change password
            </Link>
          </p>
        )}
        {/* The name is the reader's own: it is what the header's initials are
            taken from, and it is not printed anywhere anyone else can see. */}
        {user && (
          <div className="mt-8">
            <DisplayNameForm name={displayName} action={saveDisplayNameAction} />
          </div>
        )}
        {/* Far enough below the name's own Save that the two buttons do not
            read as one pair. */}
        <form action={signOut} className="mt-12">
          <Button variant="quiet" type="submit">
            Sign out
          </Button>
        </form>
      </section>
      <section className="mt-10 border-t border-g200 pt-6">
        <p className="label">Exam date and plan</p>
        {/* The same form the first day used. Changing the plan here is
            answering the same question again, so it is the same two
            controls — with the one sentence that says what changing the
            plan costs, which on the way in there was nothing to say. */}
        {/* A form pre-filled with nothing would read as "you have chosen
            nothing", and saving it would write that blank over a real plan.
            So when the read failed, there is no form. */}
        {enrolled.known ? (
          <div className="mt-8">
            <EnrollmentForm
              course={course}
              plans={planChoices(getPlans(course))}
              examDate={enrolled.enrollment?.examDate ?? null}
              plan={enrolled.enrollment?.plan ?? null}
              planStart={enrolled.enrollment?.planStart ?? null}
              // P13 (pre-beta audit): the name form's button sits above this
              // one and used to read "Save" too — both named what they save.
              submit="Save plan"
              action={saveEnrollmentAction}
              note={t("plan.changeNote")}
            />
          </div>
        ) : (
          <p className="mt-3 text-g600">
            Your plan could not be read just now. Try again in a moment.
          </p>
        )}
      </section>
      <section className="mt-10 border-t border-g200 pt-6">
        <p className="label">Appearance</p>
        <p className="mt-3 text-g600">
          Light and dark switch in the header; the choice is remembered on this device.
        </p>
      </section>
      <section className="mt-10 border-t border-g200 pt-6">
        <p className="label">The course</p>
        {/* Public, and deliberately: what we got wrong is not a thing to keep
            behind an account. The link is in the site footer too. */}
        <p className="mt-3">
          <Link href="/corrections" className="underline decoration-g400 underline-offset-2 hover:decoration-ink">
            Corrections we have published
          </Link>
        </p>
      </section>
      {user && (
        <section className="mt-10 border-t border-g200 pt-6">
          <p className="label">Delete account</p>
          <div className="mt-8">
            <DeleteAccountForm action={deleteAccountAction} />
          </div>
        </section>
      )}
    </div>
  );
}
