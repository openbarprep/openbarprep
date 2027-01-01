/**
 * Settings for the Supabase sign-in cookies, shared by every server client
 * (`server.ts`, `middleware.ts`). Without them the library's defaults apply:
 * readable by any script on the page, and sent over plain http as well as
 * https. On shared Wi-Fi a browser sent to `http://openbarprep.com` would then
 * hand the sign-in cookie over unencrypted before the redirect to https
 * (audit finding F5-01).
 *
 * - `httpOnly`: page scripts cannot read it. Nothing in the browser needs to:
 *   every sign-in, sign-out and session check runs on the server. (The
 *   browser client in `client.ts` is unused; it would stop working with this
 *   on, which is the point.)
 * - `secure`: sent only over https. Not in development, so the dev server on
 *   `http://localhost` keeps working in every browser (Safari does not
 *   accept a secure cookie from plain-http localhost). `npm run preview` is a
 *   production build and needs a browser that treats localhost as secure, as
 *   Chrome and Firefox do.
 *
 * The rest (path `/`, SameSite `lax`, 400 days) is the library's default,
 * unchanged.
 */
export function authCookieOptions(nodeEnv = process.env.NODE_ENV) {
  return { httpOnly: true, secure: nodeEnv === "production" } as const;
}
