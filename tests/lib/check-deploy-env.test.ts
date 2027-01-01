import { describe, expect, it } from "vitest";
import { reject, rejectSiteKey } from "../../scripts/check-deploy-env";

/**
 * The deploy's check of its settings (`npm run deploy` runs it after the
 * guard, `deploy-guard.ts`, and before building): the
 * public address, and since Stage 8 B the robot check's site key. Only the
 * two decisions are tested here; running the script itself is in the
 * Stage 8 B build report (four cases, by hand).
 */
describe("check-deploy-env", () => {
  it("still takes only an https address that is not this machine", () => {
    expect(reject("https://openbarprep.com")).toBeNull();
    expect(reject(undefined)).toBe("unset");
    expect(reject("http://localhost:3000")).not.toBeNull();
    expect(reject("https://127.0.0.1")).not.toBeNull();
  });

  it("refuses a missing site key", () => {
    expect(rejectSiteKey(undefined)).toBe("unset");
    expect(rejectSiteKey("")).toBe("unset");
    expect(rejectSiteKey("   ")).toBe("unset");
  });

  it("refuses every one of Cloudflare's published test site keys", () => {
    for (const key of [
      "1x00000000000000000000AA",
      "2x00000000000000000000AB",
      "1x00000000000000000000BB",
      "2x00000000000000000000BB",
      "3x00000000000000000000FF",
    ])
      expect(rejectSiteKey(key), key).toMatch(/TEST/);
  });

  it("takes a real-shaped site key", () => {
    expect(rejectSiteKey("0x4AAAAAAAexampleShapeOnly")).toBeNull();
  });
});
