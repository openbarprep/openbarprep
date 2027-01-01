/**
 * F4-07: the edge copy of the public reading pages. The danger is one reader
 * being shown a page meant for another, so most of this file is the cases
 * that must NOT use the copy: every one is a bypass (no read, no write).
 *
 * Over a stand-in for Cloudflare's cache that behaves like it in the two
 * ways that matter here: it refuses to store an answer whose Cache-Control
 * says not to, and it hands back what it stored.
 */
import { describe, expect, it, vi } from "vitest";
import {
  CACHE_STATUS_HEADER,
  EDGE_CACHE_SECONDS,
  EDGE_CACHE_VERSION,
  cookieKey,
  decide,
  onSiteHost,
  readingPages,
  storable,
  withEdgeCache,
  wrapWorker,
  type EdgeCache,
  type EdgeCacheConfig,
} from "@/lib/edge-cache";
import { SECURITY_HEADERS } from "@/lib/security-headers";

const SITE = "https://openbarprep.com";
const CONFIG: EdgeCacheConfig = { buildId: "build-1", siteUrl: SITE, courses: ["mpre"] };
const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36";

function req(path: string, init: RequestInit & { cookie?: string; base?: string } = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has("user-agent")) headers.set("user-agent", CHROME);
  if (init.cookie !== undefined) headers.set("cookie", init.cookie);
  return new Request((init.base ?? SITE) + path, { method: init.method ?? "GET", headers });
}

const reason = (r: Request, c: EdgeCacheConfig = CONFIG) => {
  const d = decide(r, c);
  return d.use ? "use" : d.reason;
};

/* ── which requests may use the copy ──────────────────────────────────── */

const READING = [
  "/",
  "/about",
  "/terms",
  "/privacy",
  "/mpre",
  "/mpre/downloads",
  "/mpre/chapters",
  "/mpre/chapters/1",
  "/mpre/chapters/24",
  "/mpre/chapters/1/1.1.1",
  "/mpre/chapters/7/7.1",
  "/mpre/chapters/1/close",
  "/mpre/schedules",
  "/mpre/exam-dates",
  "/mpre/rule-index",
  "/mpre/strategy",
  "/mpre/one-sheet",
  "/mpre/review-sheet",
];

describe("the pages on the list", () => {
  it.each(READING)("%s may use the copy, signed out", (path) => {
    expect(reason(req(path))).toBe("use");
  });

  it.each([
    // Account pages, forms, and pages that read the database or the reader.
    "/mpre/today",
    "/mpre/progress",
    "/mpre/settings",
    "/mpre/start",
    "/mpre/practice",
    "/mpre/practice/rounds/1",
    "/mpre/practice/cards",
    "/mpre/practice/misses",
    "/mpre/exams",
    "/mpre/exams/1",
    "/corrections",
    "/account-deleted",
    "/sign-in",
    "/sign-up",
    "/reset",
    "/reset/update",
    "/auth/callback",
    "/auth/confirm",
    "/api/prefs",
    "/api/health",
    "/sitemap.xml",
    "/robots.txt",
    "/files/mpre/01-BOOK.pdf",
    "/today",
    // Shapes close to a listed page that are not one.
    "/mpre/chapters/1/1.1.1/extra",
    "/mpre/chapters/x",
    "/mpre/chapters/1/abc",
    "/mpre/",
    "/about/",
    "/other/chapters",
    "/MPRE/chapters",
  ])("%s never does", (path) => {
    expect(reason(req(path))).toBe("path");
  });

  it("builds the per-course pages only for the courses on disk, and only from safe ids", () => {
    expect(readingPages(["mpre"]).some((re) => re.test("/law/chapters"))).toBe(false);
    expect(readingPages(["law"]).some((re) => re.test("/law/chapters"))).toBe(true);
    // A course id is never read as a pattern.
    expect(readingPages([".*"]).some((re) => re.test("/anything/chapters"))).toBe(false);
  });
});

