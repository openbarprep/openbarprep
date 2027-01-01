import { describe, it, expect } from "vitest";
import { hasSupabaseSession } from "@/lib/supabase/server";

/** Stands in for Next's cookie store: all this helper reads is the names. */
const store = (...names: string[]) => ({ getAll: () => names.map((name) => ({ name })) });

describe("hasSupabaseSession", () => {
  it("is false with no cookies at all", () => {
    expect(hasSupabaseSession(store())).toBe(false);
  });

  it("is false for our own shell cookies", () => {
    expect(hasSupabaseSession(store("obr-shell", "obr-theme"))).toBe(false);
  });

  it("is true for the whole auth cookie", () => {
    expect(hasSupabaseSession(store("obr-theme", "sb-abcdefgh-auth-token"))).toBe(true);
  });

  it("is true for a chunked auth cookie", () => {
    expect(hasSupabaseSession(store("sb-abcdefgh-auth-token.0", "sb-abcdefgh-auth-token.1"))).toBe(true);
  });

  it("is false for other sb- cookies, which carry no session", () => {
    expect(hasSupabaseSession(store("sb-abcdefgh-auth-token-code-verifier"))).toBe(false);
    expect(hasSupabaseSession(store("sb-provider-token"))).toBe(false);
  });

  it("is false for a look-alike name from another site's namespace", () => {
    expect(hasSupabaseSession(store("xsb-abcdefgh-auth-token"))).toBe(false);
  });
});
