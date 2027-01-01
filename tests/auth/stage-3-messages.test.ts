/**
 * Stage 3: honest messages and emailed links (audit C1, C2, C8).
 *
 * - Supabase out of reach (paused, down, no network) reads as "accounts are
 *   briefly unavailable", never as the reader's mistake (F3-07).
 * - The email limit reads as "too many emails", and a reset only says "on
 *   its way" when Supabase took it: any refusal at all says otherwise
 *   (December audit, report 03).
 * - Sign-up links carry a token the site checks on a button press
 *   (`confirmEmail`), so they work in any browser; reset links stay the
 *   code kind (option 1, 6 Oct 2026) and `/auth/callback` says which kind
 *   failed.
 *
 * Supabase is stubbed, the way `sign-up-action.test.ts` stubs it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = {
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  resend: vi.fn(),
  verifyOtp: vi.fn(),
  exchangeCodeForSession: vi.fn(),
};
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: async () => ({ auth }) }));

class RedirectSentinel extends Error {
  constructor(public readonly path: string) {
    super(`redirect:${path}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new RedirectSentinel(path);
  },
}));

const { signUp, signIn, requestReset, resendConfirmation, confirmEmail } = await import(
  "@/app/(auth)/actions"
);
const { GET } = await import("@/app/auth/callback/route");
const { isAddressRefused, isRefusedAtSending, isUnavailable, isRateLimited } = await import(
  "@/lib/supabase/auth-errors"
);
const { t } = await import("@/lib/messages");

function fd(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

async function redirected(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (e) {
    if (e instanceof RedirectSentinel) return e.path;
    throw e;
  }
  throw new Error("expected a redirect, got a normal return");
}

/** What supabase-js hands back when the fetch itself fails. */
const NETWORK = { name: "AuthRetryableFetchError", status: 0, message: "fetch failed" };
/** A paused or broken project. */
const DOWN = { name: "AuthApiError", status: 503, message: "Service Unavailable" };
/** The project-wide email limit. */
const LIMIT = {
  name: "AuthApiError",
  status: 429,
  code: "over_email_send_rate_limit",
  message: "email rate limit exceeded",
};

beforeEach(() => {
  Object.values(auth).forEach((f) => f.mockReset());
  process.env.NEXT_PUBLIC_SITE_URL = "https://example.test";
});

describe("sorting Supabase's refusals", () => {
  it("counts a failed fetch, a 5xx and a non-JSON answer as unavailable", () => {
    expect(isUnavailable(NETWORK)).toBe(true);
    expect(isUnavailable(DOWN)).toBe(true);
    expect(isUnavailable({ name: "AuthUnknownError", message: "Unexpected token <" })).toBe(true);
  });

  it("does not count the reader's own mistakes as unavailable", () => {
    expect(isUnavailable(null)).toBe(false);
    expect(
      isUnavailable({ status: 400, code: "invalid_credentials", message: "Invalid login credentials" }),
    ).toBe(false);
    expect(isUnavailable({ status: 403, code: "otp_expired", message: "expired" })).toBe(false);
    expect(isUnavailable(LIMIT)).toBe(false);
  });

  it("knows the email limits", () => {
    expect(isRateLimited(LIMIT)).toBe(true);
    expect(isRateLimited({ status: 400, code: "over_request_rate_limit" })).toBe(true);
    expect(isRateLimited(DOWN)).toBe(false);
  });
});

describe("Supabase out of reach (F3-07)", () => {
  it("sign-in says accounts are unavailable, not that the password is wrong", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: NETWORK });
    const state = await signIn({}, fd({ email: "a@b.co", password: "a-long-password" }));
    expect(state.error).toBe(t("auth.error.unavailable"));
  });

  it("sign-up says accounts are unavailable, not that the email cannot be used", async () => {
    auth.signUp.mockResolvedValue({ data: { session: null }, error: DOWN });
    const state = await signUp({}, fd({ email: "a@b.co", password: "a-long-password" }));
    expect(state.error).toBe(t("auth.error.unavailable"));
    expect(state.sent).toBeUndefined();
  });

  it("sign-up over the email limit says so", async () => {
    auth.signUp.mockResolvedValue({ data: { session: null }, error: LIMIT });
    const state = await signUp({}, fd({ email: "a@b.co", password: "a-long-password" }));
    expect(state.error).toBe(t("auth.error.tooMany"));
  });
});

