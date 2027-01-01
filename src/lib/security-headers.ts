/**
 * Security headers sent with every response (audit findings F5-02, F5-01).
 *
 * They reach the browser by two roads, because Cloudflare serves the fixed
 * files (`/_next/static/`, `/diagrams/`, the PDFs under `/files/`) straight
 * from the assets store without running the worker:
 *
 * - pages and everything else the worker answers: `headers()` in
 *   `next.config.ts`, which reads this list;
 * - the fixed files: `public/_headers`, Cloudflare's own format. The build
 *   copies `public/` into the assets store, and Cloudflare reads the file
 *   instead of serving it.
 *
 * `tests/app/security-headers.test.ts` fails if the two lists drift apart.
 *
 * A third road: a redirect the middleware sends (www to the bare domain, a
 * signed-out reader to /sign-in) leaves the adapter before `headers()` is
 * applied, so `src/middleware.ts` adds the list itself with
 * `withSecurityHeaders`.
 */

/**
 * The Content Security Policy, ENFORCED (report-only from 5 Oct 2026; switched
 * on 6 Oct; a check of the live site found nothing
 * blocked, signed out or in). A browser refuses anything the list does not
 * allow. Next's own page scripts are inline, so `'unsafe-inline'` stays until
 * the site moves to per-request nonces. Cloudflare's visit counter loads its
 * script from static.cloudflareinsights.com and reports to
 * cloudflareinsights.com. The robot check on sign-up, reset and "send a new
 * link" (Cloudflare Turnstile, Stage 8 B) loads its script from
 * challenges.cloudflare.com and draws its widget in a frame from there: the
 * two lines Cloudflare's Turnstile CSP page asks for (script-src, frame-src).
 * It needs no connect-src: the frame talks to Cloudflare under its own
 * policy, not this one. The script is only ever loaded on the pages that
 * show the widget (`RobotCheck.tsx`); one policy for every page is kept
 * because the three roads below must send the same list. `next dev` (local work and the CI browser tests)
 * runs its page code through eval, so it alone also gets `'unsafe-eval'`;
 * the built site never does (`e2e/security-headers.spec.ts` allows for it
 * when run against the dev server).
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${
    process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""
  } https://static.cloudflareinsights.com https://challenges.cloudflare.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // Section recordings (none yet) may come from a CDN; see src/lib/content/audio.ts.
  "media-src 'self' https:",
  "connect-src 'self' https://cloudflareinsights.com",
  // The robot check's widget is a frame from Cloudflare. Without this line
  // `default-src 'self'` would block it; 'self' keeps what that allowed.
  "frame-src 'self' https://challenges.cloudflare.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export const SECURITY_HEADERS: ReadonlyArray<{ key: string; value: string }> = [
  // Browsers that have seen this use https for the site, even for a typed
  // http:// address, so the sign-in cookie never leaves unencrypted. ONE
  // YEAR (owner's choice, 15 Oct 2026, after one day from 5 Oct ran clean). A
  // browser keeps it for that long, refreshed on each visit; a shorter value
  // here shortens it only for readers who come back. No includeSubDomains
  // and no preload, by the owner's choice: both are hard to undo.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  // No other site may show these pages inside a frame of its own.
  { key: "X-Frame-Options", value: "DENY" },
  // A file is read as the type the site says it is, never guessed.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Other sites learn which site sent a visitor, never which page.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The site needs none of these; no script on it may ask for them.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
];

/** Put the list on a response the middleware answers with itself. */
export function withSecurityHeaders<T extends { headers: Headers }>(res: T): T {
  for (const { key, value } of SECURITY_HEADERS) res.headers.set(key, value);
  return res;
}
