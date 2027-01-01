"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { checkPassword } from "@/lib/supabase/check-password";
import { cameFromResetEmail } from "@/lib/supabase/recent-recovery";
import {
  isAddressRefused,
  isRateLimited,
  isRefusedAtSending,
  isSpent,
  isUnavailable,
} from "@/lib/supabase/auth-errors";
import { safeNext } from "@/lib/safe-next";
import { t } from "@/lib/messages";
import { logError } from "@/lib/log";
import { ROBOT_MESSAGES, verifyTurnstile } from "@/lib/turnstile";
import { TURNSTILE_ACTIONS, TURNSTILE_FIELD, type TurnstileAction } from "@/lib/turnstile-keys";
import type { AuthFormState } from "./form-state";

/** Where every emailed link (sign-up confirmation, password reset) comes back to. Set in production. */
const site = () => process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

/** One form value, trimmed, never logged. */
function str(fd: FormData, k: string) {
  return String(fd.get(k) ?? "").trim();
}

/**
 * The robot check (Cloudflare Turnstile; Stage 8 B, E5) for the three
 * actions that make Supabase send an email. Runs before Supabase is called;
 * anything but a pass returns the sentence to show, and the caller sends
 * nothing. The visitor's address goes to Cloudflare with the token when
 * Cloudflare's own edge has named it (`CF-Connecting-IP`), as their
 * siteverify docs suggest; it is optional, and nothing else of the
 * reader's goes with it.
 */
async function robotRefusal(fd: FormData, action: TurnstileAction) {
  let remoteIp: string | undefined;
  try {
    remoteIp = (await headers()).get("cf-connecting-ip") ?? undefined;
  } catch {
    // Not inside a request (a unit test): send no address.
  }
  const check = await verifyTurnstile({
    token: String(fd.get(TURNSTILE_FIELD) ?? ""),
    action,
    remoteIp,
  });
  return check === "ok" ? undefined : t(ROBOT_MESSAGES[check]);
}

/** Where a sign-up confirmation link sends the reader once confirmed. */
function confirmLink(dest: string) {
  return `${site()}/auth/callback?next=${encodeURIComponent(dest)}`;
}

/** Sign-up refusals that are a reader's ordinary slip: no line in the logs. */
const ORDINARY_SIGN_UP = new Set(["weak_password", "user_already_exists", "email_exists"]);

/**
 * A message the provider wrote never reaches the page. It is written for
 * developers, it changes when they change it, and it says more about an
 * address than we mean to say ("user already registered"). Every message a
 * visitor reads is one of ours.
 *
 * Every answer is a NEW object, never the one handed in: the form's "Show
 * the password" switch tells one try from the next by that (`SignUpForm`).
 */