describe("sign-in over the limit on tries (BE-04, December audit)", () => {
  /** What Supabase answers when sign-ins and sign-ups pass their limit. */
  const TRIES = {
    name: "AuthApiError",
    status: 429,
    code: "over_request_rate_limit",
    message: "Request rate limit reached",
  };

  it("says too many tries, in the exact words, and not that the password is wrong", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: TRIES });
    const state = await signIn({}, fd({ email: "a@b.co", password: "a-long-password" }));
    expect(state.error).toBe("Too many tries. Wait a few minutes and try again.");
    expect(state.error).toBe(t("auth.error.tooManyTries"));
    expect(state.error).not.toBe(t("auth.error.signIn"));
    // About neither field, and no "send a new link" box: no email is involved.
    expect(state.field).toBeUndefined();
    expect(state.unconfirmed).toBeUndefined();
  });

  it("knows the limit by its status alone, or by its code alone", async () => {
    for (const error of [
      { name: "AuthApiError", status: 429, message: "Too Many Requests" },
      { name: "AuthApiError", status: 400, code: "over_request_rate_limit", message: "x" },
    ]) {
      auth.signInWithPassword.mockResolvedValue({ error });
      const state = await signIn({}, fd({ email: "a@b.co", password: "a-long-password" }));
      expect(state.error).toBe(t("auth.error.tooManyTries"));
    }
  });

  it("does not say 'too many emails': sign-in sends none", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: TRIES });
    const state = await signIn({}, fd({ email: "a@b.co", password: "a-long-password" }));
    expect(state.error).not.toBe(t("auth.error.tooMany"));
    expect(state.error).not.toMatch(/email/i);
  });

  it("a wrong password still reads as before, and so does an unconfirmed address", async () => {
    auth.signInWithPassword.mockResolvedValue({
      error: { status: 400, code: "invalid_credentials", message: "Invalid login credentials" },
    });
    expect((await signIn({}, fd({ email: "a@b.co", password: "wrong" }))).error).toBe(
      t("auth.error.signIn"),
    );
    auth.signInWithPassword.mockResolvedValue({
      error: { status: 400, code: "email_not_confirmed", message: "Email not confirmed" },
    });
    const unconfirmed = await signIn({}, fd({ email: "a@b.co", password: "a-long-password" }));
    expect(unconfirmed.error).toBe(t("auth.error.unconfirmed"));
    expect(unconfirmed.unconfirmed).toBe(true);
  });

  it("is not redirected anywhere: the reader stays on the form", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: TRIES });
    await expect(
      signIn({}, fd({ email: "a@b.co", password: "a-long-password", next: "/mpre/today" })),
    ).resolves.toEqual({ error: t("auth.error.tooManyTries") });
  });
});

describe("requestReset", () => {
  it("says 'on its way' when Supabase took it, and asks for the code kind of link", async () => {
    auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    const state = await requestReset({}, fd({ email: "a@b.co" }));
    expect(state).toEqual({ done: true, email: "a@b.co" });
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith("a@b.co", {
      redirectTo: "https://example.test/auth/callback?next=/reset/update",
    });
  });

  it("never says 'on its way' when nothing went out", async () => {
    auth.resetPasswordForEmail.mockResolvedValue({ data: null, error: NETWORK });
    const down = await requestReset({}, fd({ email: "a@b.co" }));
    expect(down.done).toBeUndefined();
    expect(down.error).toBe(t("auth.error.unavailable"));

    auth.resetPasswordForEmail.mockResolvedValue({ data: null, error: LIMIT });
    const limited = await requestReset({}, fd({ email: "a@b.co" }));
    expect(limited.done).toBeUndefined();
    expect(limited.error).toBe(t("auth.error.tooMany"));
  });

  it("refuses an empty address before calling Supabase", async () => {
    const state = await requestReset({}, fd({ email: "" }));
    expect(state.field).toBe("email");
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });
});

