"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { updatePassword } from "../../actions";
import type { AuthFormState } from "../../form-state";
import { Field } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { t } from "@/lib/messages";

/** `askCurrent`: the session did not come from the reset email, so the old password is needed too. */
export function ResetUpdateForm({ askCurrent = false }: { askCurrent?: boolean }) {
  const [state, action, pending] = useActionState(
    updatePassword,
    {} as AuthFormState,
  );
  // Once a save has asked for the current password, the box stays, even if
  // the next answer is about the new password instead. (Setting state while
  // rendering is React's pattern for following a changed value.)
  const [needCurrent, setNeedCurrent] = useState(askCurrent);
  if (state.field === "current" && !needCurrent) setNeedCurrent(true);
  // An expired link belongs to the form, not to the password field.
  const formError = state.error && !state.field ? state.error : undefined;
  return (
    <form action={action} className="mt-6 flex flex-col gap-7">
      <h1 className="authh1">{t("auth.update.title")}</h1>
      {formError && (
        <p role="alert" className="font-mono text-12 text-sig-deep">
          {formError}
        </p>
      )}
      {/* Also when a save asked for it: the page decided on load, and the
          30 minutes may have run out since. */}
      {(needCurrent || state.field === "current") && (
        <div className="flex flex-col gap-2">
          <Field
            id="current"
            label={t("auth.update.currentLabel")}
            type="password"
            autoComplete="current-password"
            required
            error={state.field === "current" ? state.error : undefined}
          />
          <p className="text-13 text-g600">
            {t("auth.update.currentNote")}{" "}
            <Link href="/reset" className="underline">
              {t("auth.update.currentLink")}
            </Link>
          </p>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Field
          id="password"
          label={t("auth.update.label")}
          type="password"
          autoComplete="new-password"
          minLength={10}
          required
          error={state.field === "password" ? state.error : undefined}
        />
        <p className="text-13 text-g600">{t("auth.passwordHint")}</p>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? t("auth.update.pending") : t("auth.update.submit")}
      </Button>
    </form>
  );
}
