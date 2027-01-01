"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { signIn } from "../actions";
import type { AuthFormState } from "../form-state";
import { Field } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { t } from "@/lib/messages";
import { withNext } from "@/lib/safe-next";
import { ResendBox } from "./ResendBox";

export function SignInForm() {
  const [state, action, pending] = useActionState(signIn, {} as AuthFormState);
  const params = useSearchParams();
  const next = params.get("next") ?? "";
  // A dead emailed link lands here as `?error=link`, with `kind` saying
  // which: `/auth/callback` and `/auth/confirm` know whether it was headed
  // for the new-password page. Each kind gets its own sentence and its own
  // "send a new link" box (F3-02, F3-04). A bare `?error=link` (an old
  // bookmark, a link from before Stage 3) keeps the old catch-all sentence.
  // `?error=unavailable` is Supabase out of reach (F3-07). `?resend=signup`
  // is the box alone, for "send the link again" on the confirm page.
  const error = params.get("error");
  const kind = params.get("kind");
  const linkKind =
    error === "link" && (kind === "signup" || kind === "reset") ? kind : undefined;
  const pageError =
    error === "unavailable"
      ? t("auth.error.unavailable")
      : linkKind === "reset"
        ? t("auth.error.linkReset")
        : linkKind === "signup"
          ? t("auth.error.linkSignup")
          : error === "link"
            ? t("auth.error.link")
            : undefined;
  const resendKind =
    linkKind ??
    (params.get("resend") === "signup" || state.unconfirmed ? "signup" : undefined);
  // The refusal belongs to neither field: it is the pair that is wrong.
  const formError = state.error && !state.field ? state.error : pageError;
  return (
    <div className="mt-6 flex flex-col gap-10">
      <form action={action} className="flex flex-col gap-7">
        <h1 className="authh1">{t("auth.signIn.title")}</h1>
        {/* Only when a `next` sent this reader here (an account-only tab
            bounced them) — a visitor who came to sign in on their own already
            knows why they are on this page. */}
        {/* Not after a dead link: there `next` only rides along for the new
            link, and the page already says what happened. */}
        {next && !pageError && !resendKind && (
          <p className="corr-lead mt-0">{t("auth.signIn.why")}</p>
        )}
        <input type="hidden" name="next" value={next} />
        {formError && (
          <p role="alert" className="font-mono text-12 text-sig-deep">
            {formError}
          </p>
        )}
        <Field
          id="email"
          label={t("auth.email")}
          type="email"
          autoComplete="email"
          required
          error={state.field === "email" ? state.error : undefined}
        />
        <Field
          id="password"
          label={t("auth.password")}
          type="password"
          autoComplete="current-password"
          required
          error={state.field === "password" ? state.error : undefined}
        />
        <Button type="submit" disabled={pending}>
          {pending ? t("auth.signIn.pending") : t("auth.signIn.title")}
        </Button>
        {/* Two lines, not one with a dot between: they were 16px tall and
            side by side under a thumb (December audit, report 07, item 6).
            Both links keep `next`, so a reader who goes off to reset or to
            sign up still comes back to the page they started from (F3-18). */}
        <div className="flex flex-col gap-2 text-13 text-g600 max-lg:gap-6">
          <p>
            <Link href={withNext("/reset", next)} className="tap underline">
              {t("auth.signIn.forgot")}
            </Link>
          </p>
          <p>
            {t("auth.signIn.noAccount")}{" "}
            <Link href={withNext("/sign-up", next)} className="tap underline">
              {t("auth.signIn.createOne")}
            </Link>
          </p>
        </div>
      </form>
      {resendKind && <ResendBox kind={resendKind} next={next} />}
    </div>
  );
}
