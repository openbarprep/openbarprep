/**
 * Ready copies of the public reading pages, kept at Cloudflare's edge for
 * signed-out readers (F4-07 in the October audit).
 *
 * Every page used to be drawn fresh for every visitor, though a chapter is
 * the same page for every reader who is not signed in. This keeps one copy of
 * such a page in Cloudflare's own cache (the Workers Cache API,
 * `caches.default`: no binding, nothing for the owner to create) for an hour,
 * and hands it to the next signed-out reader without running Next at all.
 *
 * The one thing that must never happen is a reader being shown a page drawn
 * for somebody else. So the rules are narrow, and every one of them fails
 * towards "draw it fresh" (a bypass), never towards "serve a copy":
 *
 * - GET and HEAD only, on the site's own address only, with no query string.
 * - Only the reading pages in `READING_PAGES`: the same for every signed-out
 *   reader, with no form and no database read. One is dated: the exam dates
 *   page marks the next sitting by the day, so for up to an hour after
 *   midnight a copy may still print the day before's mark. The deadline and
 *   its hour are printed beside it either way.
 * - Cookies: the three the server reads to draw these pages, `obr-theme`,
 *   `obr-shell` and `obr-notes`, are part of the key (each of their allowed values is its own
 *   copy). ANY other cookie, the Supabase sign-in cookies first among them,
 *   means a bypass: no read, no write. An unknown cookie may be one a future
 *   page reads, so it is treated like a sign-in cookie.
 * - Next's own navigation and prefetch requests (the `RSC` header, the
 *   `Next-Router-*` headers, a `_rsc` query) answer differently from a full
 *   page, so any `next-*`, `rsc` or `x-middleware-*` header is a bypass, and
 *   so is any query string.
 * - Robots: Next draws a different page for the crawlers on its own list (the
 *   page's metadata goes in the head instead of being streamed), so a request
 *   whose user agent Next calls a bot is a bypass, with Next's own test.
 * - What is stored: a 200, HTML, with no `Set-Cookie` and no redirect. The
 *   copy is stored with a cache lifetime for Cloudflare only; the reader's
 *   browser gets the page's own `no-store` headers back, exactly as drawn, so
 *   a browser never keeps a signed-out page after its reader signs in.
 * - The key carries the build id, which Next makes new on every build: a new
 *   deploy never finds an old page (whose HTML names the old script files).
 *   The key's variant (rules' version, build, theme, rail, notes) sits in the PATH
 *   of the key, never in its query string, so a zone setting that ignores
 *   query strings in cache keys cannot merge two variants into one copy.
 *
 * Every answer says what happened in `x-obr-cache: hit | miss | bypass`.
 *
 * The worker entry that uses this is written by `scripts/stage-bundle.ts`
 * (`.open-next/obr-worker.js`), with the build id, the site address and the
 * course ids filled in at build time. The rules are tested in
 * `tests/edge/edge-cache.test.ts`.
 *
 * This file runs in the worker, outside Next: no `@/` imports, no Node APIs.
 */

import { isBot } from "next/dist/shared/lib/router/utils/is-bot";
import { logError } from "./log";

/** Bump to drop every stored copy when these rules change. */
export const EDGE_CACHE_VERSION = "1";

/** How long Cloudflare keeps a copy, in seconds. */
export const EDGE_CACHE_SECONDS = 3600;

/** The header that says what happened. */
export const CACHE_STATUS_HEADER = "x-obr-cache";

/** The page's own Cache-Control, kept on the stored copy and put back on a hit. */
const BROWSER_CACHE_CONTROL = "x-obr-browser-cache-control";

/** Cookies the server reads to draw a reading page, and the values each may take. */
export const KEYED_COOKIES: Readonly<Record<string, readonly string[]>> = {
  // The theme switch's first paint (PublicFrame, the study layout).
  "obr-theme": ["light", "dark"],
  // The side rail open or closed (the study layout).
  "obr-shell": ["collapsed", "expanded"],
  // The short text or the full notes (the chapter pages, `content/view.ts`).
  "obr-notes": ["short", "full"],
};

/**
 * The reading pages, for a course id `c`. Each one is the same for every
 * signed-out reader; see the Stage 8 A2 report for each one's reason, and for
 * the pages left out (practice, exams, corrections, the sign-in pages).
 */
export function readingPages(courses: readonly string[]): RegExp[] {
  const house = [/^\/$/, /^\/about$/, /^\/terms$/, /^\/privacy$/];
  const perCourse = courses.flatMap((raw) => {
    const c = raw.replace(/[^a-z0-9-]/gi, "");
    if (!c) return [];
    return [
      new RegExp(`^/${c}$`),
      new RegExp(`^/${c}/downloads$`),
      new RegExp(`^/${c}/chapters$`),
      new RegExp(`^/${c}/chapters/[0-9]{1,3}$`),
      new RegExp(`^/${c}/chapters/[0-9]{1,3}/(?:[0-9][0-9.]{0,15}|close)$`),
      new RegExp(`^/${c}/(?:schedules|exam-dates|rule-index|strategy|one-sheet|review-sheet)$`),
    ];
  });
  return [...house, ...perCourse];
}

