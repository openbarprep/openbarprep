/**
 * Cloudflare Turnstile, the robot check on the three forms that send email
 * (sign-up, reset, "send a new link"; Stage 8 B, E5). The names and the
 * test keys, shared by the widget, the server check and the deploy check.
 * Nothing secret lives here: the test keys are Cloudflare's own published
 * ones (developers.cloudflare.com/turnstile/troubleshooting/testing/).
 */

/** The hidden field the widget's token is posted in. Turnstile's own default name. */
export const TURNSTILE_FIELD = "cf-turnstile-response";

/**
 * The `action` each form's widget is made with. Siteverify hands it back, and
 * the server checks it, so a token solved on one form cannot be spent on
 * another. Letters, digits, `_` and `-`, at most 32 (Cloudflare's rule).
 */
export const TURNSTILE_ACTIONS = {
  signup: "signup",
  reset: "reset",
  resend: "resend",
} as const;
export type TurnstileAction = (typeof TURNSTILE_ACTIONS)[keyof typeof TURNSTILE_ACTIONS];

/** Cloudflare's test site key that always passes, with a visible widget. */
export const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";
/** Cloudflare's test secret that always passes. */
export const TURNSTILE_TEST_SECRET = "1x0000000000000000000000000000000AA";
/** Cloudflare's test secret that always fails. */
export const TURNSTILE_FAIL_SECRET = "2x0000000000000000000000000000000AA";

/**
 * Every Cloudflare test key, site key or secret, has one shape: a digit, an
 * `x`, a run of zeros and two capital letters (`1x00000000000000000000AA`,
 * `3x0000000000000000000000000000000AA`, ...). Real keys start `0x4` and
 * carry letters in the middle. A test key on the live site would let every
 * robot through, so the deploy and the server both look for this shape.
 */
export function isTurnstileTestKey(key: string | undefined): boolean {
  return typeof key === "string" && /^\dx0+[A-Z]{2}$/.test(key.trim());
}
