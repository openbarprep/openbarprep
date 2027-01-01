/**
 * When Supabase refuses a sign-up, a "send the link again", a confirm link or
 * a new password for a reason that is not the reader's ordinary mistake, one
 * line goes to the logs (stage 2, December 2026). The reader's screen never
 * says why, so without the line nobody would know. What the reader sees is
 * the same as before, and no typed value is ever in the line.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = {
  signUp: vi.fn(),
  resend: vi.fn(),
  verifyOtp: vi.fn(),
  updateUser: vi.fn(),
  getUser: async () => ({ data: { user: { email: "typo@example.com" } }, error: null }),
  // Straight from the reset email, so no current password is asked for.
  getClaims: async () => ({
    data: { claims: { amr: [{ method: "recovery", timestamp: Date.now() / 1000 - 60 }] } },
    error: null,
  }),
};
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: async () => ({ auth }) }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

const { signUp, resendConfirmation, confirmEmail, updatePassword } = await import("@/app/(auth)/actions");
const { t } = await import("@/lib/messages");

const EMAIL = "typo@example.com";
const PASSWORD = "a-long-password";
const TOKEN = "a-token-hash";

function fd(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

/** The four calls, each answered by Supabase with `error`, and what the reader gets. */
const FLOWS = {
  signUp: (error: unknown) => {
    auth.signUp.mockResolvedValue({ data: { user: null, session: null }, error });
    return signUp({}, fd({ email: EMAIL, password: PASSWORD }));
  },
  resendConfirmation: (error: unknown) => {
    auth.resend.mockResolvedValue({ data: null, error });
    return resendConfirmation({}, fd({ email: EMAIL }));
  },
  confirmEmail: (error: unknown) => {
    auth.verifyOtp.mockResolvedValue({ data: {}, error });
    return confirmEmail(fd({ token_hash: TOKEN, type: "email" })).catch((e: Error) => e.message);
  },
  updatePassword: (error: unknown) => {
    auth.updateUser.mockResolvedValue({ data: {}, error });
    return updatePassword({}, fd({ password: PASSWORD })).catch((e: Error) => e.message);
  },
};
type Flow = keyof typeof FLOWS;
const ALL = Object.keys(FLOWS) as Flow[];

const refusal = (code: string, status = 400) => ({
  name: "AuthApiError",
  status,
  code,
  message: `refused for ${EMAIL} ${PASSWORD} ${TOKEN}`,
});

let lines: string[];
beforeEach(() => {
  lines = [];
  vi.spyOn(console, "error").mockImplementation((line: string) => void lines.push(line));
});
afterEach(() => vi.restoreAllMocks());

describe("a refusal the reader cannot explain leaves one line", () => {
  it.each(ALL)("%s", async (flow) => {
    await FLOWS[flow](refusal("unexpected_thing", 422));
    expect(lines).toEqual([
      `[obr-error] action=${flow} name=AuthApiError code=unexpected_thing message=refused for [removed]`,
    ]);
    for (const typed of [EMAIL, PASSWORD, TOKEN]) expect(lines.join()).not.toContain(typed);
  });

  it.each(["reauthentication_needed", "reauthentication_not_valid", "current_password_required"])(
    "updatePassword: %s, which the form has no box for",
    async (code) => {
      await FLOWS.updatePassword(refusal(code));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain(`action=updatePassword name=AuthApiError code=${code}`);
    },
  );
});

describe("nothing is written", () => {
  const OUT_OF_REACH = { name: "AuthRetryableFetchError", status: 0, message: "fetch failed" };
  const DOWN = { name: "AuthApiError", status: 503, message: "Service Unavailable" };

  it.each(ALL)("%s: Supabase out of reach, a rate limit, or no error at all", async (flow) => {
    for (const error of [OUT_OF_REACH, DOWN, refusal("over_email_send_rate_limit", 429), refusal("over_request_rate_limit", 429), null])
      await FLOWS[flow](error);
    expect(lines).toEqual([]);
  });

  it("an address that already has an account", async () => {
    await FLOWS.signUp(refusal("user_already_exists", 422));
    await FLOWS.signUp(refusal("email_exists", 422));
    expect(lines).toEqual([]);
  });

  it("a weak password, on sign-up and on the new-password page, or the same one again", async () => {
    await FLOWS.signUp(refusal("weak_password", 422));
    await FLOWS.updatePassword(refusal("weak_password", 422));
    await FLOWS.updatePassword(refusal("same_password", 422));
    await FLOWS.updatePassword(refusal("current_password_invalid"));
    expect(lines).toEqual([]);
  });

  it("an expired or used link, and a session that has run out", async () => {
    await FLOWS.confirmEmail(refusal("otp_expired", 403));
    await FLOWS.updatePassword(refusal("session_expired", 403));
    await FLOWS.updatePassword(refusal("session_not_found", 403));
    await FLOWS.updatePassword({ name: "AuthSessionMissingError", status: 400, message: "Auth session missing!" });
    expect(lines).toEqual([]);
  });
});

it("the reader sees what they saw before", async () => {
  const odd = refusal("unexpected_thing", 422);
  expect(await FLOWS.signUp(odd)).toEqual({ error: t("auth.error.signUpRefused") });
  expect(await FLOWS.resendConfirmation(odd)).toEqual({ resent: true, email: EMAIL });
  expect(await FLOWS.confirmEmail(odd)).toBe(
    "redirect:/sign-in?error=link&kind=signup&next=%2Fmpre%2Fstart",
  );
  expect(await FLOWS.updatePassword(odd)).toEqual({ error: t("auth.error.linkExpired") });
});
