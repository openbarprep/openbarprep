/**
 * Did this session start from a password-reset email, recently?
 *
 * The new-password page (`/reset/update`) sets a password without asking for
 * the old one. That is right for a reader who has just opened the reset
 * email, and wrong for anyone else holding a session: a computer left signed
 * in, or a stolen cookie, would otherwise be enough to take the account over
 * (the October check of Stage 2, after audit finding F5-06). This covers the
 * site's own form. Someone who copies the sign-in cookie can also call
 * Supabase directly; the Supabase switch "Require current password when
 * changing password" (which `updatePassword` is built to work with) closes
 * that road for ordinary sessions. Supabase excuses a session that began with
 * a reset email for as long as it lasts, with no 30-minute limit, so a cookie
 * copied from such a session still gets through there.
 *
 * The proof cannot be a cookie of our own: whoever holds the session controls
 * their own browser and could set it. It comes from Supabase instead. The
 * access token Supabase signs carries an `amr` list ("authentication methods
 * reference": how this session signed in, and when). Opening a reset link in
 * the PKCE flow this site uses adds `{ method: "recovery", timestamp }` at
 * the moment `/auth/callback` exchanges the code, and a refresh keeps it
 * unchanged (Supabase Auth: `models.Recovery`, `AddClaimToSession`,
 * `GenerateAccessToken`). So "a recovery entry, at most WINDOW old" is
 * something only the reader who opened the email can have.
 *
 * Anything else (no entry, the bare string form with no times, an old entry,
 * a time in the future) counts as no.
 */

import { logError } from "@/lib/log";

/** How long after opening the reset email the page skips the old password. */
export const RECOVERY_WINDOW_SECONDS = 30 * 60;

/** Allowance for a clock that is a little ahead of Supabase's. */
const CLOCK_SKEW_SECONDS = 60;

export function hasRecentRecovery(
  amr: unknown,
  nowSeconds: number = Date.now() / 1000,
): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry) => {
    if (typeof entry !== "object" || entry === null) return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    if (method !== "recovery" || typeof timestamp !== "number") return false;
    const age = nowSeconds - timestamp;
    return age >= -CLOCK_SKEW_SECONDS && age <= RECOVERY_WINDOW_SECONDS;
  });
}

/** The verified claims of the current session, or null. */
type ClaimsReader = {
  auth: {
    getClaims: () => Promise<{ data: { claims?: { amr?: unknown } } | null; error: unknown }>;
  };
};

/**
 * True when the signed-in session came from a reset email within the window.
 * `getClaims()` checks Supabase's signature on the token (or asks Supabase,
 * for projects with a shared-secret key) before handing the claims back, so
 * the answer cannot be forged. Any failure is no.
 */
export async function cameFromResetEmail(sb: ClaimsReader): Promise<boolean> {
  try {
    const { data, error } = await sb.auth.getClaims();
    if (error || !data?.claims) return false;
    return hasRecentRecovery(data.claims.amr);
  } catch (e) {
    logError("cameFromResetEmail", e);
    return false;
  }
}
