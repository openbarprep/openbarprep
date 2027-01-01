"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { resendConfirmation, signUp } from "../actions";
import type { AuthFormState } from "../form-state";
import { Field } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { t } from "@/lib/messages";
import { withNext } from "@/lib/safe-next";
import { TURNSTILE_ACTIONS } from "@/lib/turnstile-keys";
import { RobotCheck } from "../RobotCheck";

export function SignUpForm() {
  const [state, action, pending] = useActionState(signUp, {} as AuthFormState);
  const [again, resend, resending] = useActionState(
    resendConfirmation,
    {} as AuthFormState,
  );
  const next = useSearchParams().get("next") ?? "";
  // "Show the password" belongs to one try, not to the page. It remembers
  // the server's answer it was switched on under; a new answer (a refusal
  // comes back as a new `state`) is a new try, so the box is hidden again.
  // A plain true or false would go wrong there: React empties a form and
  // unticks its boxes when the action answers, while a true kept here would
  // leave the box showing what is typed next under a switch that looks off
  // (helpers that ran the form, 23 Dec 2026).
  const [shownFor, setShownFor] = useState(null as AuthFormState | null);
  const showPassword = shownFor === state;
  // What the provider refused belongs to the form, not to one field.
  const formError = state.error && !state.field ? state.error : undefined;
  return (
    <div className="mt-6 flex flex-col gap-7">
      {state.sent ? (
        // Confirm email is on, so there is no session yet to send the reader
        // anywhere with: the account exists but is waiting on the emailed
        // link, so the fields are gone rather than left on screen for a form
        // that has already done its job.
        <>
          <h1 className="authh1">{t("auth.signUp.sentTitle")}</h1>
          <p role="status" className="text-17 text-g700">
            {t("auth.signUp.sentTo")}{" "}
            <b className="break-words">{state.email}</b>
            {". "}
            {t("auth.signUp.sent")}
          </p>
          <p className="text-17 text-g700">{t("auth.signUp.sentExisting")}</p>
          <p className="text-13 text-g600">{t("auth.signUp.sentNote")}</p>
          {/* The address and destination ride back from the sign-up answer,
              so "send it again" needs no typing (F3-04). */}
          <form action={resend} className="flex flex-col gap-4">
            <input type="hidden" name="email" value={state.email ?? ""} />
            <input type="hidden" name="next" value={next} />
            {again.resent && (
              <p role="status" className="text-13 text-g700">
                {t("auth.signUp.resent")}
              </p>
            )}
            {again.error && (
              <p role="alert" className="font-mono text-12 text-sig-deep">
                {again.error}
              </p>
            )}
            {/* "Send it again" sends an email too, so it has its own check. */}
            <RobotCheck action={TURNSTILE_ACTIONS.resend} resetKey={again} />
            <Button type="submit" variant="quiet" disabled={resending}>
              {resending ? t("auth.signUp.resending") : t("auth.signUp.resend")}
            </Button>
          </form>
        </>
      ) : (
        <form action={action} className="flex flex-col gap-7">
          <h1 className="authh1">{t("auth.signUp.title")}</h1>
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
          {/* The rule is said before it is broken, and what was typed can be
              read back: one box, no second "type it again" (December audit,
              report 02 row 132; report 03 W4). The hint is tied to the box
              so a screen reader reads it with the field. */}
          <div className="flex flex-col gap-2">
            <Field
              id="password"
              label={t("auth.password")}
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              minLength={10}
              required
              hintId="password-hint"
              error={state.field === "password" ? state.error : undefined}
            />
            <p id="password-hint" className="text-13 text-g600">
              {t("auth.passwordHint")}
            </p>
            <label className="flex items-center gap-2 text-13 text-g600">
              {/* No `name`: the switch is never sent with the form. */}
              <input
                type="checkbox"
                checked={showPassword}
                onChange={(e) => setShownFor(e.target.checked ? state : null)}
              />
              {t("auth.showPassword")}
            </label>
          </div>
          <RobotCheck action={TURNSTILE_ACTIONS.signup} resetKey={state} />
          <Button type="submit" disabled={pending}>
            {pending ? t("auth.signUp.pending") : t("auth.signUp.submit")}
          </Button>
          <p className="text-13 text-g600">{t("auth.signUp.note")}</p>
          {/* What the account is agreed to, and where to read what it keeps
              (F5-18 in the October audit). Same small grey line and plain
              underlined links as "Already have one? Sign in" below. */}
          <p className="text-13 text-g600">
            {t("auth.signUp.agree")}{" "}
            <Link href="/terms" className="underline">
              {t("public.terms")}
            </Link>
            {". "}
            <Link href="/privacy" className="underline">
              {t("public.privacy")}
            </Link>{" "}
            {t("auth.signUp.privacyNote")}
          </p>
        </form>
      )}
      <p className="text-13 text-g600">
        {t("auth.signUp.haveOne")}{" "}
        {/* Keeps `next`: "Already have one?" from a question's prompt goes
            back to the question after signing in, not to Today (F3-18). */}
        <Link href={withNext("/sign-in", next)} className="tap underline">
          {t("auth.signIn.title")}
        </Link>
      </p>
    </div>
  );
}
