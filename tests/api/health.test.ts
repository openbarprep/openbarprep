/**
 * `GET /api/health`, the address the uptime checker asks (December audit,
 * BE-14).
 *
 * What is held here:
 *
 * - 200 and the word `ok` when the database answers; 503 and
 *   `database unreachable` when it does not;
 * - the question goes through the site's own database client;
 * - the answer is remembered for 30 seconds, so many visits are one question,
 *   and visits that arrive while it is being asked wait for it;
 * - nothing may cache the answer, and it sets no cookie;
 * - the middleware lets the address through without looking for a session;
 * - robots.txt keeps crawlers off it, the sitemap does not list it, and the
 *   edge copy never stores it.
 *
 * The database is never called: `getDb` is stubbed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GIVE_UP_MS, REMEMBER_MS, STEP_MS, rememberingCheck } from "@/lib/health";
import { LOG_TAG } from "@/lib/log";

const execute = vi.fn();
const getDb = vi.fn(() => ({ execute }));
vi.mock("@/lib/db", () => ({ getDb: () => getDb() }));

const updateSession = vi.fn();
vi.mock("@/lib/supabase/middleware", () => ({
  updateSession: (...a: unknown[]) => updateSession(...a),
}));

/** A clock a test moves by hand. `sleep` moves it, the way waiting does. */
function handClock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
    move: (ms: number) => {
      t += ms;
    },
  };
}

/** A promise a test settles when it chooses. */
function held<T>() {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (settle = resolve));
  return { promise, settle };
}

