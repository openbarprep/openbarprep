import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { cameFromResetEmail } from "@/lib/supabase/recent-recovery";
import { isUnavailable } from "@/lib/supabase/auth-errors";
import { ResetUpdateForm } from "./ResetUpdateForm";
import { t } from "@/lib/messages";

export const metadata = { title: t("auth.update.title"), description: t("meta.resetUpdate") };

/**
 * Build rule: this page's dynamic inputs are the session's user and its
 * claims (`cameFromResetEmail`). With no
 * Supabase keys configured it redirects without touching cookies. Next
 * then sees a component that reads nothing per-request, prerenders it, and
 * bakes the signed-out branch — a permanent 307 to /reset — into a static
 * page that the real, keyed deployment would keep serving. `force-dynamic`
 * makes the check happen on every request instead.
 */
export const dynamic = "force-dynamic";

/**
 * The way onto this page is the emailed link, which leaves a session behind
 * at `/auth/callback`. Without one there is nothing to change the password
 * of, so anyone arriving cold is sent back to ask for a new link rather than
 * shown a form that can only fail.
 *
 * A session that did not come from the reset email (see `recent-recovery.ts`)
 * gets one more box, the current password; `updatePassword` makes the same
 * test, so the box is a courtesy, not the lock.
 */
/**
 * Supabase out of reach is not "no session" (Stage 3 check, finding 4): a
 * reader who came from Settings' "Change password" or from the reset email
 * would otherwise be sent to ask for a new link when nothing is wrong with
 * theirs. So the page says accounts are briefly unavailable instead, the
 * same sentence every other auth screen uses for it.
 */
export default async function UpdatePassword() {
  // With no keys configured there is no session to read, and the client
  // constructor throws rather than answering (see `currentUser`).
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
    redirect("/reset");
  const sb = await supabaseServer();
  const {
    data: { user },
    error,
  } = await sb.auth.getUser();
  if (!user) {
    if (isUnavailable(error))
      return (
        <div className="mt-6 flex flex-col gap-7">
          <h1 className="authh1">{t("auth.update.title")}</h1>
          <p role="alert" className="font-mono text-12 text-sig-deep">
            {t("auth.error.unavailable")}
          </p>
        </div>
      );
    redirect("/reset");
  }
  const askCurrent = !(await cameFromResetEmail(sb));
  return <ResetUpdateForm askCurrent={askCurrent} />;
}
