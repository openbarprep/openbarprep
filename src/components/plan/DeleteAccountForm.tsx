"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { type DeleteAccountFormState } from "./delete-state";

/**
 * Two fields and a button: the reader's password, then the word, and the
 * account is gone.
 *
 * The same grammar as `DisplayNameForm` — a real server action, posted as
 * `FormData`, so it works whether or not this file has finished loading —
 * with the field's own message tied to it by `Field` rather than floated
 * above the button. `quiet`, not `primary`: this is the one button on the
 * page that should not read as an invitation.
 */
export function DeleteAccountForm({
  action,
}: {
  action: (
    state: DeleteAccountFormState,
    fd: FormData,
  ) => Promise<DeleteAccountFormState>;
}) {
  const [state, submitForm, pending] = useActionState(action, {});

  return (
    // Labelled for the same reason `DisplayNameForm` is: Settings carries more
    // than one form now, and a screen reader's list of them needs a name for
    // each.
    <form action={submitForm} className="planform" aria-label="Delete account">
      {/* P13 (pre-beta audit): what this destroys, read before the field
          that confirms destroying it, not after. */}
      <p className="plannote">
        This removes your account, your email address, and every answer,
        rating, exam and plan you have saved. It cannot be undone.
      </p>

      {/* F5-06 (October audit): an open session alone is not enough to
          delete; the reader proves it is them. */}
      <Field
        id="password"
        type="password"
        label="Your password"
        autoComplete="current-password"
        error={state.field === "password" ? state.error : undefined}
      />

      <Field
        id="confirm"
        label="Type delete to confirm"
        autoComplete="off"
        error={state.field === "password" ? undefined : state.error}
      />

      <div className="planact">
        <Button type="submit" variant="quiet" disabled={pending}>
          {pending ? "Deleting" : "Delete my account"}
        </Button>
      </div>
    </form>
  );
}