export async function signUp(
  _: unknown,
  fd: FormData,
): Promise<AuthFormState> {
  const email = str(fd, "email"),
    password = str(fd, "password");
  if (!email.includes("@"))
    return {
      error: t("auth.error.email"),
      field: "email",
    };
  if (password.length < 10)
    return { error: t("auth.error.password"), field: "password" };
  // About the form as a whole, never under the email field: it is the check
  // that failed, not the address.
  const robot = await robotRefusal(fd, TURNSTILE_ACTIONS.signup);
  if (robot) return { error: robot };
  // Where the reader was headed when they were offered the account: the
  // question they had just answered, the misses queue, the deck. `safeNext`
  // refuses anything that is not a path on this site, so the field can carry
  // whatever a stranger puts in the query string.
  //
  // With nowhere in particular to go back to, a new account lands on Start
  // rather than Today: there is no plan yet, and Today's first act would be
  // to send them there anyway. A reader who came from somewhere still goes
  // back to it, and if that somewhere is Today, Today does the sending.
  //
  // Computed before the call rather than after, because it has to be baked
  // into the confirmation link Supabase emails: the callback route reads it
  // back off that link once the reader clicks it, not off anything we hold
  // on to here.
  const dest = safeNext(str(fd, "next"), "/mpre/start");
  const sb = await supabaseServer();
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: confirmLink(dest),
    },
  });
  // Supabase out of reach, or over its email limit, is not the address's
  // fault, so it no longer reads as "that email cannot be used" (F3-07, D2).
  if (isUnavailable(error)) return { error: t("auth.error.unavailable") };
  if (isRateLimited(error)) return { error: t("auth.error.tooMany") };
  if (error) {
    // One line for us, since the reader's sentence cannot say why. Not for a
    // password Supabase finds weak or an address that has an account already
    // (said out loud only when "Confirm email" is off): a reader's own slip.
    if (!ORDINARY_SIGN_UP.has(error.code ?? "")) logError("signUp", error);
    return { error: t("auth.error.signUpRefused") };
  }
  // Confirm email is on for this project, so a fresh address gets no session
  // yet: Supabase is waiting on the reader to click the link it just sent.
  // An address that already has an account gets the exact same answer, with
  // no session either and nothing that says the account was already there.
  // Supabase's own signal for that case is a user with an empty `identities`
  // array rather than an error, on purpose, so the existing owner is not
  // outed to whoever typed their address in. We do not even inspect that
  // signal: same shape in, same "check your inbox" out, no branch that could
  // leak which one happened. `redirect` throws to move on, so it can only
  // run once we are done with the parts that can still return normally.
  if (data.session) redirect(dest);
  // The address goes back so the "send it again" button can use it. It is
  // the reader's own typing, already on their screen.
  return { sent: true, email };
}

/**
 * "Send the link again" under the sign-up inbox message, and the box on the
 * sign-in page after a dead confirmation link (F3-04). One answer for every
 * address, as with sign-up itself; only the cases that are nobody's fault
 * but ours (Supabase out of reach, the email limit) say otherwise.
 *
 * The limit case does say something about an address to whoever asks
 * twice in a minute, because Supabase's one-a-minute rule only counts
 * addresses it actually emailed. Anyone can learn the same from Supabase
 * directly with the site's public key, so hiding it here would protect
 * nothing and leave a reader staring at a false "on its way".
 */
export async function resendConfirmation(
  _: unknown,
  fd: FormData,
): Promise<AuthFormState> {
  const email = str(fd, "email");
  if (!email.includes("@"))
    return { error: t("auth.error.email"), field: "email" };
  const robot = await robotRefusal(fd, TURNSTILE_ACTIONS.resend);
  if (robot) return { error: robot, email };
  const dest = safeNext(str(fd, "next"), "/mpre/start");
  const sb = await supabaseServer();
  const { error } = await sb.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: confirmLink(dest) },
  });
  if (isUnavailable(error)) return { error: t("auth.error.unavailable"), email };
  if (isRateLimited(error)) return { error: t("auth.error.tooMany"), email };
  // Any other refusal reads as the one answer every address gets, so without
  // this line nobody would ever know the email did not go out.
  if (error) logError("resendConfirmation", error);
  return { resent: true, email };
}

/**
 * The button on `/auth/confirm`. The emailed sign-up link carries a one-time
 * token that this site checks itself (`verifyOtp`), so the link works in any
 * browser on any device (F3-01), unlike the old link, which needed a cookie
 * left behind by the browser that signed up. Checking only on the button
 * press, not on page load, means a mail scanner that opens every link only
 * loads the page and leaves the token for the reader.
 *
 * Sign-up confirmation only. Reset links stay the old kind on purpose: a
 * session made this way is recorded by Supabase as an "otp" sign-in, not a
 * "recovery" one (supabase/auth `verifyPost` issues every token with
 * `models.OTP`), and both the new-password page and Supabase's "require
 * current password" switch excuse only a recovery session. A reset made
 * this way would ask for the very password the reader forgot.
 */
const CONFIRM_TYPES = new Set(["email", "signup"]);

