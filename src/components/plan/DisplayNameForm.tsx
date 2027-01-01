"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { DISPLAY_NAME_MAX } from "@/lib/study/validate";
import { type DisplayNameFormState } from "./name-state";

/**
 * One field and a button: what the reader would like to be called.
 *
 * The same grammar as the plan form — a real server action, posted as
 * `FormData`, so the name saves whether or not this file has finished
 * loading — with the message on the field itself rather than above the
 * button. There is only one field here, so the message belongs to it, and
 * `Field` already ties the two together for a screen reader.
 *
 * `maxLength` is the browser's copy of the checker's limit, not a substitute
 * for it: a post that arrives with forty-one characters in it is refused on
 * the server, which is the only place that decides.
 */
export function DisplayNameForm({
  name,
  action,
}: {
  /** What is on file, or null for a reader who has not saved one. */
  name: string | null;
  action: (
    state: DisplayNameFormState,
    fd: FormData,
  ) => Promise<DisplayNameFormState>;
}) {
  const [state, submitForm, pending] = useActionState(action, {});

  return (
    // Labelled: Settings carries two forms and each has a button reading
    // "Save", and without this a screen reader's list of them is two words
    // with nothing to tell them apart.
    <form action={submitForm} className="planform" aria-label="Display name">
      <Field
        id="displayName"
        label="Display name"
        defaultValue={name ?? ""}
        maxLength={DISPLAY_NAME_MAX}
        autoComplete="name"
        autoCapitalize="words"
        spellCheck={false}
        error={state.error}
      />

      <p className="plannote">
        Your initials from this name show in the header. Nobody else sees it.
      </p>

      <div className="planact">
        {/* P13 (pre-beta audit): Settings carries two Save buttons and they
            read identically. This one names what it saves, and is the
            outline of the two: the plan is what Settings is for. */}
        <Button type="submit" variant="quiet" disabled={pending}>
          {pending ? "Saving" : "Save name"}
        </Button>
        {state.saved && !state.error && (
          <p role="status" className="plansaved">
            Saved.
          </p>
        )}
      </div>
    </form>
  );
}
