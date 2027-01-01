/**
 * What the delete-account action hands back to its form.
 *
 * The same shape as `name-state.ts`, and for the same reason it is a separate
 * file: there is only one field to fail on, and its message belongs here
 * rather than mixed in with a checker's short reason tags.
 */

export type DeleteAccountFormState = {
  error?: string;
  /** Which field the message belongs under. */
  field?: "password" | "confirm";
};

export const DELETE_MESSAGES = {
  signedOut: "You are signed out. Sign in again to delete your account.",
  confirm: "Type delete to confirm.",
  password: "Enter your password to confirm.",
  wrongPassword: "That password is not right. Try again, or reset it from the sign-in page.",
  checkFailed: "We could not check your password just now. Try again in a minute.",
  save: "The account did not delete. Try again, or write to us.",
} as const;
