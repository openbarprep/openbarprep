/**
 * Fail a deploy that would ship the wrong public origin.
 *
 * `NEXT_PUBLIC_SITE_URL` is inlined into the bundle by `next build`, and the
 * emailed links (sign-up confirmation and password reset) are built from it. `.env.local` holds the localhost value
 * the dev server needs, and Next prefers an already-set process variable over
 * the file — so a deploy that forgets to set it builds a bundle that mails
 * readers a link to `http://localhost:3000`. Nothing downstream notices: the
 * deploy succeeds, every page renders, and only a reader trying to reset a
 * password ever finds out.
 *
 * So the deploy asks for the origin up front, and stops unless it is an
 * `https://` address that is not this machine. Only `npm run deploy` runs this.
 * `npm run preview` is wrangler serving the same build on localhost, where a
 * localhost origin is the correct one and a guard would only be in the way.
 *
 * The robot check's site key (Stage 8 B, E5) is the second value baked in at
 * build time. Missing, the sign-up, reset and "send a new link" forms show no
 * widget and the server refuses every one of them; a Cloudflare TEST key
 * passes every robot. Either stops the deploy. Unlike the address, it is
 * read the way Next will read it (the shell first, then the env files), so a
 * test key left in `.env.local` for local runs is caught too.
 */
import { loadEnvConfig } from "@next/env";
import { pathToFileURL } from "node:url";
import { isTurnstileTestKey } from "../src/lib/turnstile-keys";

/** Hostnames that mean "the machine the build ran on", however they are spelt. */
function isLocalHost(host: string): boolean {
  // `new URL().hostname` keeps the brackets on an IPv6 literal.
  const h = host.replace(/^\[/, "").replace(/\]$/, "").toLowerCase();
  return (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h === "0.0.0.0" ||
    h === "::" ||
    h === "::1" ||
    h === "0:0:0:0:0:0:0:1" ||
    // 127.0.0.0/8 is all loopback, not just 127.0.0.1.
    /^127(\.\d{1,3}){3}$/.test(h)
  );
}

/**
 * Why the value cannot be shipped, or null if it can.
 *
 * A scheme-less `localhost:3000` is the trap worth naming: `new URL()` accepts
 * it — as the scheme `localhost:` with the path `3000` — so it is a parse
 * success with no host at all, and only the `https:` check catches it.
 */
export function reject(url: string | undefined): string | null {
  if (!url) return "unset";

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "not a URL at all";
  }

  if (parsed.protocol !== "https:")
    return parsed.protocol === "http:"
      ? "plain http, which the deployed site is not served over"
      : "missing its `https://` scheme";

  if (isLocalHost(parsed.hostname))
    return "an address only this machine can reach";

  return null;
}

/** Why the robot check's site key cannot be shipped, or null if it can. */
export function rejectSiteKey(key: string | undefined): string | null {
  if (!key || !key.trim()) return "unset";
  if (isTurnstileTestKey(key))
    return "one of Cloudflare's published TEST keys, which lets every robot through";
  return null;
}

function main(): void {
  // Read before the env files are loaded below: the address must come from
  // the deploy command itself, never from `.env.local` (see the top).
  const url = process.env.NEXT_PUBLIC_SITE_URL;
  const why = reject(url);

  if (why) {
    console.error(
      `\nNEXT_PUBLIC_SITE_URL is ${url ? `"${url}" — ${why}` : "unset"}. ` +
        `That would ship a bundle whose password-reset links point somewhere no ` +
        `reader can follow.\n\n` +
        `Deploy with the public origin instead, the same one in wrangler.jsonc:\n\n` +
        `  NEXT_PUBLIC_SITE_URL=https://<the-public-address> npm run deploy\n`,
    );
    process.exit(1);
  }

  // What `next build` will see for the site key: the shell, then the env
  // files in Next's own order, for a production build.
  loadEnvConfig(process.cwd(), false, { info: () => {}, error: console.error });
  const keyWhy = rejectSiteKey(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  if (keyWhy) {
    console.error(
      `\nNEXT_PUBLIC_TURNSTILE_SITE_KEY is ${keyWhy}. The sign-up, reset and ` +
        `"send a new link" forms would not have a working robot check.\n\n` +
        `Deploy with the real site key from Cloudflare (Turnstile, the widget for ` +
        `openbarprep.com). It is public, not a secret:\n\n` +
        `  NEXT_PUBLIC_TURNSTILE_SITE_KEY=<site key> NEXT_PUBLIC_SITE_URL=https://<the-public-address> npm run deploy\n`,
    );
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
