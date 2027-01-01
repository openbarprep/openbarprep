/**
 * Cloudflare Web Analytics, and nothing else.
 *
 * One `<script>` in the document, and only when a token is set. There is no
 * token in the repo and none in `.env.example`'s filled-in form: the owner
 * makes the site in Cloudflare, copies the token it prints, and puts it in
 * the build environment as `NEXT_PUBLIC_CF_ANALYTICS_TOKEN`. With the variable
 * unset — which is every dev server, every CI run and every test — this
 * component renders nothing at all, so no page carries a beacon it did not
 * ask for and no test has to teach itself to ignore one.
 *
 * Why Cloudflare's rather than anything else: it is on the platform the site
 * already deploys to, it sets no cookie and stores no identifier, so there is
 * nothing for the privacy page to declare beyond the sentence it already
 * carries, and it needs no consent banner in front of it.
 *
 * The token is read as the whole `process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN`
 * expression rather than pulled off a destructured `process.env`, because
 * that literal text is what Next replaces at build time. Destructure it and
 * the bundle ships a lookup on an object that does not exist in the browser.
 *
 * No `integrity` hash on the tag. Cloudflare serves `beacon.min.js` from one
 * unversioned URL and updates it in place without publishing a digest, so any
 * hash written here would be right until the next time they ship and then
 * silently stop the beacon loading. The script is first party to the platform
 * the site is already served from.
 *
 * The `data-cf-beacon` attribute is JSON in an HTML attribute, so it is built
 * with `JSON.stringify` rather than written out by hand: a token holding a
 * quote would otherwise end the attribute early.
 */
export function Analytics({
  token = process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN,
}: {
  /** The site token. Defaults to the build environment's. */
  token?: string;
}) {
  if (!token) return null;
  return (
    <script
      defer
      src="https://static.cloudflareinsights.com/beacon.min.js"
      data-cf-beacon={JSON.stringify({ token })}
    />
  );
}
