/**
 * The robot check's server half (Stage 8 B, E5): `verifyTurnstile` asks
 * Cloudflare's siteverify whether a token is good. Cloudflare is never
 * called: `fetch` is a stand-in that records what it was sent and answers
 * the way siteverify answers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SITEVERIFY_URL, verifyTurnstile } from "@/lib/turnstile";
import {
  isTurnstileTestKey,
  TURNSTILE_FAIL_SECRET,
  TURNSTILE_TEST_SECRET,
  TURNSTILE_TEST_SITE_KEY,
} from "@/lib/turnstile-keys";

/** Shaped like a real secret (they start 0x4), not a real one. */
const REAL_SHAPED = "0x4AAAAAAAnotARealSecretJustTheShape";

type Sent = { url: string; body: URLSearchParams };

function answering(json: unknown, status = 200) {
  const sent: Sent[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), body: init?.body as URLSearchParams });
    return new Response(JSON.stringify(json), { status });
  }) as unknown as typeof fetch;
  return { fetchImpl, sent };
}

const GOOD = { success: true, hostname: "openbarprep.com", action: "signup", "error-codes": [] };

beforeEach(() => {
  vi.stubEnv("TURNSTILE_SECRET_KEY", REAL_SHAPED);
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://openbarprep.com");
  vi.stubEnv("NODE_ENV", "production");
});
afterEach(() => vi.unstubAllEnvs());