describe("requestReset: 'on its way' only when the email service took the request (report 03)", () => {
  const ON_ITS_WAY = "on its way";

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("refused at the moment of sending: the same answer as an address with no account", async () => {
    // Supabase gets as far as sending only when an account uses the address,
    // so any other answer here would tell a stranger that one does.
    auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    const unknown = await requestReset({}, fd({ email: "typo@example.com" }));
    for (const code of ["email_address_invalid", "email_address_not_authorized"]) {
      auth.resetPasswordForEmail.mockResolvedValue({
        data: null,
        error: { name: "AuthApiError", status: 400, code, message: 'Email address "typo@example.com" cannot be used' },
      });
      expect(await requestReset({}, fd({ email: "typo@example.com" })), code).toEqual(unknown);
    }
    // And that answer does not promise an email: it says "if".
    expect(t("auth.reset.sent")).toContain("If an account uses this address");
  });

  it("an address that is not the shape of one: said under the address, never 'on its way'", async () => {
    // Before December 2026 this refusal read "on its way".
    for (const error of [
      {
        name: "AuthApiError",
        status: 400,
        code: "validation_failed",
        message: "Unable to validate email address: invalid format",
      },
    ]) {
      auth.resetPasswordForEmail.mockResolvedValue({ data: null, error });
      const state = await requestReset({}, fd({ email: "typo@example.com" }));
      expect(state).toEqual({
        error: t("auth.error.email"),
        field: "email",
        // The reader's own typing, handed back so they can correct it.
        email: "typo@example.com",
      });
      expect(state.done).toBeUndefined();
    }
  });

  it("any other refusal: 'try again in a few minutes', never 'on its way'", async () => {
    for (const error of [
      { name: "AuthApiError", status: 403, code: "bad_jwt", message: "Invalid API key" },
      { name: "AuthApiError", status: 401, message: "Unauthorized" },
      { name: "AuthApiError", status: 422, code: "unexpected_failure", message: "x" },
      // The same code as a badly shaped address, but about our own request.
      {
        name: "AuthApiError",
        status: 400,
        code: "validation_failed",
        message: "PKCE flow requires code_challenge_method and code_challenge",
      },
      { name: "AuthApiError", status: 404, code: "something_new", message: "who knows" },
      // No status and no name, only a code: still a refusal.
      { code: "something_else", message: "odd" },
    ]) {
      auth.resetPasswordForEmail.mockResolvedValue({ data: null, error });
      const state = await requestReset({}, fd({ email: "a@b.co" }));
      expect(state, JSON.stringify(error)).toEqual({
        error: t("auth.error.unavailable"),
        email: "a@b.co",
      });
    }
  });

  it("no refusal that says nothing about an account ever reads 'on its way'", async () => {
    const refusals = [
      NETWORK,
      DOWN,
      LIMIT,
      { status: 400, code: "validation_failed", message: "bad email" },
      { status: 400, code: "captcha_failed", message: "captcha" },
      { status: 418, message: "teapot" },
      { message: "no status, no code" },
    ];
    for (const error of refusals) {
      auth.resetPasswordForEmail.mockResolvedValue({ data: null, error });
      const state = await requestReset({}, fd({ email: "a@b.co" }));
      expect(state.done, JSON.stringify(error)).toBeUndefined();
      expect(state.error, JSON.stringify(error)).toBeTruthy();
      expect(state.error).not.toContain(ON_ITS_WAY);
    }
    // And the sentence that does say it is the one a clean answer gets.
    expect(t("auth.reset.sent")).toContain(ON_ITS_WAY);
    auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    expect(await requestReset({}, fd({ email: "a@b.co" }))).toEqual({ done: true, email: "a@b.co" });
  });

  it("leaves one line in the logs for a refusal the screen does not explain, without the address", async () => {
    const logged = vi.mocked(console.error);
    auth.resetPasswordForEmail.mockResolvedValue({
      data: null,
      error: {
        name: "AuthApiError",
        status: 400,
        code: "email_address_invalid",
        message: 'Email address "typo@example.com" is invalid',
      },
    });
    await requestReset({}, fd({ email: "typo@example.com" }));
    expect(logged.mock.calls).toEqual([
      ["[obr-error] action=requestReset name=AuthApiError code=email_address_invalid message=Email address [removed]"],
    ]);

    // The two refusals that already had their own sentence write nothing.
    logged.mockClear();
    for (const error of [NETWORK, LIMIT]) {
      auth.resetPasswordForEmail.mockResolvedValue({ data: null, error });
      await requestReset({}, fd({ email: "a@b.co" }));
    }
    expect(logged).not.toHaveBeenCalled();
  });

  it("knows a refused address from a refused request", () => {
    // Known only at the moment of sending, so it would say who has an account.
    for (const code of ["email_address_invalid", "email_address_not_authorized"]) {
      expect(isAddressRefused({ status: 400, code, message: "x" })).toBe(false);
      expect(isRefusedAtSending({ status: 400, code, message: "x" })).toBe(true);
    }
    for (const error of [LIMIT, DOWN, null, { status: 400, code: "validation_failed", message: "bad email" }])
      expect(isRefusedAtSending(error)).toBe(false);
    expect(
      isAddressRefused({ status: 400, code: "validation_failed", message: "Unable to validate email address" }),
    ).toBe(true);
    expect(isAddressRefused({ status: 400, code: "validation_failed", message: "PKCE flow requires" })).toBe(false);
    expect(isAddressRefused({ status: 400, code: "validation_failed" })).toBe(false);
    expect(isAddressRefused(LIMIT)).toBe(false);
    expect(isAddressRefused(DOWN)).toBe(false);
    expect(isAddressRefused(null)).toBe(false);
  });
});

