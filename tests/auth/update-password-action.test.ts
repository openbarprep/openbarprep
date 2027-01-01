/**
 * `updatePassword` (the new-password page): straight from the reset email it
 * needs only the new password, as before; any other session must give the
 * current one first. Supabase is stubbed, the way `sign-up-action.test.ts`
 * stubs it.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PasswordCheck } from "@/lib/supabase/check-password";

const updateUser = vi.fn();
const getUser = vi.fn();
let amr: unknown = undefined;

vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: async () => ({
    auth: {
      updateUser,
      getUser,
      getClaims: async () => ({ data: { claims: { amr } }, error: null }),
    },
  }),
}));

const checkPassword = vi.fn<(email: string, password: string) => Promise<PasswordCheck>>();
vi.mock("@/lib/supabase/check-password", () => ({
  checkPassword: (email: string, password: string) => checkPassword(email, password),
}));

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

const { updatePassword } = await import("@/app/(auth)/actions");
const { t } = await import("@/lib/messages");

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const NEW = "a-brand-new-password";

describe("updatePassword", () => {
  beforeEach(() => {
    updateUser.mockReset().mockResolvedValue({ error: null });
    getUser.mockReset().mockResolvedValue({ data: { user: { email: "reader@example.com" } } });
    checkPassword.mockReset();
    amr = undefined;
  });

  it("straight from the reset email: saves with the new password alone", async () => {
    amr = [{ method: "recovery", timestamp: Date.now() / 1000 - 60 }];
    await expect(updatePassword({}, form({ password: NEW }))).rejects.toEqual(
      new RedirectSentinel("/mpre/today"),
    );
    expect(checkPassword).not.toHaveBeenCalled();
    // Nothing else is asked of Supabase first, so an outage check can never
    // stand between a reset-email reader and the new password.
    expect(getUser).not.toHaveBeenCalled();
    expect(updateUser).toHaveBeenCalledWith({ password: NEW });
  });

  it("any other session: asks for the current password and changes nothing", async () => {
    amr = [{ method: "password", timestamp: Date.now() / 1000 - 60 }];
    expect(await updatePassword({}, form({ password: NEW }))).toEqual({
      error: t("auth.error.currentMissing"),
      field: "current",
    });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("an old reset-email session counts as any other session", async () => {
    amr = [{ method: "recovery", timestamp: Date.now() / 1000 - 3 * 3600 }];
    expect(await updatePassword({}, form({ password: NEW }))).toMatchObject({ field: "current" });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("refuses a wrong current password and changes nothing", async () => {
    checkPassword.mockResolvedValue("wrong");
    expect(await updatePassword({}, form({ password: NEW, current: "guess" }))).toEqual({
      error: t("auth.error.currentWrong"),
      field: "current",
    });
    expect(checkPassword).toHaveBeenCalledWith("reader@example.com", "guess");
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("does not call a right password wrong when the check cannot run", async () => {
    checkPassword.mockResolvedValue("unavailable");
    expect(await updatePassword({}, form({ password: NEW, current: "right" }))).toEqual({
      error: t("auth.error.currentCheck"),
      field: "current",
    });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("saves once the current password is right, and sends it to Supabase too", async () => {
    checkPassword.mockResolvedValue("ok");
    await expect(
      updatePassword({}, form({ password: NEW, current: "right" })),
    ).rejects.toEqual(new RedirectSentinel("/mpre/today"));
    // So Supabase's "Require current password" switch can refuse a direct call
    // without it, and accepts this one.
    expect(updateUser).toHaveBeenCalledWith({ password: NEW, current_password: "right" });
  });

  it("from the reset email, sends no current password (the reader may not know it)", async () => {
    amr = [{ method: "recovery", timestamp: Date.now() / 1000 - 60 }];
    await expect(updatePassword({}, form({ password: NEW }))).rejects.toBeInstanceOf(RedirectSentinel);
    expect(updateUser.mock.calls[0][0]).toEqual({ password: NEW });
  });

  it.each([
    ["same_password", "auth.error.samePassword", "password"],
    ["weak_password", "auth.error.weakPassword", "password"],
    ["reauthentication_needed", "auth.error.reauthNeeded", undefined],
    ["current_password_invalid", "auth.error.currentWrong", "current"],
    ["current_password_required", "auth.error.currentMissing", "current"],
    ["session_expired", "auth.error.linkExpired", undefined],
  ] as const)("Supabase's %s gets its own plain message", async (code, key, field) => {
    checkPassword.mockResolvedValue("ok");
    updateUser.mockResolvedValue({ error: { code, message: "x" } });
    const res = await updatePassword({}, form({ password: NEW, current: "right" }));
    expect(res).toEqual(field ? { error: t(key), field } : { error: t(key) });
  });

  it("still checks the new password's length first", async () => {
    expect(await updatePassword({}, form({ password: "short" }))).toEqual({
      error: t("auth.error.password"),
      field: "password",
    });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("Supabase out of reach: says so, rather than asking for the forgotten password", async () => {
    // getClaims fails too in an outage, so the session does not look like a
    // reset-email one; the reader must not be asked for the current password.
    amr = undefined;
    getUser.mockResolvedValue({
      data: { user: null },
      error: { name: "AuthRetryableFetchError", status: 0, message: "fetch failed" },
    });
    const state = await updatePassword({}, form({ password: NEW }));
    expect(state.error).toBe(t("auth.error.unavailable"));
    expect(updateUser).not.toHaveBeenCalled();
  });
});
