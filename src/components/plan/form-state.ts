/**
 * What the enrollment action hands back to the form.
 *
 * One message, or nothing. There is no `field` the way the auth forms have
 * one: this form has two controls, the message that can belong to either of
 * them is about the whole choice, and it renders above the submit where the
 * reader's eye already is when they press it.
 *
 * `saved` is what the Settings copy of the form says back. The Start copy
 * never sees it — that one redirects to Today on the way out.
 */
export type EnrollmentFormState = { error?: string; saved?: true };

/**
 * The messages a reader can be shown. Every one of them is ours: the checker
 * answers with a short tag for the logs (`examDate`, `plan`, `save`), and a
 * tag is not a sentence.
 */
export const PLAN_MESSAGES = {
  examDate: "That day has already gone past. Pick the day of the exam, or leave it empty.",
  plan: "Choose one of the four plans.",
  /* F3-12: the form greys these out, and the server refuses them too. */
  fit: "That plan ends after your exam. Pick a shorter plan or a later date.",
  save: "The plan did not save. Try again.",
  signedOut: "You are signed out. Sign in again to save your plan.",
} as const;

/** The message for a reason tag, with a plain fallback for the unexpected. */
export function planMessage(reason: string | undefined): string {
  if (reason === "examDate") return PLAN_MESSAGES.examDate;
  if (reason === "plan") return PLAN_MESSAGES.plan;
  if (reason === "fit") return PLAN_MESSAGES.fit;
  return PLAN_MESSAGES.save;
}
