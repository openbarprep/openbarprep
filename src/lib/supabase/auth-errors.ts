/**
 * Sorting Supabase's refusals into the few a reader can act on.
 *
 * Before Stage 3 every refusal read as the reader's fault: a paused project
 * or a dropped connection said "That email and password do not match" or
 * "That email cannot be used" (audit finding F3-07). These two tests pull
 * out the cases that are nobody's fault but ours, so the forms can say so.
 */

/** The parts of a Supabase auth error this file reads. */
type AuthErrorLike = {
  name?: string;
  status?: number;
  code?: string;
  message?: string;
} | null | undefined;

/**
 * Supabase could not be reached, or answered with a server error: the
 * project is paused, down, or the network dropped. The library reports a
 * failed fetch as `AuthRetryableFetchError` with status 0 (or no status);
 * a paused or broken project answers 5xx. None of these says anything about
 * the address or the password, so the reader is told accounts are briefly
 * unavailable rather than that they typed something wrong.
 */
export function isUnavailable(error: AuthErrorLike): boolean {
  if (!error) return false;
  if (error.name === "AuthRetryableFetchError") return true;
  if (error.code === "request_timeout") return true;
  const status = error.status;
  if (status === undefined || status === 0) return error.code === undefined;
  return status >= 500;
}

/**
 * Supabase refused because too many emails or requests went out: the
 * project-wide email limit (30 an hour by default, audit D2), the
 * one-email-a-minute limit per address, or the limit on sign-in and sign-up
 * tries (status 429, `over_request_rate_limit`; BE-04 in the December
 * audit). All are "wait and try again". The form that asked picks the
 * words: "too many emails" where an email was asked for, "too many tries"
 * on sign-in.
 */
export function isRateLimited(error: AuthErrorLike): boolean {
  if (!error) return false;
  if (error.status === 429) return true;
  return (
    error.code === "over_email_send_rate_limit" ||
    error.code === "over_request_rate_limit"
  );
}

/**
 * Supabase refused the ADDRESS itself for its shape (`validation_failed`,
 * with a message about the email). The reader can fix this one, so the form
 * points at the address. It says nothing about whether an account exists:
 * the check is on the address's spelling, before any account is looked up.
 * (`email_address_invalid` is NOT this: see `isRefusedAtSending`.)
 *
 * `validation_failed` alone is not enough: Supabase uses the same code when
 * the request itself is wrong (ours to fix), which no reader can act on.
 */
export function isAddressRefused(error: AuthErrorLike): boolean {
  if (!error) return false;
  return (
    error.code === "validation_failed" &&
    (error.message ?? "").toLowerCase().includes("email")
  );
}

/**
 * Supabase would not SEND to the address (`email_address_invalid`,
 * `email_address_not_authorized`). On a password reset it finds this out only
 * when it is about to send, which it is only when an account uses the
 * address; for an address with no account it answers "done" and sends
 * nothing. So a different answer here would tell a stranger that an account
 * exists. The reset form gives the answer it gives an unknown address, and
 * writes a line in the logs for us.
 */
export function isRefusedAtSending(error: AuthErrorLike): boolean {
  if (!error) return false;
  return (
    error.code === "email_address_invalid" ||
    error.code === "email_address_not_authorized"
  );
}

/**
 * A link that has expired or was already used, or a session that has run
 * out or was signed out (most often the one the reset link opened).
 * It happens to careful readers every day and there is nothing for us to
 * fix, so it gets its sentence on the page and no line in the logs.
 */
export function isSpent(error: AuthErrorLike): boolean {
  if (!error) return false;
  return (
    error.name === "AuthSessionMissingError" ||
    error.code === "otp_expired" ||
    error.code === "session_expired" ||
    error.code === "session_not_found" ||
    error.code === "refresh_token_not_found" ||
    error.code === "refresh_token_already_used"
  );
}