describe("resendConfirmation (F3-04)", () => {
  it("resends the sign-up link to the callback, with the destination kept", async () => {
    auth.resend.mockResolvedValue({ data: {}, error: null });
    const state = await resendConfirmation(
      {},
      fd({ email: "a@b.co", next: "/mpre/practice/misses" }),
    );
    expect(state).toEqual({ resent: true, email: "a@b.co" });
    expect(auth.resend).toHaveBeenCalledWith({
      type: "signup",
      email: "a@b.co",
      options: {
        emailRedirectTo: "https://example.test/auth/callback?next=%2Fmpre%2Fpractice%2Fmisses",
      },
    });
  });

  it("gives an unknown or already-confirmed address the same answer", async () => {
    auth.resend.mockResolvedValue({
      data: null,
      error: { status: 400, code: "validation_failed", message: "anything" },
    });
    const state = await resendConfirmation({}, fd({ email: "a@b.co" }));
    expect(state).toEqual({ resent: true, email: "a@b.co" });
  });

  it("says when Supabase is out of reach", async () => {
    auth.resend.mockResolvedValue({ data: null, error: DOWN });
    const state = await resendConfirmation({}, fd({ email: "a@b.co" }));
    expect(state.error).toBe(t("auth.error.unavailable"));
    expect(state.resent).toBeUndefined();
  });
});

