import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Capture what each server client is built with, and answer "signed out"
// without a network call.
const seen: unknown[] = [];
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _key: string, options: unknown) => {
    seen.push(options);
    return { auth: { getUser: async () => ({ data: { user: null } }) } };
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));

import { authCookieOptions } from "@/lib/supabase/cookie-options";
import { updateSession } from "@/lib/supabase/middleware";
import { supabaseServer } from "@/lib/supabase/server";

describe("authCookieOptions", () => {
  it("hides the sign-in cookie from page scripts and keeps it on https in production", () => {
    expect(authCookieOptions("production")).toEqual({ httpOnly: true, secure: true });
  });

  it("drops only the https rule in development, so the localhost dev server works", () => {
    expect(authCookieOptions("development")).toEqual({ httpOnly: true, secure: false });
  });
});

describe("every server client uses them", () => {
  const KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    seen.length = 0;
    for (const k of KEYS) {
      saved[k] = process.env[k];
      process.env[k] = "https://example.supabase.co";
    }
  });

  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it("the middleware client", async () => {
    await updateSession(new NextRequest("http://localhost:3000/about"));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ cookieOptions: authCookieOptions() });
  });

  it("the client for pages, actions and route handlers", async () => {
    await supabaseServer();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ cookieOptions: authCookieOptions() });
  });
});
