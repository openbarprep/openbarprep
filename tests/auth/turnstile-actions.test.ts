/**
 * The three actions that make Supabase send an email (sign-up, "send the
 * link again", the reset request) refuse BEFORE Supabase when the robot
 * check says no (Stage 8 B, E5). Supabase and Cloudflare are stand-ins:
 * nothing here sends an email or reaches the network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = { signUp: vi.fn(), resend: vi.fn(), resetPasswordForEmail: vi.fn() };
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: async () => ({ auth }) }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "cf-connecting-ip": "203.0.113.7" }),
}));

const { signUp, resendConfirmation, requestReset } = await import("@/app/(auth)/actions");
const { t } = await import("@/lib/messages");

const REAL_SHAPED = "0x4AAAAAAAnotARealSecretJustTheShape";

function fd(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

/** Siteverify's answer for the next call(s), and what it was sent. */
function siteverify(answer: unknown | Error) {
  const sent: URLSearchParams[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: unknown, init?: RequestInit) => {
      sent.push(init?.body as URLSearchParams);
      if (answer instanceof Error) throw answer;
      return new Response(JSON.stringify(answer), { status: 200 });
    }),
  );
  return sent;
}

const ok = (action: string) => ({ success: true, hostname: "openbarprep.com", action });
const refused = { success: false, "error-codes": ["invalid-input-response"] };

const forms = [
  {
    name: "signUp",
    run: (f: FormData) => signUp(undefined, f),
    fields: { email: "reader@example.com", password: "long-enough-pw" },
    action: "signup",
    supabase: () => auth.signUp,
  },
  {
    name: "resendConfirmation",
    run: (f: FormData) => resendConfirmation(undefined, f),
    fields: { email: "reader@example.com" },
    action: "resend",
    supabase: () => auth.resend,
  },
  {
    name: "requestReset",
    run: (f: FormData) => requestReset(undefined, f),
    fields: { email: "reader@example.com" },
    action: "reset",
    supabase: () => auth.resetPasswordForEmail,
  },
] as const;

beforeEach(() => {
  Object.values(auth).forEach((f) => f.mockReset());
  auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
  auth.resend.mockResolvedValue({ error: null });
  auth.resetPasswordForEmail.mockResolvedValue({ error: null });
  vi.stubEnv("TURNSTILE_SECRET_KEY", REAL_SHAPED);
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://openbarprep.com");
  vi.stubEnv("NODE_ENV", "production");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe.each(forms)("$name and the robot check", (form) => {
  it("refuses with no token, and never calls Supabase or Cloudflare", async () => {
    const sent = siteverify(ok(form.action));
    const state = await form.run(fd(form.fields));
    expect(state.error).toBe(t("auth.robot.missing"));
    expect(state.field).toBeUndefined(); // not "your email is wrong"
    expect(form.supabase()).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it("refuses a token Cloudflare turns down, and never calls Supabase", async () => {
    siteverify(refused);
    const state = await form.run(fd({ ...form.fields, "cf-turnstile-response": "tok" }));
    expect(state.error).toBe(t("auth.robot.failed"));
    expect(state.field).toBeUndefined();
    expect(form.supabase()).not.toHaveBeenCalled();
  });

  it("refuses when Cloudflare cannot be reached, and never calls Supabase", async () => {
    siteverify(new TypeError("fetch failed"));
    const state = await form.run(fd({ ...form.fields, "cf-turnstile-response": "tok" }));
    expect(state.error).toBe(t("auth.robot.unavailable"));
    expect(form.supabase()).not.toHaveBeenCalled();
  });

  it("refuses on the live build with no secret, and never calls Supabase", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    const sent = siteverify(ok(form.action));
    const state = await form.run(fd({ ...form.fields, "cf-turnstile-response": "tok" }));
    expect(state.error).toBe(t("auth.robot.unconfigured"));
    expect(form.supabase()).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it("refuses a token made on another form, and never calls Supabase", async () => {
    siteverify(ok(form.action === "reset" ? "signup" : "reset"));
    const state = await form.run(fd({ ...form.fields, "cf-turnstile-response": "tok" }));
    expect(state.error).toBe(t("auth.robot.failed"));
    expect(form.supabase()).not.toHaveBeenCalled();
  });

  it("goes on to Supabase when the check passes, with the visitor's address sent to Cloudflare", async () => {
    const sent = siteverify(ok(form.action));
    const state = await form.run(fd({ ...form.fields, "cf-turnstile-response": "tok" }));
    expect(state.error).toBeUndefined();
    expect(form.supabase()).toHaveBeenCalledTimes(1);
    expect(sent[0].get("response")).toBe("tok");
    expect(sent[0].get("remoteip")).toBe("203.0.113.7");
  });

  it("still says a malformed address is the address's fault, before any robot check", async () => {
    const sent = siteverify(ok(form.action));
    const state = await form.run(fd({ ...form.fields, email: "no-at-sign" }));
    expect(state.error).toBe(t("auth.error.email"));
    expect(state.field).toBe("email");
    expect(sent).toHaveLength(0);
    expect(form.supabase()).not.toHaveBeenCalled();
  });
});

describe("the address the reader typed survives a refusal", () => {
  it("is handed back by resend and reset, so the box keeps it", async () => {
    siteverify(refused);
    for (const run of [resendConfirmation, requestReset]) {
      const state = await run(undefined, fd({ email: "reader@example.com", "cf-turnstile-response": "tok" }));
      expect(state.email).toBe("reader@example.com");
    }
  });
});
