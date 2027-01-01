/**
 * `deleteAccountAction` asks for the account's password (audit finding
 * F5-06), so an open session or a stolen cookie is not enough to wipe an
 * account. Supabase and the database are never called: the modules that
 * would reach them are stubbed, the way `tests/auth/sign-up-action.test.ts`
 * stubs them.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PasswordCheck } from "@/lib/supabase/check-password";

const deleteUser = vi.fn();
const signOut = vi.fn();
const checkPassword = vi.fn<(email: string, password: string) => Promise<PasswordCheck>>();
let user: { id: string; email?: string } | null = null;

vi.mock("@/lib/supabase/server", () => ({
  currentUser: async () => user,
  supabaseServer: async () => ({ auth: { signOut } }),
}));
vi.mock("@/lib/supabase/check-password", () => ({
  checkPassword: (email: string, password: string) => checkPassword(email, password),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/study/repo", () => ({ drizzleRepo: () => ({ deleteUser }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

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

const { deleteAccountAction } = await import("@/app/(study)/[course]/actions");
const { DELETE_MESSAGES } = await import("@/components/plan/delete-state");

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

describe("deleteAccountAction", () => {
  beforeEach(() => {
    user = { id: "u1", email: "reader@example.com" };
    deleteUser.mockReset();
    signOut.mockReset();
    checkPassword.mockReset();
  });

  it("refuses a signed-out visitor", async () => {
    user = null;
    expect(await deleteAccountAction({}, form({ password: "x", confirm: "delete" }))).toEqual({
      error: DELETE_MESSAGES.signedOut,
    });
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("asks for the password before anything else, and deletes nothing", async () => {
    expect(await deleteAccountAction({}, form({ confirm: "delete" }))).toEqual({
      error: DELETE_MESSAGES.password,
      field: "password",
    });
    expect(checkPassword).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("still asks for the word, under its own box", async () => {
    expect(await deleteAccountAction({}, form({ password: "right-password", confirm: "" }))).toEqual({
      error: DELETE_MESSAGES.confirm,
      field: "confirm",
    });
    expect(checkPassword).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("refuses a wrong password and deletes nothing", async () => {
    checkPassword.mockResolvedValue("wrong");
    expect(
      await deleteAccountAction({}, form({ password: "guess", confirm: "delete" })),
    ).toEqual({ error: DELETE_MESSAGES.wrongPassword, field: "password" });
    expect(checkPassword).toHaveBeenCalledWith("reader@example.com", "guess");
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("does not call a right password wrong when the check cannot run", async () => {
    checkPassword.mockResolvedValue("unavailable");
    expect(
      await deleteAccountAction({}, form({ password: "right-password", confirm: "delete" })),
    ).toEqual({ error: DELETE_MESSAGES.checkFailed, field: "password" });
    expect(deleteUser).not.toHaveBeenCalled();
  });

  // F3-16: the reader lands on a page that says the account is gone, not on
  // the home page with nothing said.
  it("deletes, signs out and lands on the account-deleted page with the right password", async () => {
    checkPassword.mockResolvedValue("ok");
    await expect(
      deleteAccountAction({}, form({ password: "  right-password ", confirm: "delete" })),
    ).rejects.toEqual(new RedirectSentinel("/account-deleted"));
    // Trimmed the same way the sign-in form trims it.
    expect(checkPassword).toHaveBeenCalledWith("reader@example.com", "right-password");
    expect(deleteUser).toHaveBeenCalledWith("u1");
    expect(signOut).toHaveBeenCalled();
  });

  it("deletes before it signs out, so the cookie still proves who is being deleted", async () => {
    checkPassword.mockResolvedValue("ok");
    const order: string[] = [];
    deleteUser.mockImplementation(async () => {
      order.push("delete");
    });
    signOut.mockImplementation(async () => {
      order.push("signOut");
    });
    await expect(
      deleteAccountAction({}, form({ password: "right-password", confirm: "delete" })),
    ).rejects.toBeInstanceOf(RedirectSentinel);
    expect(order).toEqual(["delete", "signOut"]);
  });

  it("says so, stays signed in and goes nowhere when the delete itself fails", async () => {
    checkPassword.mockResolvedValue("ok");
    deleteUser.mockRejectedValue(new Error("connection terminated"));
    expect(
      await deleteAccountAction({}, form({ password: "right-password", confirm: "delete" })),
    ).toEqual({ error: DELETE_MESSAGES.save });
    expect(signOut).not.toHaveBeenCalled();
  });

  it("checks the password of the account in the session, never one named in the form", async () => {
    checkPassword.mockResolvedValue("wrong");
    await deleteAccountAction(
      {},
      form({ password: "guess", confirm: "delete", email: "someone-else@example.com" }),
    );
    expect(checkPassword).toHaveBeenCalledWith("reader@example.com", "guess");
  });
});
