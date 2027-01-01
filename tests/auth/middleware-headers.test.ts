/**
 * Redirects the middleware sends itself leave the Cloudflare adapter before
 * next.config.ts `headers()` is applied, so the middleware adds the security
 * headers to them. Pages that pass through are left to next.config.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import { SECURITY_HEADERS } from "@/lib/security-headers";

const KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SITE_URL"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  process.env.NEXT_PUBLIC_SITE_URL = "https://openbarprep.com";
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

function expectAllHeaders(res: Response) {
  for (const { key, value } of SECURITY_HEADERS) expect(res.headers.get(key)).toBe(value);
}

describe("middleware redirects carry the security headers", () => {
  it("www to the bare domain", async () => {
    const res = await middleware(new NextRequest("https://www.openbarprep.com/about"));
    expect(res.status).toBe(307);
    expectAllHeaders(res);
  });

  it("a visitor sent to the page about accounts", async () => {
    const res = await middleware(new NextRequest("https://openbarprep.com/mpre/today"));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/account");
    expectAllHeaders(res);
  });

  it("a page that passes through is left to next.config.ts", async () => {
    const res = await middleware(new NextRequest("https://openbarprep.com/about"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Strict-Transport-Security")).toBeNull();
  });
});
