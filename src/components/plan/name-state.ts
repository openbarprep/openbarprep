/**
 * What the display-name action hands back to its form.
 *
 * The same pair `form-state.ts` uses for the plan, and a separate file for
 * the same reason it is a separate form: the checker answers with a short tag
 * for the logs (`name`, `long`, `save`), and a tag is not a sentence. Every
 * sentence a reader can be shown is here.
 */

export type DisplayNameFormState = { error?: string; saved?: true };

export const NAME_MESSAGES = {
  name: "A name needs at least one letter or number.",
  long: "Keep it under 40 characters.",
  save: "The name did not save. Try again.",
  signedOut: "You are signed out. Sign in again to save your name.",
} as const;

/** The message for a reason tag, with a plain fallback for the unexpected. */
export function nameMessage(reason: string | undefined): string {
  if (reason === "name") return NAME_MESSAGES.name;
  if (reason === "long") return NAME_MESSAGES.long;
  return NAME_MESSAGES.save;
}