export type EdgeCacheConfig = {
  /** Next's build id: new on every build. */
  buildId: string;
  /** The site's public address, as the build saw it (`NEXT_PUBLIC_SITE_URL`). */
  siteUrl: string | undefined;
  /** The course ids on disk at build time. */
  courses: readonly string[];
};

export type Decision =
  | { use: false; reason: string }
  | { use: true; key: string; head: boolean };

function isLocalHost(host: string): boolean {
  return host === "localhost" || host.endsWith(".localhost") || /^127\./.test(host) || host === "[::1]";
}

/**
 * Is this request on the site's own address? The same answer the middleware
 * gives (`canonical-host.ts`): the public host itself, or, when the build's
 * address is this machine (`npm run preview`), any local address. No usable
 * address: never.
 */
export function onSiteHost(url: URL, siteUrl: string | undefined): boolean {
  if (!siteUrl) return false;
  let site: URL;
  try {
    site = new URL(siteUrl);
  } catch {
    return false;
  }
  const want = site.hostname.toLowerCase();
  const got = url.hostname.toLowerCase();
  if (isLocalHost(want)) return isLocalHost(got);
  return site.protocol === "https:" && url.protocol === "https:" && got === want;
}

/** Request headers that mean "not a plain page load", or a reader. */
function oddHeader(name: string): boolean {
  return (
    name === "rsc" ||
    name.startsWith("next-") ||
    name.startsWith("x-middleware-") ||
    name.startsWith("x-nextjs-") ||
    name.startsWith("x-prerender-") ||
    name === "authorization" ||
    name === "range" ||
    // OpenNext's skew protection (off today) would answer this from an older
    // version. Revisit the edge copy before turning skew protection on.
    name === "x-deployment-id"
  );
}

/**
 * The cookie part of the key, or null when the request carries a cookie that
 * is not one of the keyed three with an allowed value (then: bypass).
 *
 * The header is split exactly the way Next reads it for `cookies()`
 * (`next/dist/compiled/@edge-runtime/cookies`: split on a `;` and any spaces
 * after it, skip empty pieces, no trimming of name or value). A piece counts
 * only if it is exactly `name=value` from the keyed list. Anything else,
 * including stray spaces or tabs that Next would keep (`obr-shell= collapsed`
 * is not `collapsed` to Next), is a bypass, so a copy is never stored under a
 * label that the page drawn for that request does not match.
 */
export function cookieKey(header: string | null): string | null {
  const seen: Record<string, string> = {};
  if (header) {
    for (const piece of header.split(/; */)) {
      // Next skips empty pieces too (a trailing `;`, or `;;`).
      if (!piece) continue;
      const at = piece.indexOf("=");
      if (at < 0) return null;
      const name = piece.slice(0, at);
      const value = piece.slice(at + 1);
      const allowed = Object.hasOwn(KEYED_COOKIES, name) ? KEYED_COOKIES[name] : undefined;
      if (!allowed || !allowed.includes(value)) return null;
      // The same cookie twice: which one the server reads is not ours to guess.
      if (name in seen) return null;
      seen[name] = value;
    }
  }
  return Object.keys(KEYED_COOKIES)
    .map((name) => `${name}=${seen[name] ?? "-"}`)
    .join("&");
}

/** Whether this request may be answered from (and fill) the edge copy. */
export function decide(req: Request, config: EdgeCacheConfig): Decision {
  const method = req.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return { use: false, reason: "method" };
  if (!SAFE_BUILD_ID.test(config.buildId)) return { use: false, reason: "build" };

  let url: URL;
  try {
    url = new URL(req.url);
  } catch {
    return { use: false, reason: "url" };
  }
  if (!onSiteHost(url, config.siteUrl)) return { use: false, reason: "host" };
  if (url.search !== "" || url.hash !== "") return { use: false, reason: "query" };
  if (!readingPages(config.courses).some((re) => re.test(url.pathname)))
    return { use: false, reason: "path" };

  for (const name of req.headers.keys()) {
    if (oddHeader(name.toLowerCase())) return { use: false, reason: "header" };
  }
  if (isBot(req.headers.get("user-agent") ?? "")) return { use: false, reason: "bot" };

  const cookies = cookieKey(req.headers.get("cookie"));
  if (cookies === null) return { use: false, reason: "cookie" };

  return { use: true, key: keyUrl(url, config.buildId, cookies), head: method === "HEAD" };
}

/**
 * A build id safe to use as one path segment: Next's own ids are letters,
 * digits, `_` and `-`. Anything else (a `/`, a `.`, a `%`) could make two
 * different builds share a key, so it switches the copy off (bypass).
 */