describe("confirmEmail (the button on /auth/confirm)", () => {
  it("checks the token and goes on to the destination", async () => {
    auth.verifyOtp.mockResolvedValue({ data: {}, error: null });
    const path = await redirected(() =>
      confirmEmail(fd({ token_hash: "h", type: "email", next: "/mpre/practice/misses" })),
    );
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "h", type: "email" });
    expect(path).toBe("/mpre/practice/misses");
  });

  it("goes to Start when there is no destination, and never off-site", async () => {
    auth.verifyOtp.mockResolvedValue({ data: {}, error: null });
    expect(await redirected(() => confirmEmail(fd({ token_hash: "h", type: "email" })))).toBe(
      "/mpre/start",
    );
    expect(
      await redirected(() =>
        confirmEmail(fd({ token_hash: "h", type: "email", next: "https://evil.test/x" })),
      ),
    ).toBe("/mpre/start");
  });

  it("sends a used or expired link to sign-in with the sign-up box", async () => {
    auth.verifyOtp.mockResolvedValue({
      data: {},
      error: { status: 403, code: "otp_expired", message: "Email link is invalid or has expired" },
    });
    expect(
      await redirected(() =>
        confirmEmail(fd({ token_hash: "h", type: "email", next: "/mpre/practice/misses" })),
      ),
    ).toBe("/sign-in?error=link&kind=signup&next=%2Fmpre%2Fpractice%2Fmisses");
  });

  it("says unavailable when Supabase is out of reach", async () => {
    auth.verifyOtp.mockResolvedValue({ data: {}, error: NETWORK });
    expect(await redirected(() => confirmEmail(fd({ token_hash: "h", type: "email" })))).toBe(
      "/sign-in?error=unavailable",
    );
  });

  it("refuses a recovery token: reset links must stay the code kind", async () => {
    // A recovery session made by verifyOtp is recorded as "otp", so the
    // new-password page would ask for the forgotten password (option 1).
    expect(await redirected(() => confirmEmail(fd({ token_hash: "h", type: "recovery" })))).toBe(
      "/sign-in?error=link&kind=signup",
    );
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });
});

describe("/auth/callback", () => {
  const get = (q: string) => GET(new Request(`https://example.test/auth/callback?${q}`));
  const to = (r: Response) => {
    const u = new URL(r.headers.get("location")!);
    return u.pathname + u.search;
  };

  it("passes a sign-up token on to the confirm page without checking it", async () => {
    const r = await get("next=%2Fmpre%2Fstart&token_hash=abc&type=email");
    expect(to(r)).toBe("/auth/confirm?token_hash=abc&type=email&next=%2Fmpre%2Fstart");
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("never carries a hostile next on to the confirm page", async () => {
    const r = await get("next=https%3A%2F%2Fevil.test&token_hash=abc&type=email");
    expect(to(r)).toBe("/auth/confirm?token_hash=abc&type=email&next=%2Fmpre%2Fstart");
  });

  it("trades a code for a session and goes on", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    expect(to(await get("next=%2Freset%2Fupdate&code=c"))).toBe("/reset/update");
  });

  it("names a failed reset link as a reset link", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({
      error: { status: 400, code: "pkce_code_verifier_not_found", message: "x" },
    });
    expect(to(await get("next=%2Freset%2Fupdate&code=c"))).toBe(
      "/sign-in?error=link&kind=reset",
    );
    expect(to(await get("next=%2Freset%2Fupdate&error=access_denied"))).toBe(
      "/sign-in?error=link&kind=reset",
    );
  });

  it("names any other failed link as a sign-up link", async () => {
    // ...keeping where the reader was headed, for the new link's sake.
    expect(to(await get("next=%2Fmpre%2Fstart&error=access_denied"))).toBe(
      "/sign-in?error=link&kind=signup&next=%2Fmpre%2Fstart",
    );
    expect(to(await get(""))).toBe("/sign-in?error=link&kind=signup");
  });

  it("says unavailable when the code trade cannot reach Supabase", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: NETWORK });
    expect(to(await get("next=%2Freset%2Fupdate&code=c"))).toBe("/sign-in?error=unavailable");
  });
});
