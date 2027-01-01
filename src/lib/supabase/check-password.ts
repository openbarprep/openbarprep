import { createClient } from "@supabase/supabase-js";
import { logError } from "@/lib/log";

/** What a password check can come back with. */
export type PasswordCheck = "ok" | "wrong" | "unavailable";

/**
 * Is `password` the current password for `email`? Asked before an account is
 * deleted, so that a session left open on a shared computer, or a stolen
 * cookie, is not enough to wipe someone's account (audit finding F5-06).
 *
 * The check is a password sign-in on a throwaway client that keeps nothing:
 * no cookie, no stored session, so the reader's own session is untouched.
 * The session the check creates is signed out again at once (that session
 * only); if that call fails, it simply expires on its own.
 *
 * BEFORE TURNING ON SUPABASE CAPTCHA (fix plan Stage 8, E5): this sign-in
 * sends no CAPTCHA token, so with CAPTCHA on Supabase refuses every check,
 * which reads as "unavailable", and nobody can delete their account or
 * change a password from Settings. The forms that call this must pass a
 * token through first.
 *
 * "wrong" is Supabase's own "invalid credentials" answer and nothing else.
 * Anything else (Supabase paused, too many attempts, no network) is
 * "unavailable", so a reader is never told their right password is wrong.
 */
export async function checkPassword(
  email: string,
  password: string,
): Promise<PasswordCheck> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return "unavailable";

  const sb = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  let error;
  try {
    ({ error } = await sb.auth.signInWithPassword({ email, password }));
  } catch (e) {
    logError("checkPassword", e);
    return "unavailable";
  }

  if (error) {
    const wrong =
      error.code === "invalid_credentials" ||
      error.message.toLowerCase().includes("invalid login credentials");
    return wrong ? "wrong" : "unavailable";
  }

  try {
    await sb.auth.signOut({ scope: "local" });
  } catch (e) {
    logError("checkPassword.signOut", e);
    // Expires on its own; the delete does not wait on it.
  }
  return "ok";
}