export async function confirmEmail(fd: FormData) {
  const tokenHash = str(fd, "token_hash");
  const type = str(fd, "type");
  if (!tokenHash || !CONFIRM_TYPES.has(type))
    redirect("/sign-in?error=link&kind=signup");
  const sb = await supabaseServer();
  const { error } = await sb.auth.verifyOtp({
    token_hash: tokenHash,
    type: type as "email" | "signup",
  });
  if (isUnavailable(error)) redirect("/sign-in?error=unavailable");
  if (error) {
    // The page says "expired or already used". When it was something else,
    // that is ours to look at.
    if (!isSpent(error) && !isRateLimited(error)) logError("confirmEmail", error);
    redirect(
      `/sign-in?error=link&kind=signup&next=${encodeURIComponent(safeNext(str(fd, "next"), "/mpre/start"))}`,
    );
  }
  redirect(safeNext(str(fd, "next"), "/mpre/start"));
}

export async function signIn(
  _: unknown,
  fd: FormData,
): Promise<AuthFormState> {
  const sb = await supabaseServer();
  const { error } = await sb.auth.signInWithPassword({
    email: str(fd, "email"),
    password: str(fd, "password"),
  });
  // One message for a wrong address and a wrong password alike: a different
  // answer for each would tell a stranger which addresses have accounts. It
  // belongs to neither field, so it renders above both.
  //
  // An unconfirmed address is the one case pulled out of that: it does say
  // the address exists, which the generic message is built to avoid saying.
  // That is a smaller leak than the alternative, though, which is a reader
  // who signed up correctly and now cannot get past a wrong-password message
  // for a password they typed right. Every provider we know of makes this
  // same trade, so it is treated as standard rather than a hole to close.
  if (isUnavailable(error)) return { error: t("auth.error.unavailable") };
  // The sign-in service's limit on tries (BE-04 in the December audit). It
  // counts every sign-in and sign-up the site makes together, so a reader can
  // meet it on a first, correct try. It used to read as "do not match",
  // which sent that reader off to reset a password that was right.
  if (isRateLimited(error)) return { error: t("auth.error.tooManyTries") };
  if (error) {
    const unconfirmed =
      error.code === "email_not_confirmed" ||
      error.message.toLowerCase().includes("not confirmed");
    // An unconfirmed reader also gets the "send a new link" box (F3-04):
    // the sentence above it has already said the address exists.
    return unconfirmed
      ? { error: t("auth.error.unconfirmed"), unconfirmed: true }
      : { error: t("auth.error.signIn") };
  }
  redirect(safeNext(str(fd, "next")));
}

/**
 * "Send the link" on the reset page, and the box on the sign-in page after a
 * dead reset link. Supabase answers an unknown address the same as a known
 * one, so "on its way" is the one answer for both. It is given only when
 * Supabase took the request, with no error at all. ANY refusal means nothing
 * went out, and says so (F3-07; December audit, report 03): Supabase out of
 * reach, the email limit, an address Supabase will not send to, or anything
 * else. Before December 2026 the last two still read "on its way", and the
 * reader waited for an email that was never sent.
 * The limit case can hint that an address was emailed a minute ago; see
 * `resendConfirmation` for why that is not hidden.
 */
export async function requestReset(
  _: unknown,
  fd: FormData,
): Promise<AuthFormState> {
  const email = str(fd, "email");
  if (!email.includes("@"))
    return { error: t("auth.error.email"), field: "email" };
  const robot = await robotRefusal(fd, TURNSTILE_ACTIONS.reset);
  if (robot) return { error: robot, email };
  const sb = await supabaseServer();
  const { error } = await sb.auth.resetPasswordForEmail(email, {
    redirectTo: `${site()}/auth/callback?next=/reset/update`,
  });
  if (isUnavailable(error)) return { error: t("auth.error.unavailable"), email };
  if (isRateLimited(error)) return { error: t("auth.error.tooMany"), email };
  if (error) {
    // Any other refusal. One line for us (scrubbed: the address is not in
    // it), since the reader's screen will not say why.
    logError("requestReset", error);
    // Refused at the moment of sending, which happens only when an account
    // uses the address: the same answer as for an address with no account,
    // or this form would say who has one ("If an account uses this
    // address..." is what the reader is told).
    if (isRefusedAtSending(error)) return { done: true, email };
    // The address is not the shape of one: the reader can fix that, so it is
    // said under the field, in the words the form already uses for a bad
    // address. It tells nobody whether an account exists (`isAddressRefused`).
    // Anything else is ours to fix, and reads as "try again in a few minutes".
    return isAddressRefused(error)
      ? { error: t("auth.error.email"), field: "email", email }
      : { error: t("auth.error.unavailable"), email };
  }
  return { done: true, email }; // same answer whether or not the address exists
}

