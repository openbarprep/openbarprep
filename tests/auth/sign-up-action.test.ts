/**
 * `signUp` and `signIn`, with Supabase's "Confirm email" switch on.
 *
 * With that switch on, `signUp` no longer gets a session back for a fresh
 * address: Supabase is waiting on the reader to click the link it just
 * emailed. What is under test here is that we read `data.session` rather
 * than assume it, that the emailed link points back at our own callback
 * route (with `next` folded into it) rather than at the Supabase Site URL
 * root, and that an existing address gets the exact same answer as a new
 * one, so nothing about the form's response says which one happened.
 *
 * `signIn` gets one new branch: Supabase refuses an unconfirmed address with
 * its own error code, and that one case is allowed to say the address exists
 * (see the comment in actions.ts for why that trade is accepted).
 *
 * Supabase itself is never called. `supabaseServer()` is stubbed to hand
 * back an object we control, the way `tests/public/public-frame.test.tsx`
 * stubs the modules a Server Component would otherwise need a real backend
 * for.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

const signUpMock = vi.fn();
const signInWithPasswordMock = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: async () => ({
    auth: {
      signUp: signUpMock,
      signInWithPassword: signInWithPasswordMock,
    },
  }),
}));

/** What `redirect` does in Next: it never returns, it throws. */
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

const { signUp, signIn } = await import("@/app/(auth)/actions");

/** A redirect call, surfaced as a value instead of a caught throw. */
async function redirected(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    throw new Error("expected a redirect, got a normal return");
  } catch (e) {
    if (e instanceof RedirectSentinel) return e.path;
    throw e;
  }
}

function fd(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

beforeEach(() => {
  signUpMock.mockReset();
  signInWithPasswordMock.mockReset();
  process.env.NEXT_PUBLIC_SITE_URL = "https://example.test";
});

describe("signUp, with confirm email on", () => {
  it("returns sent, and asks for the callback route with the default next baked in", async () => {
    signUpMock.mockResolvedValue({ data: { session: null }, error: null });
    const state = await signUp(
      {},
      fd({ email: "reader@example.com", password: "a-long-password" }),
    );
    expect(state.sent).toBe(true);
    expect(signUpMock).toHaveBeenCalledTimes(1);
    const call = signUpMock.mock.calls[0][0];
    expect(call.email).toBe("reader@example.com");
    expect(call.password).toBe("a-long-password");
    expect(call.options.emailRedirectTo).toBe(
      "https://example.test/auth/callback?next=%2Fmpre%2Fstart",
    );
  });

  it("folds a `next` field into the callback link instead of the default", async () => {
    signUpMock.mockResolvedValue({ data: { session: null }, error: null });
    const state = await signUp(
      {},
      fd({
        email: "reader@example.com",
        password: "a-long-password",
        next: "/mpre/practice/misses",
      }),
    );
    expect(state.sent).toBe(true);
    const call = signUpMock.mock.calls[0][0];
    expect(call.options.emailRedirectTo).toBe(
      "https://example.test/auth/callback?next=%2Fmpre%2Fpractice%2Fmisses",
    );
  });

  it("gives an address that already has an account the same answer as a new one", async () => {
    // Supabase's shape for a repeat sign-up with confirmation on: a user with
    // no identities and no session, and no error. Anything other than
    // `sent` here would tell a stranger which addresses hold accounts.
    signUpMock.mockResolvedValue({
      data: { user: { id: "x", identities: [] }, session: null },
      error: null,
    });
    const state = await signUp(
      {},
      fd({ email: "taken@example.com", password: "a-long-password" }),
    );
    // Exactly what a new address gets: the flag, and the address it typed.
    expect(state).toEqual({ sent: true, email: "taken@example.com" });
  });

  it("never lets a hostile `next` into the emailed link", async () => {
    signUpMock.mockResolvedValue({ data: { session: null }, error: null });
    await signUp(
      {},
      fd({
        email: "reader@example.com",
        password: "a-long-password",
        next: "https://evil.test/phish",
      }),
    );
    const call = signUpMock.mock.calls[0][0];
    expect(call.options.emailRedirectTo).toBe(
      "https://example.test/auth/callback?next=%2Fmpre%2Fstart",
    );
  });

  it("redirects straight in when a session comes back (confirmation off, or already verified)", async () => {
    signUpMock.mockResolvedValue({
      data: { session: { access_token: "t" } },
      error: null,
    });
    const path = await redirected(() =>
      signUp(
        {},
        fd({
          email: "reader@example.com",
          password: "a-long-password",
          next: "/mpre/practice/misses",
        }),
      ),
    );
    expect(path).toBe("/mpre/practice/misses");
  });

  it("turns a provider error into the one sign-up refusal message", async () => {
    signUpMock.mockResolvedValue({
      data: { session: null },
      error: { status: 422, code: "user_already_exists", message: "User already registered" },
    });
    const state = await signUp(
      {},
      fd({ email: "reader@example.com", password: "a-long-password" }),
    );
    expect(state.error).toBe(
      "That email cannot be used to create an account. If it is yours, sign in or reset the password.",
    );
    expect(state.sent).toBeUndefined();
  });

  it("refuses a short password before ever calling Supabase", async () => {
    const state = await signUp(
      {},
      fd({ email: "reader@example.com", password: "short" }),
    );
    expect(state.field).toBe("password");
    expect(signUpMock).not.toHaveBeenCalled();
  });
});

describe("signIn", () => {
  it("names the unconfirmed case when Supabase's own code says so", async () => {
    signInWithPasswordMock.mockResolvedValue({
      error: { code: "email_not_confirmed", message: "Email not confirmed" },
    });
    const state = await signIn(
      {},
      fd({ email: "reader@example.com", password: "a-long-password" }),
    );
    expect(state.error).toBe(
      "Confirm your email first. The link is in the message we sent when you signed up, or send a new one below.",
    );
    // ...and the sign-in page shows the "send a new link" box for it.
    expect(state.unconfirmed).toBe(true);
  });

  it("keeps the generic message for every other refusal", async () => {
    signInWithPasswordMock.mockResolvedValue({
      error: { code: "invalid_credentials", message: "Invalid login credentials" },
    });
    const state = await signIn(
      {},
      fd({ email: "reader@example.com", password: "wrong" }),
    );
    expect(state.error).toBe("That email and password do not match.");
    expect(state.unconfirmed).toBeUndefined();
  });
});