describe("method, host and query", () => {
  it.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])("%s is a bypass", (method) => {
    expect(reason(req("/mpre/chapters", { method }))).toBe("method");
  });

  it("HEAD uses the same copy as GET, and is told it is a HEAD", () => {
    const get = decide(req("/mpre/chapters"), CONFIG);
    const head = decide(req("/mpre/chapters", { method: "HEAD" }), CONFIG);
    expect(get.use && head.use && get.key === head.key).toBe(true);
    expect(head.use && head.head).toBe(true);
  });

  it.each([
    "https://www.openbarprep.com",
    "https://openbarreview-site.openbarreview-site.workers.dev",
    "http://openbarprep.com",
    "https://evil.example",
    "http://localhost:8787",
  ])("a request on %s is a bypass", (base) => {
    expect(reason(req("/mpre/chapters", { base }))).toBe("host");
  });

  it("ignores letter case in the host", () => {
    expect(reason(req("/mpre/chapters", { base: "https://OpenBarPrep.com" }))).toBe("use");
  });

  it("no usable site address: everything is a bypass", () => {
    for (const siteUrl of [undefined, "", "openbarprep.com", "not a url"])
      expect(reason(req("/mpre/chapters"), { ...CONFIG, siteUrl })).toBe("host");
  });

  it("a build whose address is this machine (npm run preview) uses the copy on local addresses only", () => {
    const local = { ...CONFIG, siteUrl: "http://localhost:3000" };
    expect(reason(req("/mpre/chapters", { base: "http://localhost:8787" }), local)).toBe("use");
    expect(reason(req("/mpre/chapters", { base: "http://127.0.0.1:8787" }), local)).toBe("use");
    expect(reason(req("/mpre/chapters"), local)).toBe("host");
    expect(onSiteHost(new URL("https://openbarprep.com/"), "http://localhost:3000")).toBe(false);
  });

  it.each(["?_rsc=abc", "?next=%2Fmpre", "?utm_source=x", "?"])("a query (%s) is a bypass", (q) => {
    // `?` alone parses to no search at all, which is the bare page.
    expect(reason(req("/mpre/chapters" + q))).toBe(q === "?" ? "use" : "query");
  });

  it("no build id: bypass", () => {
    expect(reason(req("/mpre/chapters"), { ...CONFIG, buildId: "" })).toBe("build");
  });
});

describe("Next's own requests, and other headers", () => {
  it.each([
    ["RSC", "1"],
    ["Next-Router-Prefetch", "1"],
    ["Next-Router-State-Tree", "%5B%22%22%5D"],
    ["Next-Router-Segment-Prefetch", "/_tree"],
    ["Next-Url", "/mpre"],
    ["Next-Action", "abc"],
    ["X-Middleware-Prefetch", "1"],
    ["X-Nextjs-Data", "1"],
    ["X-Prerender-Revalidate", "x"],
    ["Authorization", "Bearer x"],
    ["Range", "bytes=0-10"],
    // Skew protection is off today; this keeps an older version's answer out
    // of the copy if it is ever turned on.
    ["X-Deployment-Id", "abc"],
  ])("%s is a bypass", (name, value) => {
    expect(reason(req("/mpre/chapters", { headers: { [name]: value } }))).toBe("header");
  });

  it.each([
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Twitterbot/1.0",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "facebookexternalhit/1.1",
    "WhatsApp/2.23",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
  ])("a robot Next draws differently for is a bypass: %s", (ua) => {
    expect(reason(req("/mpre/chapters", { headers: { "user-agent": ua } }))).toBe("bot");
  });

  it("a plain browser, and no user agent at all, may use the copy", () => {
    expect(reason(req("/mpre/chapters"))).toBe("use");
    const bare = new Request(SITE + "/mpre/chapters");
    expect(reason(bare)).toBe("use");
  });
});