export async function updatePassword(
  _: unknown,
  fd: FormData,
): Promise<AuthFormState> {
  const password = str(fd, "password");
  if (password.length < 10)
    return { error: t("auth.error.password"), field: "password" };
  const sb = await supabaseServer();
  // Straight from the reset email: the email is the proof, as before. Any
  // other session (a computer left signed in, a stolen cookie) has to know
  // the current password first, or it could take the account over. See
  // `recent-recovery.ts`. The page shows the extra box on the same test, and
  // shows it anyway if this answer names it (the 30 minutes ran out on the
  // page).
  //
  // The current password also goes to Supabase with the change. With the
  // dashboard switch "Require current password when changing password" on,
  // Supabase itself refuses a change without it (except for a reset-email
  // session), which closes the road round this form: someone who copied the
  // sign-in cookie could otherwise call Supabase directly. (Not fully: Supabase
  // excuses any session that began with a reset email, for as long as that
  // session lasts, so a cookie copied from such a session still gets through.)
  let current: string | undefined;
  if (!(await cameFromResetEmail(sb))) {
    // Asked before "enter your current password": when Supabase is out of
    // reach, `cameFromResetEmail` also says no, and a reader straight from
    // the reset email would be asked for the password they forgot (Stage 3
    // check, finding 4).
    const {
      data: { user },
      error: userError,
    } = await sb.auth.getUser();
    if (isUnavailable(userError)) return { error: t("auth.error.unavailable") };
    current = str(fd, "current");
    if (!current)
      return { error: t("auth.error.currentMissing"), field: "current" };
    if (!user?.email) return { error: t("auth.error.linkExpired") };
    const check = await checkPassword(user.email, current);
    if (check === "wrong")
      return { error: t("auth.error.currentWrong"), field: "current" };
    if (check !== "ok")
      return { error: t("auth.error.currentCheck"), field: "current" };
  }
  const { error } = await sb.auth.updateUser(
    current ? { password, current_password: current } : { password },
  );
  if (error) {
    // Supabase's reasons that a reader can act on get their own words; the
    // rest (most often a reset session that has run out) read as before.
    // `as string`: the two current_password codes are newer than the
    // library's list of codes, but they are what Supabase sends.
    switch (error.code as string | undefined) {
      case "same_password":
        return { error: t("auth.error.samePassword"), field: "password" };
      case "weak_password":
        return { error: t("auth.error.weakPassword"), field: "password" };
      case "reauthentication_needed":
      case "reauthentication_not_valid":
        // Asked for only when a switch in Supabase is on that this form has
        // no box for: not the reader's mistake.
        logError("updatePassword", error);
        return { error: t("auth.error.reauthNeeded") };
      case "current_password_invalid":
        return { error: t("auth.error.currentWrong"), field: "current" };
      case "current_password_required":
        // We took this for a session from the reset email and Supabase did not.
        logError("updatePassword", error);
        return { error: t("auth.error.currentMissing"), field: "current" };
      default:
        if (!isUnavailable(error) && !isRateLimited(error) && !isSpent(error))
          logError("updatePassword", error);
        return {
          error: t(isUnavailable(error) ? "auth.error.unavailable" : "auth.error.linkExpired"),
        };
    }
  }
  redirect("/mpre/today");
}

/**
 * The Sign out button: this device only (F3-19, owner's pick 7 Oct). The
 * library's default is every device, so signing out on a library computer
 * used to sign the reader out on their phone too, and nothing said so.
 * "local" still ends this session on Supabase's side, not only the cookie.
 */
export async function signOut() {
  const sb = await supabaseServer();
  await sb.auth.signOut({ scope: "local" });
  redirect("/");
}
