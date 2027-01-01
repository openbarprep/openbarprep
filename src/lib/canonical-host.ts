import { NextResponse, type NextRequest } from "next/server";

/**
 * Send a visitor on any other host to the site's one public address.
 *
 * The worker answers on the bare domain, on www, and on its workers.dev
 * address. Sign-up and password-reset mail always links to
 * `NEXT_PUBLIC_SITE_URL`, and the sign-in cookies a visitor picked up live on
 * whichever host they started on, so a reader who signed up on www would
 * follow the emailed link to the bare domain and arrive with no cookies to
 * finish on. One host for everything closes that gap.
 *
 * Returns null (let the request through) when the request is already on the
 * public host, when no usable public address is set, or when that address is
 * this machine: the dev server and `npm run preview` run on localhost and
 * must not be bounced to the live site.
 *
 * 307 (temporary), not 308, while the domain is new: browsers remember a
 * permanent redirect, so rolling the domain back would leave earlier visitors
 * of the old hosts stuck on an address that no longer answers. Switch to 308
 * once the domain has settled.
 */
export function toCanonicalHost(
  req: NextRequest,
  site: string | undefined = process.env.NEXT_PUBLIC_SITE_URL,
): NextResponse | null {
  if (!site) return null;

  let target: URL;
  try {
    target = new URL(site);
  } catch {
    return null;
  }
  if (target.protocol !== "https:") return null;

  const want = target.hostname.toLowerCase();
  if (want === "localhost" || want.endsWith(".localhost") || /^127\./.test(want))
    return null;

  if (req.nextUrl.hostname.toLowerCase() === want) return null;

  // Built FROM the site address, with only the path and the query set on it
  // (F5-12 in the October audit). `new URL(path + search, origin)` reads a
  // path that starts with `//` (or `/\`) as an address on another host, so a
  // crafted link to www would have been sent off the site. Today the adapter
  // cleans such paths before the middleware runs; this no longer relies on
  // that. Setting `pathname` can only ever change the path: the host, port
  // and scheme stay the site's own.
  const url = new URL(target.origin);
  url.pathname = req.nextUrl.pathname;
  url.search = req.nextUrl.search;
  return NextResponse.redirect(url, 307);
}