describe("cookies", () => {
  it.each([
    "sb-abcdefgh-auth-token=xyz",
    "sb-abcdefgh-auth-token.0=xyz",
    "sb-abcdefgh-auth-token.1=xyz",
    "sb-abcdefgh-auth-token-code-verifier=xyz",
    "obr-theme=dark; sb-abcdefgh-auth-token=xyz",
    "_ga=GA1.1.1",
    "__cf_bm=abc",
    "obr-theme=purple",
    "obr-theme=",
    "obr-theme",
    "obr-shell=wide",
    "obr-theme=dark; obr-theme=light",
    // Odd whitespace: Next keeps it in the name or value, so its page would
    // not match the label (round 2 finding 1).
    "obr-theme= dark",
    "obr-theme =dark",
    "obr-shell= collapsed",
    "obr-shell=collapsed ; obr-theme=dark",
    "obr-theme=dark;\tobr-shell=collapsed",
    // Next would decode this to `dark`; not ours to guess, so a bypass.
    "obr-theme=%64ark",
    "constructor=x",
    "__proto__=x",
  ])("%j is a bypass", (cookie) => {
    expect(reason(req("/mpre/chapters", { cookie }))).toBe("cookie");
  });

  it("the theme and the rail are part of the key, one copy per value", () => {
    const keys = new Set(
      [
        undefined,
        "obr-theme=light",
        "obr-theme=dark",
        "obr-shell=collapsed",
        "obr-shell=expanded",
        "obr-theme=dark; obr-shell=collapsed",
      ].map((cookie) => {
        const d = decide(req("/mpre/chapters", { cookie }), CONFIG);
        return d.use ? d.key : "bypass";
      }),
    );
    expect(keys.has("bypass")).toBe(false);
    expect(keys.size).toBe(6);
  });

  it("the order of the cookies does not matter", () => {
    expect(cookieKey("obr-theme=dark; obr-shell=collapsed")).toBe(cookieKey("obr-shell=collapsed;obr-theme=dark"));
  });

  it("empty pieces are skipped, as Next skips them", () => {
    const want = cookieKey("obr-theme=dark; obr-shell=collapsed");
    expect(want).toBe("obr-theme=dark&obr-shell=collapsed&obr-notes=-");
    for (const cookie of [
      "obr-theme=dark; obr-shell=collapsed;",
      "obr-theme=dark; obr-shell=collapsed; ",
      "obr-theme=dark;;obr-shell=collapsed",
      "obr-theme=dark; ; obr-shell=collapsed",
    ]) {
      expect(cookieKey(cookie), cookie).toBe(want);
    }
    expect(cookieKey("obr-theme=dark;")).toBe("obr-theme=dark&obr-shell=-&obr-notes=-");
    expect(reason(req("/mpre/chapters", { cookie: "obr-shell=collapsed;" }))).toBe("use");
  });

  it("the good shapes are still keyed", () => {
    expect(cookieKey("obr-theme=light")).toBe("obr-theme=light&obr-shell=-&obr-notes=-");
    expect(cookieKey("obr-theme=dark")).toBe("obr-theme=dark&obr-shell=-&obr-notes=-");
    expect(cookieKey("obr-shell=collapsed")).toBe("obr-theme=-&obr-shell=collapsed&obr-notes=-");
    expect(cookieKey("obr-shell=expanded")).toBe("obr-theme=-&obr-shell=expanded&obr-notes=-");
    expect(cookieKey("obr-shell=collapsed;obr-theme=dark")).toBe("obr-theme=dark&obr-shell=collapsed&obr-notes=-");
  });

  it("no cookie header and an empty one are the same visitor", () => {
    expect(cookieKey(null)).toBe(cookieKey(""));
    expect(cookieKey(null)).toBe("obr-theme=-&obr-shell=-&obr-notes=-");
  });
});

describe("the key", () => {
  it("names the page, the rules' version and the build, all in the path", () => {
    const d = decide(req("/mpre/chapters/1"), CONFIG);
    expect(d.use).toBe(true);
    const key = new URL(d.use ? d.key : "");
    expect(key.origin).toBe(SITE);
    expect(key.pathname).toBe(`/__obr-edge/${EDGE_CACHE_VERSION}/build-1/-/-/-/mpre/chapters/1`);
    expect(key.search).toBe("");
  });

  it("changes with the build, so a new deploy never finds an old page", () => {
    const a = decide(req("/mpre/chapters"), CONFIG);
    const b = decide(req("/mpre/chapters"), { ...CONFIG, buildId: "build-2" });
    expect(a.use && b.use && a.key !== b.key).toBe(true);
  });

  it("the short text and the full notes are two copies, and no cookie is a third", () => {
    const keys = ["", "obr-notes=short", "obr-notes=full"].map((cookie) => {
      const d = decide(req("/mpre/chapters/5/5.1", cookie ? { cookie } : {}), CONFIG);
      expect(d.use).toBe(true);
      return d.use ? d.key : "";
    });
    expect(new Set(keys).size).toBe(3);
    expect(reason(req("/mpre/chapters/5/5.1", { cookie: "obr-notes=long" }))).toBe("cookie");
  });

  it("two builds, two themes and two rails give eight keys, none with a query string", () => {
    const keys: string[] = [];
    for (const buildId of ["build-1", "build-2"])
      for (const theme of ["light", "dark"])
        for (const shell of ["collapsed", "expanded"]) {
          const d = decide(req("/mpre/chapters/5", { cookie: `obr-theme=${theme}; obr-shell=${shell}` }), {
            ...CONFIG,
            buildId,
          });
          expect(d.use).toBe(true);
          if (d.use) keys.push(d.key);
        }
    expect(new Set(keys).size).toBe(8);
    for (const k of keys) {
      const u = new URL(k);
      expect(u.search).toBe("");
      expect(u.pathname.endsWith("/mpre/chapters/5")).toBe(true);
    }
  });

  it("every key on every reading page has an empty query string", () => {
    for (const path of READING) {
      const d = decide(req(path, { cookie: "obr-theme=dark" }), CONFIG);
      expect(d.use).toBe(true);
      if (d.use) expect(new URL(d.key).search).toBe("");
    }
  });

  it.each(["a/b", "..", ".", "a.b", "a%2Fb", "a?b", "a b", "x".repeat(65)])(
    "a build id that is not letters, digits, _ or - (%s) switches the copy off",
    (buildId) => {
      expect(reason(req("/mpre/chapters"), { ...CONFIG, buildId })).toBe("build");
    },
  );
});

