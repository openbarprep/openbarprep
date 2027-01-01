import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { toAccountDoor, toSignIn, updateSession } from "@/lib/supabase/middleware";

const KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
] as const;

describe("updateSession with no Supabase keys configured", () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });

  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it("lets a public chapter page through untouched", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost:3000/mpre/chapters/7/7.1"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("lets a public page outside any course through untouched", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost:3000/about"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  // The old, course-less paths are redirect pages now. The page they send a
  // visitor to is the protected one; the redirect itself is not.
  it("lets the old course-less path through to its redirect page", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost:3000/today"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("sends a visitor's protected page to /account with a next parameter", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost:3000/mpre/today"),
    );
    expect(res.status).toBe(307);
    const location = res.headers.get("location");
    expect(location).not.toBeNull();
    expect(new URL(location!).pathname + new URL(location!).search).toBe(
      "/account?next=%2Fmpre%2Ftoday",
    );
  });

  // Start writes a plan, and a plan is written against an account.
  it("sends the onboarding form to /account as well", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost:3000/mpre/start"),
    );
    expect(res.status).toBe(307);
    const location = res.headers.get("location");
    expect(new URL(location!).pathname + new URL(location!).search).toBe(
      "/account?next=%2Fmpre%2Fstart",
    );
  });

  // F3-20 in the October audit: the exams LIST is public — a visitor sees the
  // four papers and the line about the account and the free PDF — while a
  // paper and its results still need an account.
  it("lets the exams list through, and nothing under it", async () => {
    const list = await updateSession(
      new NextRequest("http://localhost:3000/mpre/exams"),
    );
    expect(list.status).toBe(200);
    expect(list.headers.get("location")).toBeNull();

    for (const path of ["/mpre/exams/1", "/mpre/exams/1/results"]) {
      const res = await updateSession(
        new NextRequest(`http://localhost:3000${path}`),
      );
      expect(res.status).toBe(307);
      const location = new URL(res.headers.get("location")!);
      expect(location.pathname + location.search).toBe(
        `/account?next=${encodeURIComponent(path)}`,
      );
    }
  });

  // The course is free and there is no checkout page (deleted 24 Dec 2026).
  // An old link to it should meet the plain 404, not a sign-in page.
  it("does not ask for an account at the old checkout address", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost:3000/mpre/checkout"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("guards nested protected paths too", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost:3000/mpre/progress/subjects/3"),
    );
    const location = res.headers.get("location");
    expect(new URL(location!).search).toBe(
      "?next=%2Fmpre%2Fprogress%2Fsubjects%2F3",
    );
  });

  // Phase 3 opens practice to visitors: a round, a mixed set and the cards all
  // run signed out and keep nothing. The misses queue is open too — the page
  // has its own signed-out screen, which says what a miss is and offers an
  // account, and that is a better answer than a sign-in redirect.
  it.each([
    "/mpre/practice",
    "/mpre/practice/rounds/1",
    "/mpre/practice/mixed/3",
    "/mpre/practice/cards",
    "/mpre/practice/misses",
  ])("lets a visitor into %s", async (path) => {
    const res = await updateSession(new NextRequest(`http://localhost:3000${path}`));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("does not guard a path that merely starts with a protected prefix", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost:3000/mpre/settings-help"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  // F3-18: the query string is part of where the reader was going. A
  // results page named by its sitting has to come back as that sitting.
  it("keeps the query string of the protected page in `next`", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost:3000/mpre/exams/1/results?session=abc"),
    );
    const location = new URL(res.headers.get("location")!);
    expect(location.pathname).toBe("/account");
    expect(location.searchParams.get("next")).toBe(
      "/mpre/exams/1/results?session=abc",
    );
    // One `next`, and nothing else from the old query on the page it lands on.
    expect([...location.searchParams.keys()]).toEqual(["next"]);
  });

  it("leaves `next` as the bare path when there is no query", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost:3000/mpre/today"),
    );
    const location = new URL(res.headers.get("location")!);
    expect(location.searchParams.get("next")).toBe("/mpre/today");
  });
});

