/**
 * What an auth action hands back to its form: one message, and which field it
 * belongs under. No `field` means the message is about the form as a whole
 * (the provider refused it), so it renders above the fields rather than under
 * one of them.
 */
export type AuthFormState = {
  error?: string;
  field?: "email" | "password" | "current";
  /**
   * Set instead of an error when sign up worked and Supabase is waiting on
   * an emailed confirmation link. The sign-up form reads this and swaps the
   * fields for a "check your inbox" message rather than redirecting, because
   * there is no session yet to redirect with.
   */
  sent?: true;
  /** A resend went out (or, for an unknown address, was answered as if). */
  resent?: true;
  /** A reset request was taken, with no error (the same answer for any address). */
  done?: true;
  /** Sign-in refused an unconfirmed address: show the resend box too. */
  unconfirmed?: true;
  /** The address the reader typed, handed back for a "send again" button. */
  email?: string;
};