/* ── which answers may be stored ──────────────────────────────────────── */

const PAGE_HEADERS = () => {
  const h = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate",
    vary: "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch",
  });
  for (const { key, value } of SECURITY_HEADERS) h.set(key, value);
  return h;
};
const page = (body = "<html>page</html>", status = 200, extra: Record<string, string> = {}) => {
  const h = PAGE_HEADERS();
  for (const [k, v] of Object.entries(extra)) h.set(k, v);
  return new Response(status === 304 ? null : body, { status, headers: h });
};

describe("storable", () => {
  it("a 200 HTML page with no cookie is", () => {
    expect(storable(page())).toBe(true);
  });

  it.each([404, 500, 503, 304, 307, 308, 302, 206])("a %s is not", (status) => {
    expect(storable(page("x", status))).toBe(false);
  });

  it.each([
    ["set-cookie", "sb-x-auth-token=; Max-Age=0"],
    ["location", "/sign-in"],
    ["vary", "*"],
    ["x-middleware-rewrite", "/x"],
    ["x-middleware-redirect", "/x"],
    ["content-type", "application/json"],
    ["content-type", "text/x-component"],
  ])("an answer with %s: %s is not", (name, value) => {
    expect(storable(page("x", 200, { [name]: value }))).toBe(false);
  });
});

/* ── the wrapper, end to end over a stand-in cache ────────────────────── */

/** Cloudflare's cache, as far as this file relies on it. */
function fakeCache() {
  const rows = new Map<string, { body: string; status: number; headers: [string, string][] }>();
  const cache: EdgeCache & { rows: typeof rows } = {
    rows,
    match: vi.fn(async (key: Request) => {
      const row = rows.get(key.url);
      if (!row) return undefined;
      const h = new Headers(row.headers);
      // Cloudflare marks what it hands back.
      h.set("cf-cache-status", "HIT");
      return new Response(row.body, { status: row.status, headers: h });
    }),
    put: vi.fn(async (key: Request, res: Response) => {
      const cc = res.headers.get("cache-control") ?? "";
      if (key.method !== "GET") throw new Error("put of a non-GET");
      if (res.headers.has("set-cookie")) return; // "never cached"
      if (/no-store|private/.test(cc)) throw new Error("413: Cache-Control says not to cache");
      rows.set(key.url, { body: await res.text(), status: res.status, headers: [...res.headers] });
    }),
  };
  return cache;
}

function harness(answer: (r: Request) => Response = () => page(), config = CONFIG) {
  const cache = fakeCache();
  const inner = vi.fn(async (r: Request) => answer(r));
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p) };
  const fetch = withEdgeCache(inner, config, () => cache);
  const go = async (r: Request) => {
    const res = await fetch(r, {}, ctx);
    const body = await res.text();
    await Promise.all(pending.splice(0));
    return { res, body, status: res.headers.get(CACHE_STATUS_HEADER) };
  };
  return { cache, inner, go };
}

/** Every header but the ones a cache hit may differ in. */
const comparable = (h: Headers) =>
  [...h].filter(([k]) => k !== CACHE_STATUS_HEADER && k !== "date").sort();