const SAFE_BUILD_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The cache key: `<origin>/__obr-edge/<version>/<build>/<theme>/<rail>/<notes><path>`,
 * with no query string at all. Every segment before the page's path is from a
 * fixed set or `SAFE_BUILD_ID`, so none can hold a `/` or be `..`.
 */
function keyUrl(url: URL, buildId: string, cookies: string): string {
  const values = cookies.split("&").map((part) => part.slice(part.indexOf("=") + 1));
  const segments = [EDGE_CACHE_VERSION, buildId, ...values];
  const key = new URL("/__obr-edge/" + segments.join("/") + url.pathname, url.origin);
  return key.toString();
}

/** Whether a fresh answer may be stored for the next signed-out reader. */
export function storable(res: Response): boolean {
  if (res.status !== 200) return false;
  if (res.redirected) return false;
  const h = res.headers;
  if (h.has("set-cookie") || h.has("location")) return false;
  if (h.get("vary")?.includes("*")) return false;
  for (const name of h.keys()) if (name.toLowerCase().startsWith("x-middleware-")) return false;
  if (!(h.get("content-type") ?? "").toLowerCase().startsWith("text/html")) return false;
  return true;
}

/** The same answer with `x-obr-cache` set (a fresh, writable copy of the headers). */
function marked(res: Response, status: "hit" | "miss" | "bypass", body: BodyInit | null = res.body): Response {
  // A 204, 205 or 304 may not carry a body at all; nor may anything outside
  // 200 to 599, which `new Response` refuses (passed through untouched).
  if (res.status < 200 || res.status > 599) return res;
  const empty = res.status === 204 || res.status === 205 || res.status === 304;
  const out = new Response(empty ? null : body, { status: res.status, statusText: res.statusText, headers: res.headers });
  out.headers.set(CACHE_STATUS_HEADER, status);
  return out;
}

/** The copy that goes into the cache: the page as drawn, kept for an hour. */
function forStorage(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set(BROWSER_CACHE_CONTROL, res.headers.get("cache-control") ?? "");
  headers.set("cache-control", `public, max-age=${EDGE_CACHE_SECONDS}`);
  headers.delete(CACHE_STATUS_HEADER);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** A stored copy, turned back into the page as drawn: the browser's own Cache-Control. */
function fromStorage(stored: Response, head: boolean): Response {
  const headers = new Headers(stored.headers);
  const browser = headers.get(BROWSER_CACHE_CONTROL);
  if (browser) headers.set("cache-control", browser);
  else headers.delete("cache-control");
  headers.delete(BROWSER_CACHE_CONTROL);
  // Added by Cloudflare's cache on the way out; not part of the page.
  headers.delete("cf-cache-status");
  headers.delete("age");
  headers.set(CACHE_STATUS_HEADER, "hit");
  return new Response(head ? null : stored.body, { status: stored.status, statusText: stored.statusText, headers });
}

/** The two parts of the Cache API used here, so tests can hand in their own. */
export type EdgeCache = {
  match(key: Request): Promise<Response | undefined>;
  put(key: Request, res: Response): Promise<void>;
};

type Ctx = { waitUntil(p: Promise<unknown>): void };
type Fetch<E> = (req: Request, env: E, ctx: Ctx) => Promise<Response>;

/**
 * Wrap the OpenNext worker's `fetch`. `cache` is `caches.default` in the
 * worker; absent (no Cache API), every request is a bypass.
 */
export function withEdgeCache<E>(
  inner: Fetch<E>,
  config: EdgeCacheConfig,
  getCache: () => EdgeCache | undefined = () =>
    (globalThis as { caches?: { default?: EdgeCache } }).caches?.default,
): Fetch<E> {
  return async (req, env, ctx) => {
    const decision = decide(req, config);
    const cache = decision.use ? getCache() : undefined;
    if (!decision.use || !cache) return marked(await inner(req, env, ctx), "bypass");

    const key = new Request(decision.key, { method: "GET" });
    let stored: Response | undefined;
    try {
      stored = await cache.match(key);
    } catch (e) {
      logError("edgeCache.match", e);
      stored = undefined;
    }
    if (stored) return fromStorage(stored, decision.head);

    const res = await inner(req, env, ctx);
    if (decision.head || !storable(res)) return marked(res, "miss");

    const [forReader, forCache] = res.body ? res.body.tee() : [null, null];
    const copy = new Response(forCache, { status: res.status, statusText: res.statusText, headers: res.headers });
    ctx.waitUntil(cache.put(key, forStorage(copy)).catch((e) => logError("edgeCache.put", e)));
    return marked(res, "miss", forReader);
  };
}

/** The OpenNext worker with the edge copy in front of its `fetch`. */
export function wrapWorker<E, W extends { fetch: Fetch<E> }>(worker: W, config: EdgeCacheConfig): W {
  return { ...worker, fetch: withEdgeCache(worker.fetch.bind(worker), config) };
}
