/**
 * The server half of the robot check (Stage 8 B, E5; October audit F5-05).
 *
 * Sign-up, a reset request and "send a new link" each make Supabase send an
 * email. Without a check, a script could make it send thousands, to anyone,
 * and use up the site's email allowance so real confirmations stop arriving.
 * Each of those forms now carries a Cloudflare Turnstile token, and the
 * action asks Cloudflare whether it is good BEFORE it calls Supabase.
 *
 * Supabase's own CAPTCHA switch was not used on purpose: it would also
 * demand a token on every password sign-in, including the one
 * `check-password.ts` makes before a delete or a password change, and the
 * one every signed-in browser test makes.
 *
 * Fails closed. No token, a refused token, Cloudflare out of reach, or no
 * secret on a production build: the answer is not "ok", and the caller sends
 * nothing. The one exception is a development or test run with no secret at
 * all (`next dev` on a machine without the keys, vitest), where the check
 * stands down so the site still works; a built site is always "production".
 */
import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { MessageKey } from "./messages";
import { isTurnstileTestKey, type TurnstileAction } from "./turnstile-keys";
import { logError } from "./log";

export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Cloudflare's own suggestion: do not wait on siteverify for ever. */
const TIMEOUT_MS = 10_000;

/** Cloudflare's longest token. Anything longer is not one of theirs. */
const MAX_TOKEN = 2048;

/**
 * What the check came back with.
 * - `ok`: Cloudflare says a person solved this widget, on this site, for this form.
 * - `missing`: no token came with the form (the widget had not finished).
 * - `failed`: Cloudflare refused the token, or it was for another site or form.
 * - `unavailable`: Cloudflare could not be asked (network, timeout, its own error).
 * - `unconfigured`: our side is wrong (no secret, a test secret on the live
 *   site, a secret Cloudflare does not know).
 */
export type RobotCheck = "ok" | "missing" | "failed" | "unavailable" | "unconfigured";

/**
 * The secret, from wherever this runtime keeps it. On the live site it is a
 * worker secret (`wrangler secret put TURNSTILE_SECRET_KEY`): OpenNext copies
 * the worker's string bindings into `process.env` on each request, and the
 * binding itself is read as well in case that ever changes, the same two
 * places `getDb()` looks. Off Workers (`next dev`, vitest) only
 * `process.env`; `getCloudflareContext()` throws there.
 */
function secretKey(): string | undefined {
  const fromProcess = process.env.TURNSTILE_SECRET_KEY;
  if (fromProcess) return fromProcess;
  try {
    const env = getCloudflareContext().env as { TURNSTILE_SECRET_KEY?: unknown };
    return typeof env.TURNSTILE_SECRET_KEY === "string" ? env.TURNSTILE_SECRET_KEY : undefined;
  } catch {
    return undefined;
  }
}

/** The host the widget is shown on: the site's public address. */
function siteHost(): string | undefined {
  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "").hostname;
  } catch {
    return undefined;
  }
}

/** This machine, however it is spelt (preview and dev run here). */
function isLocal(host: string | undefined): boolean {
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    (host?.endsWith(".localhost") ?? false)
  );
}

type Siteverify = {
  success?: unknown;
  "error-codes"?: unknown;
  hostname?: unknown;
  action?: unknown;
};

export async function verifyTurnstile({
  token,
  action,
  remoteIp,
  fetchImpl = fetch,
}: {
  token: string | undefined;
  action: TurnstileAction;
  remoteIp?: string;
  fetchImpl?: typeof fetch;
}): Promise<RobotCheck> {
  const secret = secretKey();
  const production = process.env.NODE_ENV === "production";
  if (!secret) return production ? "unconfigured" : "ok";

  // A test secret passes every token, so on the live site it would be no
  // check at all. Allowed only where the site's own address is this machine
  // (`npm run preview`) or outside a production build (CI's `next dev`).
  const test = isTurnstileTestKey(secret);
  if (test && production && !isLocal(siteHost())) return "unconfigured";

  if (!token) return "missing";
  if (token.length > MAX_TOKEN) return "failed";

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set("remoteip", remoteIp);

  let data: Siteverify;
  try {
    const res = await fetchImpl(SITEVERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return "unavailable";
    data = (await res.json()) as Siteverify;
  } catch (e) {
    logError("verifyTurnstile", e);
    return "unavailable";
  }
  // Valid JSON need not be an object (`null`, a number, a list): reading
  // `data.success` on null would throw here, outside the try.
  if (!data || typeof data !== "object" || Array.isArray(data)) return "unavailable";

  if (data.success !== true) {
    const codes = Array.isArray(data["error-codes"]) ? data["error-codes"] : [];
    if (codes.includes("internal-error")) return "unavailable";
    if (codes.includes("missing-input-secret") || codes.includes("invalid-input-secret"))
      return "unconfigured";
    return "failed";
  }

  // Cloudflare's test secrets answer with made-up values here ("localhost",
  // "test"), so these two are checked only with a real secret: the token was
  // solved on this site's own address, by the widget on this form.
  if (!test) {
    const host = siteHost();
    if (!host || data.hostname !== host) return "failed";
    if (data.action !== action) return "failed";
  }
  return "ok";
}

/**
 * What the reader reads when the check, not their address, said no. Never
 * "that email is wrong", and never "on its way": nothing was sent.
 */
export const ROBOT_MESSAGES: Record<Exclude<RobotCheck, "ok">, MessageKey> = {
  missing: "auth.robot.missing",
  failed: "auth.robot.failed",
  unavailable: "auth.robot.unavailable",
  unconfigured: "auth.robot.unconfigured",
};
