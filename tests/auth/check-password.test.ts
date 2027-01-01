/**
 * `checkPassword` sorts Supabase's answers into three: only Supabase's own
 * "invalid credentials" is "wrong"; every other failure is "unavailable", so
 * a reader is never told a right password is wrong. Supabase is stubbed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const signInWithPassword = vi.fn();
const signOut = vi.fn();
const createClient = vi.fn<(...args: unknown[]) => unknown>(() => ({
  auth: { signInWithPassword, signOut },
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => createClient(...args),
}));

const { checkPassword } = await import("@/lib/supabase/check-password");

const KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const saved: Record<string, string | undefined> = {};

describe("checkPassword", () => {
  beforeEach(() => {
    for (const k of KEYS) {
      saved[k] = process.env[k];
      process.env[k] = "https://example.supabase.co";
    }
    signInWithPassword.mockReset();
    signOut.mockReset();
    createClient.mockClear();
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it("is ok for the right password, on a client that stores nothing, and signs that check out again", async () => {
    signInWithPassword.mockResolvedValue({ error: null });
    expect(await checkPassword("a@b.c", "pw")).toBe("ok");
    expect(createClient.mock.calls[0][2]).toMatchObject({
      auth: { persistSession: false, autoRefreshToken: false },
    });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("is wrong only on Supabase's invalid-credentials answer", async () => {
    signInWithPassword.mockResolvedValue({
      error: { code: "invalid_credentials", message: "Invalid login credentials" },
    });
    expect(await checkPassword("a@b.c", "nope")).toBe("wrong");
  });

  it("is unavailable when Supabase is rate-limiting, paused, or unreachable", async () => {
    signInWithPassword.mockResolvedValue({
      error: { code: "over_request_rate_limit", message: "Request rate limit reached" },
    });
    expect(await checkPassword("a@b.c", "pw")).toBe("unavailable");
    signInWithPassword.mockRejectedValue(new Error("fetch failed"));
    expect(await checkPassword("a@b.c", "pw")).toBe("unavailable");
  });

  it("is still ok if signing the check out fails", async () => {
    signInWithPassword.mockResolvedValue({ error: null });
    signOut.mockRejectedValue(new Error("fetch failed"));
    expect(await checkPassword("a@b.c", "pw")).toBe("ok");
  });

  it("is unavailable with no Supabase keys, and calls nothing", async () => {
    for (const k of KEYS) delete process.env[k];
    expect(await checkPassword("a@b.c", "pw")).toBe("unavailable");
    expect(createClient).not.toHaveBeenCalled();
  });
});
