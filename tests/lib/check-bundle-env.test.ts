import { describe, expect, it } from "vitest";
import {
  forbiddenInModes,
  forbiddenNames,
  serverNamesIn,
  supabaseNeedles,
  carriesValue,
} from "../../scripts/check-bundle-env";

describe("check-bundle-env", () => {
  it("lets public and harmless names through", () => {
    expect(
      forbiddenNames({
        NEXT_PUBLIC_SUPABASE_URL: "x",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "x",
        NEXT_PUBLIC_SITE_URL: "x",
        E2E_BASE_URL: "x",
        CONTENT_REPO: "x",
      }),
    ).toEqual([]);
  });

  it("names the secrets that were in the worker before October 2026", () => {
    expect(
      forbiddenNames({
        NEXT_PUBLIC_SUPABASE_URL: "x",
        DATABASE_URL: "x",
        DIRECT_DATABASE_URL: "x",
        E2E_EMAIL: "x",
        E2E_PASSWORD: "x",
      }),
    ).toEqual(["DATABASE_URL", "DIRECT_DATABASE_URL", "E2E_EMAIL", "E2E_PASSWORD"]);
  });

  it("stops any name not on the list, even one it has never seen", () => {
    expect(forbiddenNames({ RESEND_API_KEY: "x" })).toEqual(["RESEND_API_KEY"]);
  });

  it("stops a secret given a public-looking name by mistake", () => {
    expect(forbiddenNames({ NEXT_PUBLIC_DATABASE_URL: "x" })).toEqual([
      "NEXT_PUBLIC_DATABASE_URL",
    ]);
  });

  it("lets the robot check's public site key through, and stops its secret (Stage 8 B)", () => {
    expect(forbiddenNames({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "x" })).toEqual([]);
    expect(
      forbiddenNames({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "x", TURNSTILE_SECRET_KEY: "x" }),
    ).toEqual(["TURNSTILE_SECRET_KEY"]);
  });

  it("finds a server-only name in browser code, and passes code without one", () => {
    expect(serverNamesIn('e.env.TURNSTILE_SECRET_KEY;fetch("x")')).toEqual(["TURNSTILE_SECRET_KEY"]);
    expect(serverNamesIn("process.env.DATABASE_URL")).toEqual(["DATABASE_URL"]);
    expect(serverNamesIn('const k="1x00000000000000000000AA";')).toEqual([]);
  });

  it("checks every mode the adapter writes, and lists each name once", () => {
    expect(
      forbiddenInModes({
        production: { NEXT_PUBLIC_SITE_URL: "x" },
        development: { DATABASE_URL: "x" },
        test: { DATABASE_URL: "x", E2E_PASSWORD: "x" },
      }),
    ).toEqual(["DATABASE_URL", "E2E_PASSWORD"]);
  });

  // Check round 1, finding 10: made-up values, shaped like the real ones.
  const URL_VALUE = "https://abcdefghijklmnopqrst.supabase.co";
  const KEY_VALUE = "eyJhbGciOiJIUzI1NiJ9.madeUpPayloadForTheTest.madeUpSignature";

  it("looks for the Supabase address, its host, and the public key, from every source", () => {
    const needles = supabaseNeedles([
      { NEXT_PUBLIC_SUPABASE_URL: `${URL_VALUE}/` },
      { NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY_VALUE, OTHER: "ignored-value-here" },
    ]);
    expect(new Set(needles)).toEqual(
      new Set([URL_VALUE, "abcdefghijklmnopqrst.supabase.co", KEY_VALUE]),
    );
  });

  it("skips empty, missing and too-short values, so it cannot fire on nothing", () => {
    expect(supabaseNeedles([{}, { NEXT_PUBLIC_SUPABASE_URL: "" }, { NEXT_PUBLIC_SUPABASE_ANON_KEY: "x" }])).toEqual([]);
    expect(carriesValue("anything at all", [])).toBe(false);
  });

  it("refuses browser code that carries the address, its host or the key", () => {
    const needles = supabaseNeedles([
      { NEXT_PUBLIC_SUPABASE_URL: URL_VALUE, NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY_VALUE },
    ]);
    expect(carriesValue(`createClient("${URL_VALUE}","x")`, needles)).toBe(true);
    expect(carriesValue('fetch("wss://abcdefghijklmnopqrst.supabase.co/realtime")', needles)).toBe(true);
    expect(carriesValue(`headers:{apikey:"${KEY_VALUE}"}`, needles)).toBe(true);
    expect(carriesValue('const k="1x00000000000000000000AA";fetch("/sign-up")', needles)).toBe(false);
  });
});
