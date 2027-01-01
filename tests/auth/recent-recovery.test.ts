import { describe, expect, it } from "vitest";
import {
  RECOVERY_WINDOW_SECONDS,
  cameFromResetEmail,
  hasRecentRecovery,
} from "@/lib/supabase/recent-recovery";

const NOW = 1_800_000_000;

describe("hasRecentRecovery", () => {
  it("is yes for a reset-email sign-in a minute ago", () => {
    expect(hasRecentRecovery([{ method: "recovery", timestamp: NOW - 60 }], NOW)).toBe(true);
  });

  it("is yes up to the end of the window, and no after it", () => {
    const edge = NOW - RECOVERY_WINDOW_SECONDS;
    expect(hasRecentRecovery([{ method: "recovery", timestamp: edge }], NOW)).toBe(true);
    expect(hasRecentRecovery([{ method: "recovery", timestamp: edge - 1 }], NOW)).toBe(false);
  });

  it("is no for a password sign-in, however recent", () => {
    expect(hasRecentRecovery([{ method: "password", timestamp: NOW }], NOW)).toBe(false);
  });

  it("finds the recovery entry among others", () => {
    expect(
      hasRecentRecovery(
        [
          { method: "password", timestamp: NOW - 86_400 },
          { method: "recovery", timestamp: NOW - 120 },
        ],
        NOW,
      ),
    ).toBe(true);
  });

  it("is no for the bare string form, which carries no time", () => {
    expect(hasRecentRecovery(["recovery"], NOW)).toBe(false);
  });

  it("is no for a time well in the future, and for anything malformed", () => {
    expect(hasRecentRecovery([{ method: "recovery", timestamp: NOW + 600 }], NOW)).toBe(false);
    expect(hasRecentRecovery([{ method: "recovery", timestamp: "1" }], NOW)).toBe(false);
    expect(hasRecentRecovery(undefined, NOW)).toBe(false);
    expect(hasRecentRecovery(null, NOW)).toBe(false);
    expect(hasRecentRecovery([null], NOW)).toBe(false);
  });
});

describe("cameFromResetEmail", () => {
  const client = (result: unknown) => ({
    auth: { getClaims: async () => result as never },
  });
  const fresh = [{ method: "recovery", timestamp: Date.now() / 1000 - 30 }];

  it("reads the verified claims", async () => {
    expect(await cameFromResetEmail(client({ data: { claims: { amr: fresh } }, error: null }))).toBe(true);
  });

  it("is no when Supabase cannot verify the token", async () => {
    expect(await cameFromResetEmail(client({ data: null, error: new Error("bad") }))).toBe(false);
    expect(
      await cameFromResetEmail({
        auth: {
          getClaims: async () => {
            throw new Error("network");
          },
        },
      }),
    ).toBe(false);
  });
});
