import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { isSpent, isUnavailable } from "@/lib/supabase/auth-errors";

const KEYS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
] as const;

describe("currentUser with no Supabase keys configured", () => {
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

  // The middleware already counts every visitor as signed out when the keys
  // are missing. A page that asks the same question has to get the same
  // answer, not a crash: otherwise every guarded page is a 500.
  it("counts the visitor as signed out instead of throwing", async () => {
    await expect(currentUser()).resolves.toBeNull();
  });

  it("returns an offline auth client from supabaseServer instead of throwing", async () => {
    const sb = await supabaseServer();
    const otp = await sb.auth.verifyOtp({ token_hash: "not-a-real-token", type: "email" });
    expect(isSpent(otp.error)).toBe(true);
    const signIn = await sb.auth.signInWithPassword({
      email: "reader@example.test",
      password: "not-a-real-password",
    });
    expect(isUnavailable(signIn.error)).toBe(true);
  });
});
