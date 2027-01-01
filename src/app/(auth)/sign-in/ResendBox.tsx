"use client";

import { useActionState } from "react";
import { requestReset, resendConfirmation } from "../actions";
import type { AuthFormState } from "../form-state";
import { Field } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { t } from "@/lib/messages";
import { TURNSTILE_ACTIONS } from "@/lib/turnstile-keys";
import { RobotCheck } from "../RobotCheck";

/**
 * "Send a new link" on the sign-in page, after an emailed link failed (F3-02,
 * F3-04): a new confirmation link for a sign-up link, a new reset link for a
 * reset link. Its own form, below the sign-in form, since forms cannot nest.
 * The field has its own label so it is never confused with sign-in's
 * "Email"; it still posts as `email`, which both actions read.
 */
export function ResendBox({ kind, next }: { kind: "signup" | "reset"; next: string }) {
  const [state, action, pending] = useActionState(
    kind === "reset" ? requestReset : resendConfirmation,
    {} as AuthFormState,
  );
  const sentMessage = state.done
    ? t("auth.reset.sent")
    : state.resent
      ? t("auth.signUp.resent")
      : undefined;
  const formError = state.error && !state.field ? state.error : undefined;
  return (
    <section
      aria-labelledby="resend-title"
      className="flex flex-col gap-7 border-t border-g300 pt-7"
    >
      <h2 id="resend-title" className="label">
        {t(kind === "reset" ? "auth.resend.titleReset" : "auth.resend.titleSignup")}
      </h2>
      {sentMessage && (
        <p role="status" className="text-17 text-g700">
          {sentMessage}
        </p>
      )}
      {kind === "reset" && <p className="text-13 text-g600">{t("auth.reset.device")}</p>}
      <form action={action} className="flex flex-col gap-7">
        {/* Where the reader was headed, baked into the new sign-up link the
            same way sign-up bakes it in. The reset action ignores it. */}
        <input type="hidden" name="next" value={next} />
        {formError && (
          <p role="alert" className="font-mono text-12 text-sig-deep">
            {formError}
          </p>
        )}
        <Field
          id="resend-email"
          name="email"
          label={t("auth.resend.label")}
          type="email"
          autoComplete="email"
          defaultValue={state.email}
          required
          error={state.field === "email" ? state.error : undefined}
        />
        {/* The action names the form, so a token solved here cannot be
            spent on the other kind of link. */}
        <RobotCheck
          action={kind === "reset" ? TURNSTILE_ACTIONS.reset : TURNSTILE_ACTIONS.resend}
          resetKey={state}
        />
        <Button type="submit" variant="quiet" disabled={pending}>
          {pending ? t("auth.resend.pending") : t("auth.resend.submit")}
        </Button>
      </form>
    </section>
  );
}
