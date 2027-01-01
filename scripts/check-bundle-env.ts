/**
 * Stop a deploy whose worker would carry a secret.
 *
 * `opennextjs-cloudflare build` copies every value from the project's env
 * files (`.env`, `.env.local`, `.env.production`, `.env.development.local`
 * and the rest of Next's list, for all three modes) into
 * `.open-next/cloudflare/next-env.mjs`, and the worker loads that file at
 * start-up. So whatever sits in `.env.local` is uploaded, in plain text, with
 * the code. Until October 2026 that included the database password and the
 * test account's login (audit finding F5-03).
 *
 * The secrets now live in `.env.secrets`, a name neither Next nor the adapter
 * reads; the scripts that need them source it themselves. This check is the
 * wall behind that: it runs after the build and before the upload, reads the
 * names in `next-env.mjs` (never the values), and stops unless every name is
 * on the list below. A new name has to be added here on purpose. It reads
 * names, not values: a secret pasted under an allowed name would pass, and
 * `wrangler.jsonc` "vars" are not read here (they hold only the public
 * address).
 *
 * Only `npm run deploy` runs this. `npm run preview` builds the same bundle
 * but never uploads it.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * The only names that may be uploaded. The public ones are values the
 * browser sees anyway (Next inlines them into the page code), named one by
 * one so a secret given a `NEXT_PUBLIC_` name by mistake is still caught.
 * The last two are not secrets and do nothing in the worker; they ride along
 * because `.env.local` is where a developer keeps them.
 */
const ALLOWED = new Set([
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SITE_URL",
  "NEXT_PUBLIC_CF_ANALYTICS_TOKEN",
  // The robot check's site key (Stage 8 B). Public by design: it sits in the
  // page for every visitor. Its secret, TURNSTILE_SECRET_KEY, is NOT on this
  // list; it lives only as a Cloudflare worker secret.
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
  "E2E_BASE_URL",
  "CONTENT_REPO",
]);

/** The names in `env` (one mode's values) that may not be uploaded. */
export function forbiddenNames(env: Record<string, unknown>): string[] {
  return Object.keys(env)
    .filter((name) => !ALLOWED.has(name))
    .sort();
}

/** Every forbidden name across the file's modes, each listed once. */
export function forbiddenInModes(
  modes: Record<string, Record<string, unknown>>,
): string[] {
  const all = new Set<string>();
  for (const env of Object.values(modes)) {
    for (const name of forbiddenNames(env)) all.add(name);
  }
  return [...all].sort();
}

/**
 * Names of server-only settings that must never appear in the code sent to
 * browsers (Stage 8 B). Next inlines only `NEXT_PUBLIC_*` values, so one of
 * these turning up in a browser file means server code was pulled into a
 * page by mistake, taking the setting's name (and maybe its value) with it.
 */
const SERVER_ONLY = [
  "TURNSTILE_SECRET_KEY",
  "DATABASE_URL",
  "DIRECT_DATABASE_URL",
  "E2E_EMAIL",
  "E2E_PASSWORD",
];

/** Which server-only names a piece of browser code mentions. */
export function serverNamesIn(code: string): string[] {
  return SERVER_ONLY.filter((name) => code.includes(name));
}

/**
 * Settings whose VALUES must not appear in browser code (check round 1,
 * finding 10). The robot check guards the site's own forms; Supabase's sign-up
 * and reset endpoints take the project's public key with no robot check of
 * their own. Today no page talks to Supabase from the browser, so neither the
 * project address nor the key reaches a browser, and a script cannot easily
 * go around the forms. The day a page does, this check says so before the
 * upload, so the decision is made on purpose (Supabase's own CAPTCHA would
 * then be needed).
 */
const SUPABASE_VALUE_NAMES = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"];

/** Shorter than this and a value is too likely to match by chance. */
const MIN_NEEDLE = 12;

/**
 * The strings to look for: each Supabase value found in any of `sources`
 * (the build's modes, the shell), and the address's host on its own. Kept in
 * memory only; never printed.
 */
export function supabaseNeedles(sources: Record<string, unknown>[]): string[] {
  const needles = new Set<string>();
  for (const env of sources) {
    for (const name of SUPABASE_VALUE_NAMES) {
      const raw = env[name];
      if (typeof raw !== "string") continue;
      const value = raw.trim().replace(/\/+$/, "");
      if (value.length < MIN_NEEDLE) continue;
      needles.add(value);
      if (name === "NEXT_PUBLIC_SUPABASE_URL") {
        try {
          const host = new URL(value).host;
          if (host.length >= MIN_NEEDLE) needles.add(host);
        } catch {
          // Not a URL: the value itself is still looked for.
        }
      }
    }
  }
  return [...needles];
}

/** Does this browser code carry any of the values? (Yes or no only, so nothing leaks into a log.) */
export function carriesValue(code: string, needles: string[]): boolean {
  return needles.some((n) => code.includes(n));
}

/** Every browser script under `dir`. */
function browserScripts(dir: string): string[] {
  const files: string[] = [];
  (function walk(d: string) {
    for (const name of readdirSync(d)) {
      const path = join(d, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.m?js$/.test(name)) files.push(path);
    }
  })(dir);
  return files;
}

async function main(): Promise<void> {
  const file = resolve(".open-next/cloudflare/next-env.mjs");
  if (!existsSync(file)) {
    console.error(
      `\n${file} is missing. Run the build first; this check reads what it wrote.\n`,
    );
    process.exit(1);
  }

  const modes = (await import(pathToFileURL(file).href)) as Record<
    string,
    Record<string, unknown>
  >;
  const bad = forbiddenInModes(modes);

  if (bad.length > 0) {
    console.error(
      `\nThe built worker would carry these settings: ${bad.join(", ")}.\n` +
        `They come from an env file the build reads (most likely .env.local).\n` +
        `Move them to .env.secrets, which the build never reads, and deploy again.\n` +
        `Nothing has been uploaded.\n`,
    );
    process.exit(1);
  }
  const browserDir = resolve(".open-next/assets/_next");
  const scripts = existsSync(browserDir) ? browserScripts(browserDir) : [];
  const needles = supabaseNeedles([...Object.values(modes), process.env]);
  const leaks: string[] = [];
  const supabaseIn: string[] = [];
  for (const path of scripts) {
    const code = readFileSync(path, "utf8");
    const hits = serverNamesIn(code);
    if (hits.length) leaks.push(`${path} (${hits.join(", ")})`);
    if (carriesValue(code, needles)) supabaseIn.push(path);
  }
  if (leaks.length > 0) {
    console.error(
      `\nThe code sent to browsers names server-only settings:\n  ${leaks.join("\n  ")}\n` +
        `Some server code was pulled into a page. Nothing has been uploaded.\n`,
    );
    process.exit(1);
  }
  if (supabaseIn.length > 0) {
    // Which file only; never the value.
    console.error(
      `\nThe Supabase project address or public key was found in browser code:\n` +
        supabaseIn.map((p) => `  found in ${p}`).join("\n") +
        `\nThe robot check guards only the site's own forms. With Supabase reachable from\n` +
        `the browser, a script can ask Supabase to send email directly. Turn on Supabase's\n` +
        `own CAPTCHA first, or keep Supabase on the server. Nothing has been uploaded.\n`,
    );
    process.exit(1);
  }
  console.log("Built worker carries no secret settings (names checked).");
  console.log("Browser code names no server-only setting.");
  console.log(
    needles.length > 0
      ? "Browser code carries no Supabase address or key (values checked)."
      : "No Supabase address or key in the build's settings or the shell: nothing to compare (values not checked).",
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  void main();
}