describe("the check that remembers", () => {
  it("asks once, then answers from memory for 30 seconds", async () => {
    const clock = handClock();
    const ask = vi.fn(async () => true);
    const check = rememberingCheck(ask, clock);

    expect(await check()).toEqual({ ok: true, asked: true });
    for (let i = 0; i < 1000; i++) expect(await check()).toEqual({ ok: true, asked: false });
    clock.move(REMEMBER_MS - 1);
    expect(await check()).toEqual({ ok: true, asked: false });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("asks again once the 30 seconds are up", async () => {
    const clock = handClock();
    const ask = vi.fn(async () => true);
    const check = rememberingCheck(ask, clock);

    await check();
    clock.move(REMEMBER_MS);
    expect(await check()).toEqual({ ok: true, asked: true });
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("remembers a no as well, and counts a throw as a no", async () => {
    const clock = handClock();
    const ask = vi
      .fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(true);
    const check = rememberingCheck(ask, clock);

    expect(await check()).toEqual({ ok: false, asked: true });
    expect(await check()).toEqual({ ok: false, asked: false });
    clock.move(REMEMBER_MS);
    expect(await check()).toEqual({ ok: false, asked: true });
    clock.move(REMEMBER_MS);
    // It comes back by itself once the database does.
    expect(await check()).toEqual({ ok: true, asked: true });
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("a flood that arrives while the question is being asked waits for the one answer", async () => {
    const answer = held<boolean>();
    const ask = vi.fn(() => answer.promise);
    // The real clock: the waiting visits really wait.
    const check = rememberingCheck(ask);

    const first = check();
    const flood = Array.from({ length: 200 }, () => check());
    await new Promise((resolve) => setTimeout(resolve, STEP_MS * 3));
    expect(ask).toHaveBeenCalledTimes(1);

    answer.settle(true);
    expect(await first).toEqual({ ok: true, asked: true });
    for (const visit of await Promise.all(flood)) expect(visit).toEqual({ ok: true, asked: false });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("gives up on a question nobody finished, and asks again", async () => {
    const clock = handClock();
    const never = new Promise<boolean>(() => {});
    const ask = vi.fn<() => Promise<boolean>>().mockReturnValueOnce(never).mockResolvedValue(true);
    const check = rememberingCheck(ask, clock);

    void check(); // a visit cut off before its answer came
    const next = await check(); // waits, in steps, until the first is given up on
    expect(next).toEqual({ ok: true, asked: true });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(clock.now() - 1_000_000).toBeGreaterThanOrEqual(GIVE_UP_MS);
  });
});

describe("GET /api/health", () => {
  /** A fresh copy of the route, so no test hears another's remembered answer. */
  async function freshGet() {
    vi.resetModules();
    return (await import("@/app/api/health/route")).GET;
  }

  beforeEach(() => {
    execute.mockReset();
    getDb.mockClear();
  });
  afterEach(() => vi.restoreAllMocks());

  it("answers 200 and the word ok when the database answers", async () => {
    execute.mockResolvedValue([{ "?column?": 1 }]);
    const res = await (await freshGet())();
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
    expect(res.headers.get("x-obr-health")).toBe("asked");
  });

  it("asks one tiny question through the site's own database client", async () => {
    execute.mockResolvedValue([]);
    await (await freshGet())();
    expect(getDb).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledTimes(1);
    // The question itself: drizzle's `sql` holds it in pieces.
    const question = execute.mock.calls[0][0] as { queryChunks: { value: string[] }[] };
    expect(question.queryChunks.map((c) => c.value.join("")).join("")).toBe("select 1");
  });

  it("answers 503 and 'database unreachable' when the question fails, and logs one line", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    execute.mockRejectedValue(new Error("write CONNECT_TIMEOUT pooler.example.com:5432"));
    const res = await (await freshGet())();
    expect(res.status).toBe(503);
    expect(await res.text()).toBe("database unreachable");
    expect(logged.mock.calls).toEqual([
      [`${LOG_TAG} action=health name=Error message=write CONNECT_TIMEOUT pooler.example.com:5432`],
    ]);
  });

  it("answers 503 when there is no database to ask at all", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getDb.mockImplementationOnce(() => {
      throw new Error("DATABASE_URL missing");
    });
    const res = await (await freshGet())();
    expect(res.status).toBe(503);
    expect(await res.text()).toBe("database unreachable");
  });

  it("many visits are one question: the rest say remembered", async () => {
    execute.mockResolvedValue([]);
    const GET = await freshGet();
    expect((await GET()).headers.get("x-obr-health")).toBe("asked");
    for (let i = 0; i < 50; i++) {
      const res = await GET();
      expect(res.status).toBe(200);
      expect(res.headers.get("x-obr-health")).toBe("remembered");
    }
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("may be cached by nobody, and sets no cookie", async () => {
    execute.mockResolvedValue([]);
    for (const res of [await (await freshGet())(), await (await freshGet())()]) {
      const cache = res.headers.get("cache-control") ?? "";
      expect(cache).toContain("no-store");
      expect(cache).toContain("private");
      expect(cache).not.toContain("public");
      expect(res.headers.get("set-cookie")).toBeNull();
      expect(res.headers.getSetCookie()).toEqual([]);
    }
  });

  it("is never worked out at build time", async () => {
    vi.resetModules();
    expect((await import("@/app/api/health/route")).dynamic).toBe("force-dynamic");
  });
});

describe("the middleware and the health address", () => {
  const KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SITE_URL"] as const;
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of KEYS) saved[k] = process.env[k];
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.test";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "public-key";
    process.env.NEXT_PUBLIC_SITE_URL = "https://openbarprep.com";
    updateSession.mockReset();
    updateSession.mockImplementation(async () => new Response(null, { status: 200 }));
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it("lets it through without looking for a session, even with a sign-in cookie", async () => {
    const { middleware } = await import("@/middleware");
    const req = new NextRequest("https://openbarprep.com/api/health", {
      headers: { cookie: "sb-project-auth-token=base64-stale" },
    });
    const res = await middleware(req);
    expect(res.status).toBe(200);
    // Next's mark for "carry on to the route".
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(updateSession).not.toHaveBeenCalled();
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("sends it nowhere else, whatever host asked", async () => {
    const { middleware } = await import("@/middleware");
    const res = await middleware(new NextRequest("https://www.openbarprep.com/api/health"));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("only that exact address: its neighbours get the usual treatment", async () => {
    const { middleware } = await import("@/middleware");
    for (const path of ["/api/healthy", "/api/health/x", "/api/prefs", "/mpre/api/health"]) {
      updateSession.mockClear();
      await middleware(new NextRequest(`https://openbarprep.com${path}`));
      expect(updateSession, path).toHaveBeenCalledTimes(1);
    }
  });
});

describe("robots, the sitemap and the edge copy", () => {
  it("robots.txt keeps crawlers off it", async () => {
    const { default: robots } = await import("@/app/robots");
    const disallow = (robots().rules as { disallow?: string | string[] }).disallow;
    const list = (Array.isArray(disallow) ? disallow : [disallow]).filter(
      (p): p is string => typeof p === "string",
    );
    // A robots rule is a prefix: `/api` covers `/api/health`.
    expect(list.some((prefix) => "/api/health".startsWith(prefix))).toBe(true);
  });

  it("the sitemap does not list it", async () => {
    const { default: sitemap } = await import("@/app/sitemap");
    const urls = sitemap().map((e) => e.url);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter((u) => u.includes("/api") || u.includes("health"))).toEqual([]);
  });

  it("the edge copy of the reading pages never keeps it", async () => {
    const { decide } = await import("@/lib/edge-cache");
    const decision = decide(new Request("https://openbarprep.com/api/health"), {
      buildId: "build123",
      siteUrl: "https://openbarprep.com",
      courses: ["mpre"],
    });
    expect(decision).toEqual({ use: false, reason: "path" });
  });
});
