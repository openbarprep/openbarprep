"use client";

import { useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { requestReset } from "../actions";
import type { AuthFormState } from "../form-state";
import { Field } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { t } from "@/lib/messages";
import { withNext } from "@/lib/safe-next";
import { TURNSTILE_ACTIONS } from "@/lib/turnstile-keys";
import { RobotCheck } from "../RobotCheck";

/**
 * Ask for a reset link. "On its way" shows only when Supabase took the
 * request (F3-07); out of reach, over the email limit, a refused address
 * and any other refusal each get a sentence that does not say it was sent
 * (`requestReset`). After a send the form stays, address filled in, so "send a new
 * one below" has something below. The device sentence is shown from the
 * start: a reset link still opens only in the browser that asked.
 */
export function ResetForm() {
  const [state, action, pending] = useActionState(
    requestReset,
    {} as AuthFormState,
  );
  const formError = state.error && !state.field ? state.error : undefined;
  // Carried from the sign-in page's "Forgot the password?" link, and handed
  // back on "Back to sign in", so the round trip ends where it began (F3-18).
  const next = useSearchParams().get("next") ?? "";
  return (
    <div className="mt-6 flex flex-col gap-7">
      <h1 className="authh1">{t("auth.reset.title")}</h1>
      {state.done && (
        <p role="status" className="text-17 text-g700">
          {t("auth.reset.sent")}
        </p>
      )}
      <p className="text-13 text-g600">{t("auth.reset.device")}</p>
      <form action={action} className="flex flex-col gap-7">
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
          defaultValue={state.email}
          required
          error={state.field === "email" ? state.error : undefined}
        />
        <RobotCheck action={TURNSTILE_ACTIONS.reset} resetKey={state} />
        <Button type="submit" disabled={pending}>
          {pending
            ? t("auth.reset.pending")
            : t(state.done ? "auth.reset.again" : "auth.reset.submit")}
        </Button>
      </form>
      <p className="text-13 text-g600">
        <Link href={withNext("/sign-in", next)} className="tap underline">
          {t("auth.reset.back")}
        </Link>
      </p>
    </div>
  );
}