describe("verifyTurnstile", () => {
  it("passes a token Cloudflare accepts, for this site and this form", async () => {
    const { fetchImpl, sent } = answering(GOOD);
    await expect(
      verifyTurnstile({ token: "tok", action: "signup", remoteIp: "203.0.113.9", fetchImpl }),
    ).resolves.toBe("ok");
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(SITEVERIFY_URL);
    expect(sent[0].url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(sent[0].body.get("secret")).toBe(REAL_SHAPED);
    expect(sent[0].body.get("response")).toBe("tok");
    expect(sent[0].body.get("remoteip")).toBe("203.0.113.9");
  });

  it("sends no address when there is none", async () => {
    const { fetchImpl, sent } = answering(GOOD);
    await verifyTurnstile({ token: "tok", action: "signup", fetchImpl });
    expect(sent[0].body.has("remoteip")).toBe(false);
  });

  it("fails a token Cloudflare refuses", async () => {
    const { fetchImpl } = answering({ success: false, "error-codes": ["invalid-input-response"] });
    await expect(verifyTurnstile({ token: "tok", action: "signup", fetchImpl })).resolves.toBe("failed");
  });

  it("fails a spent token", async () => {
    const { fetchImpl } = answering({ success: false, "error-codes": ["timeout-or-duplicate"] });
    await expect(verifyTurnstile({ token: "tok", action: "reset", fetchImpl })).resolves.toBe("failed");
  });

  it("says missing, and asks nobody, when the form carried no token", async () => {
    const { fetchImpl, sent } = answering(GOOD);
    await expect(verifyTurnstile({ token: "", action: "signup", fetchImpl })).resolves.toBe("missing");
    await expect(verifyTurnstile({ token: undefined, action: "signup", fetchImpl })).resolves.toBe("missing");
    expect(sent).toHaveLength(0);
  });

  it("fails, without asking, a token longer than any Cloudflare makes", async () => {
    const { fetchImpl, sent } = answering(GOOD);
    await expect(
      verifyTurnstile({ token: "x".repeat(2049), action: "signup", fetchImpl }),
    ).resolves.toBe("failed");
    expect(sent).toHaveLength(0);
  });

  it("says unavailable when Cloudflare cannot be reached", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(verifyTurnstile({ token: "tok", action: "signup", fetchImpl })).resolves.toBe("unavailable");
  });

  it("says unavailable on a server error, a non-JSON answer, or Cloudflare's own internal error", async () => {
    await expect(
      verifyTurnstile({ token: "tok", action: "signup", fetchImpl: answering(GOOD, 503).fetchImpl }),
    ).resolves.toBe("unavailable");
    const html = vi.fn(async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch;
    await expect(verifyTurnstile({ token: "tok", action: "signup", fetchImpl: html })).resolves.toBe("unavailable");
    await expect(
      verifyTurnstile({
        token: "tok",
        action: "signup",
        fetchImpl: answering({ success: false, "error-codes": ["internal-error"] }).fetchImpl,
      }),
    ).resolves.toBe("unavailable");
  });

  // Check round 1, finding 14: valid JSON that is not an object (null, a
  // number, a string, a list) used to throw outside the try, so the reader
  // got an error page instead of the "not working" line.
  it("says unavailable when the answer is JSON but not an object", async () => {
    for (const odd of [null, 42, "ok", true, []]) {
      await expect(
        verifyTurnstile({ token: "tok", action: "signup", fetchImpl: answering(odd).fetchImpl }),
      ).resolves.toBe("unavailable");
    }
  });

  it("gives up after a time limit instead of waiting for ever", async () => {
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      throw new DOMException("The operation timed out.", "TimeoutError");
    }) as unknown as typeof fetch;
    await expect(verifyTurnstile({ token: "tok", action: "signup", fetchImpl })).resolves.toBe("unavailable");
  });

  it("refuses in production when there is no secret, and asks nobody", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    const { fetchImpl, sent } = answering(GOOD);
    await expect(verifyTurnstile({ token: "tok", action: "signup", fetchImpl })).resolves.toBe("unconfigured");
    expect(sent).toHaveLength(0);
  });

  it("stands down outside production when there is no secret (next dev with no keys)", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    vi.stubEnv("NODE_ENV", "development");
    const { fetchImpl, sent } = answering(GOOD);
    await expect(verifyTurnstile({ token: "", action: "signup", fetchImpl })).resolves.toBe("ok");
    expect(sent).toHaveLength(0);
  });

  it("says unconfigured when Cloudflare does not know the secret", async () => {
    const { fetchImpl } = answering({ success: false, "error-codes": ["invalid-input-secret"] });
    await expect(verifyTurnstile({ token: "tok", action: "signup", fetchImpl })).resolves.toBe("unconfigured");
  });

  it("fails a token solved on another site", async () => {
    const { fetchImpl } = answering({ ...GOOD, hostname: "evil.example" });
    await expect(verifyTurnstile({ token: "tok", action: "signup", fetchImpl })).resolves.toBe("failed");
  });

  it("fails a token solved on www or the workers.dev address (they redirect, so no widget is shown there)", async () => {
    for (const hostname of ["www.openbarprep.com", "openbarreview-site.openbarreview-site.workers.dev"]) {
      const { fetchImpl } = answering({ ...GOOD, hostname });
      await expect(verifyTurnstile({ token: "tok", action: "signup", fetchImpl })).resolves.toBe("failed");
    }
  });

  it("fails a token solved on a different form", async () => {
    const { fetchImpl } = answering({ ...GOOD, action: "reset" });
    await expect(verifyTurnstile({ token: "tok", action: "signup", fetchImpl })).resolves.toBe("failed");
  });

  it("fails when the site's own address is unknown, rather than skip the host check", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    const { fetchImpl } = answering(GOOD);
    await expect(verifyTurnstile({ token: "tok", action: "signup", fetchImpl })).resolves.toBe("failed");
  });

  it("refuses a Cloudflare TEST secret on a production build for a real address", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", TURNSTILE_TEST_SECRET);
    const { fetchImpl, sent } = answering(GOOD);
    await expect(verifyTurnstile({ token: "tok", action: "signup", fetchImpl })).resolves.toBe("unconfigured");
    expect(sent).toHaveLength(0);
  });

  it("accepts the TEST secret on the local preview, and skips the made-up host and action it answers with", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", TURNSTILE_TEST_SECRET);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    const { fetchImpl } = answering({ success: true, hostname: "localhost", action: "test" });
    await expect(verifyTurnstile({ token: "XXXX.DUMMY.TOKEN.XXXX", action: "signup", fetchImpl })).resolves.toBe("ok");
  });

  it("accepts the TEST secret under next dev (CI), and its always-fail twin fails", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TURNSTILE_SECRET_KEY", TURNSTILE_TEST_SECRET);
    const pass = answering({ success: true, hostname: "localhost", action: "test" });
    await expect(verifyTurnstile({ token: "t", action: "reset", fetchImpl: pass.fetchImpl })).resolves.toBe("ok");
    vi.stubEnv("TURNSTILE_SECRET_KEY", TURNSTILE_FAIL_SECRET);
    const fail = answering({ success: false, "error-codes": ["invalid-input-response"] });
    await expect(verifyTurnstile({ token: "t", action: "reset", fetchImpl: fail.fetchImpl })).resolves.toBe("failed");
  });
});

describe("isTurnstileTestKey", () => {
  it("knows every published test key", () => {
    for (const key of [
      TURNSTILE_TEST_SITE_KEY,
      "2x00000000000000000000AB",
      "1x00000000000000000000BB",
      "2x00000000000000000000BB",
      "3x00000000000000000000FF",
      TURNSTILE_TEST_SECRET,
      TURNSTILE_FAIL_SECRET,
      "3x0000000000000000000000000000000AA",
    ])
      expect(isTurnstileTestKey(key), key).toBe(true);
  });

  it("does not mistake a real-shaped key or nothing for one", () => {
    expect(isTurnstileTestKey(REAL_SHAPED)).toBe(false);
    expect(isTurnstileTestKey("0x4AAAAAAABkMYinukE8nzY")).toBe(false);
    expect(isTurnstileTestKey("")).toBe(false);
    expect(isTurnstileTestKey(undefined)).toBe(false);
  });
});