/**
 * W2 in the December audit: a visitor lands on `/account`, which says what
 * the page is for. A browser with a sign-in cookie belongs to a reader who
 * has an account, so it goes to sign-in. Neither is ever let through.
 */
describe("where a turned-away request goes", () => {
  const PROTECTED = [
    "/mpre/start",
    "/mpre/today",
    "/mpre/progress",
    "/mpre/settings",
    "/mpre/settings/",
    "/mpre/exams/1",
    "/mpre/exams/4/results",
    "/mpre/exams/1/results?session=abc",
  ];
  const saved: Record<string, string | undefined> = {};
  const fetched = vi.fn();

  beforeEach(() => {
    for (const k of KEYS) saved[k] = process.env[k];
    fetched.mockReset();
    vi.stubGlobal("fetch", fetched);
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    vi.unstubAllGlobals();
  });

  async function landing(path: string, cookie?: string): Promise<string> {
    const res = await updateSession(
      new NextRequest(`http://localhost:3000${path}`, cookie ? { headers: { cookie } } : undefined),
    );
    // Never a page: a redirect, and nothing of the page behind it.
    expect(res.status).toBe(307);
    expect(res.headers.get("x-middleware-next")).toBeNull();
    const to = new URL(res.headers.get("location")!);
    expect(to.origin).toBe("http://localhost:3000");
    expect(to.searchParams.get("next")).toBe(path);
    // Next keeps an asked-for closing slash on the address it lands on.
    return to.pathname.replace(/\/$/, "");
  }

  it.each(PROTECTED)("%s: a visitor to /account, a dead session to /sign-in, with keys and without", async (path) => {
    for (const k of KEYS) delete process.env[k];
    expect(await landing(path)).toBe("/account");
    expect(await landing(path, "sb-abc-auth-token=junk")).toBe("/sign-in");

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    expect(await landing(path)).toBe("/account");
    expect(await landing(path, "sb-abc-auth-token=junk")).toBe("/sign-in");
    expect(await landing(path, "sb-abc-auth-token.0=junk; sb-abc-auth-token.1=junk")).toBe("/sign-in");
    // A cookie that is not the sign-in cookie makes nobody a reader.
    expect(await landing(path, "obr-theme=dark; auth-token=x")).toBe("/account");
  });
});

describe("toAccountDoor", () => {
  it("carries cleared cookies and the no-store header, as toSignIn does", () => {
    const carry = NextResponse.next();
    carry.headers.set("cache-control", "no-store");
    carry.cookies.set("sb-abc-auth-token.0", "", { maxAge: 0 });
    carry.cookies.set("sb-abc-auth-token.1", "", { maxAge: 0 });
    const res = toAccountDoor(new NextRequest("http://localhost:3000/mpre/progress"), carry);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/account");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.getSetCookie()).toHaveLength(2);
  });
});

describe("toSignIn", () => {
  it("carries the carried response's headers and cookies onto the redirect, without overwriting location", () => {
    const req = new NextRequest("http://localhost:3000/mpre/today");
    const carry = NextResponse.next();
    carry.headers.set("cache-control", "no-store");
    carry.cookies.set("sb-access-token", "", { maxAge: 0 });

    const res = toSignIn(req, carry);

    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.cookies.get("sb-access-token")?.value).toBe("");
    const location = res.headers.get("location");
    expect(new URL(location!).pathname + new URL(location!).search).toBe(
      "/sign-in?next=%2Fmpre%2Ftoday",
    );
  });

  it("keeps every cleared cookie on the wire when Supabase clears several at once", () => {
    const req = new NextRequest("http://localhost:3000/mpre/today");
    const carry = NextResponse.next();
    carry.headers.set("cache-control", "no-store");
    carry.cookies.set("sb-abcdefgh-auth-token.0", "", { maxAge: 0 });
    carry.cookies.set("sb-abcdefgh-auth-token.1", "", { maxAge: 0 });
    carry.cookies.set("sb-abcdefgh-auth-token-refresh", "", { maxAge: 0 });

    const res = toSignIn(req, carry);

    // Assert on getSetCookie(), not res.cookies.get() — the cookies API reads
    // a cached map and won't catch a header loop that clobbers set-cookie.
    expect(res.headers.getSetCookie()).toHaveLength(3);
  });
});