describe("withEdgeCache", () => {
  it("signed out: the first load is a miss and is stored; the second is a hit, without drawing the page", async () => {
    const { inner, go, cache } = harness();
    const first = await go(req("/mpre/chapters"));
    expect(first.status).toBe("miss");
    expect(first.body).toBe("<html>page</html>");
    expect(cache.rows.size).toBe(1);

    const second = await go(req("/mpre/chapters"));
    expect(second.status).toBe("hit");
    expect(second.body).toBe("<html>page</html>");
    expect(inner).toHaveBeenCalledTimes(1);
  });

  it("a hit carries the page's own headers: the browser's no-store, and every security header, unchanged", async () => {
    const { go } = harness();
    const miss = await go(req("/mpre/chapters"));
    const hit = await go(req("/mpre/chapters"));
    expect(hit.res.headers.get("cache-control")).toBe(
      "private, no-cache, no-store, max-age=0, must-revalidate",
    );
    for (const { key, value } of SECURITY_HEADERS) expect(hit.res.headers.get(key)).toBe(value);
    expect(comparable(hit.res.headers)).toEqual(comparable(miss.res.headers));
    expect(hit.res.headers.has("x-obr-browser-cache-control")).toBe(false);
    expect(hit.res.headers.has("cf-cache-status")).toBe(false);
  });

  it("the stored copy is kept by Cloudflare for an hour, and only Cloudflare", async () => {
    const { go, cache } = harness();
    await go(req("/mpre/chapters"));
    const [row] = [...cache.rows.values()];
    const h = new Headers(row.headers);
    expect(h.get("cache-control")).toBe(`public, max-age=${EDGE_CACHE_SECONDS}`);
    expect(EDGE_CACHE_SECONDS).toBe(3600);
  });

  it("with a sign-in cookie: always a bypass, never the stored page, and nothing read or written", async () => {
    const { go, cache, inner } = harness((r) =>
      page(r.headers.get("cookie")?.includes("sb-") ? "<html>signed in as E2E Reader</html>" : "<html>page</html>"),
    );
    await go(req("/mpre/chapters")); // fills the copy, signed out
    vi.mocked(cache.match).mockClear();
    vi.mocked(cache.put).mockClear();

    for (let i = 0; i < 3; i++) {
      const signedIn = await go(req("/mpre/chapters", { cookie: "obr-theme=light; sb-abc-auth-token=x" }));
      expect(signedIn.status).toBe("bypass");
      expect(signedIn.body).toBe("<html>signed in as E2E Reader</html>");
    }
    expect(cache.match).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
    expect(inner).toHaveBeenCalledTimes(4);
  });

  it("each theme is its own copy: a dark reader never gets the light page", async () => {
    const { go } = harness((r) => page(`<html>${r.headers.get("cookie") ?? "none"}</html>`));
    expect((await go(req("/mpre/chapters", { cookie: "obr-theme=light" }))).body).toBe("<html>obr-theme=light</html>");
    const dark = await go(req("/mpre/chapters", { cookie: "obr-theme=dark" }));
    expect(dark.status).toBe("miss");
    expect(dark.body).toBe("<html>obr-theme=dark</html>");
    expect((await go(req("/mpre/chapters", { cookie: "obr-theme=dark" }))).body).toBe("<html>obr-theme=dark</html>");
  });

  it("a non-200 answer is never stored", async () => {
    const { go, cache, inner } = harness(() => page("<html>not found</html>", 404));
    expect((await go(req("/mpre/chapters/99"))).status).toBe("miss");
    expect((await go(req("/mpre/chapters/99"))).status).toBe("miss");
    expect(cache.rows.size).toBe(0);
    expect(inner).toHaveBeenCalledTimes(2);
  });

  it("an answer that sets a cookie is never stored", async () => {
    const { go, cache } = harness(() => page("x", 200, { "set-cookie": "sb-x-auth-token=; Max-Age=0" }));
    await go(req("/mpre/chapters"));
    expect(cache.put).not.toHaveBeenCalled();
    expect(cache.rows.size).toBe(0);
  });

  it("a redirect the middleware sent is never stored", async () => {
    const { go, cache } = harness(
      () => new Response(null, { status: 307, headers: { location: "https://openbarprep.com/sign-in" } }),
    );
    expect((await go(req("/mpre/chapters"))).status).toBe("miss");
    expect(cache.rows.size).toBe(0);
  });

  it("Next's navigation request for a page with a stored copy is a bypass, answered fresh", async () => {
    const { go, inner } = harness((r) => (r.headers.get("rsc") ? new Response("rsc payload", { headers: { "content-type": "text/x-component" } }) : page()));
    await go(req("/mpre/chapters"));
    const nav = await go(req("/mpre/chapters", { headers: { RSC: "1", "Next-Router-Prefetch": "1" } }));
    expect(nav.status).toBe("bypass");
    expect(nav.body).toBe("rsc payload");
    expect(inner).toHaveBeenCalledTimes(2);
  });

  it("the wrong host is a bypass", async () => {
    const { go, cache } = harness();
    const www = await go(req("/mpre/chapters", { base: "https://www.openbarprep.com" }));
    expect(www.status).toBe("bypass");
    expect(cache.match).not.toHaveBeenCalled();
  });

  it("POST is a bypass, and leaves the stored copy alone", async () => {
    const { go, cache, inner } = harness();
    await go(req("/mpre/chapters"));
    const post = await go(req("/mpre/chapters", { method: "POST" }));
    expect(post.status).toBe("bypass");
    expect(inner).toHaveBeenCalledTimes(2);
    expect(cache.put).toHaveBeenCalledTimes(1);
  });

  it("a new build never serves the old build's copy", async () => {
    const cache = fakeCache();
    const ctx = { waitUntil: () => {} };
    const oldInner = vi.fn(async () => page("<html>old build</html>"));
    const newInner = vi.fn(async () => page("<html>new build</html>"));
    const oldFetch = withEdgeCache(oldInner, CONFIG, () => cache);
    const newFetch = withEdgeCache(newInner, { ...CONFIG, buildId: "build-2" }, () => cache);
    await (await oldFetch(req("/mpre/chapters"), {}, ctx)).text();
    await new Promise((r) => setTimeout(r, 0));
    const res = await newFetch(req("/mpre/chapters"), {}, ctx);
    expect(res.headers.get(CACHE_STATUS_HEADER)).toBe("miss");
    expect(await res.text()).toBe("<html>new build</html>");
  });

  it("HEAD: a hit sends the headers and no body; a miss draws the page and stores nothing", async () => {
    const empty = harness();
    const headMiss = await empty.go(req("/mpre/chapters", { method: "HEAD" }));
    expect(headMiss.status).toBe("miss");
    expect(empty.cache.rows.size).toBe(0);

    const { go } = harness();
    await go(req("/mpre/chapters"));
    const headHit = await go(req("/mpre/chapters", { method: "HEAD" }));
    expect(headHit.status).toBe("hit");
    expect(headHit.body).toBe("");
    expect(headHit.res.headers.get("content-type")).toContain("text/html");
  });

  it("a cache that fails to answer means the page is drawn fresh", async () => {
    const { go, cache, inner } = harness();
    vi.mocked(cache.match).mockRejectedValueOnce(new Error("down"));
    const res = await go(req("/mpre/chapters"));
    expect(res.body).toBe("<html>page</html>");
    expect(inner).toHaveBeenCalledTimes(1);
  });

  it("a bodiless answer (304, 204) passes through intact", async () => {
    for (const status of [304, 204]) {
      const inner = vi.fn(async () => new Response(null, { status, headers: { etag: '"x"' } }));
      const fetch = withEdgeCache(inner, CONFIG, () => fakeCache());
      const res = await fetch(req("/sitemap.xml"), {}, { waitUntil: () => {} });
      expect(res.status).toBe(status);
      expect(res.headers.get("etag")).toBe('"x"');
      expect(res.headers.get(CACHE_STATUS_HEADER)).toBe("bypass");
    }
  });

  it("no Cache API at all: every request is a bypass", async () => {
    const inner = vi.fn(async () => page());
    const fetch = withEdgeCache(inner, CONFIG, () => undefined);
    const res = await fetch(req("/mpre/chapters"), {}, { waitUntil: () => {} });
    expect(res.headers.get(CACHE_STATUS_HEADER)).toBe("bypass");
  });

  it("wrapWorker keeps the worker's other parts and puts the copy in front of fetch", async () => {
    type Fetch = (r: Request, e: unknown, c: { waitUntil(p: Promise<unknown>): void }) => Promise<Response>;
    const worker = { fetch: vi.fn<Fetch>(async () => page()), other: 1 };
    const wrapped = wrapWorker(worker, CONFIG);
    expect(wrapped.other).toBe(1);
    const res = await wrapped.fetch(req("/mpre/chapters", { method: "POST" }), {}, { waitUntil: () => {} });
    expect(res.headers.get(CACHE_STATUS_HEADER)).toBe("bypass");
    expect(worker.fetch).toHaveBeenCalledTimes(1);
  });
});
