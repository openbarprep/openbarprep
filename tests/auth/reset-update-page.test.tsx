/**
 * The new-password page itself (`/reset/update`), which Settings now links
 * to as "Change password" (F3-15).
 *
 * - With a session it shows the form, with the "Current password" box when
 *   the session did not come from the reset email.
 * - With no session it sends the reader to ask for a link, as before.
 * - With Supabase out of reach it says accounts are briefly unavailable
 *   instead of sending a reader with a good session to ask for a new link
 *   (Stage 3 check, finding 4).
 *
 * Supabase is stubbed; nothing here reaches it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

let answer: { data: { user: unknown }; error: unknown } = {
  data: { user: null },
  error: null,
};
let fromResetEmail = false;

vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: async () => ({ auth: { getUser: async () => answer } }),
}));
vi.mock("@/lib/supabase/recent-recovery", () => ({
  cameFromResetEmail: async () => fromResetEmail,
}));
vi.mock("@/app/(auth)/actions", () => ({ updatePassword: async () => ({}) }));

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

const { default: UpdatePassword } = await import("@/app/(auth)/reset/update/page");
const { t } = await import("@/lib/messages");

const saved: Record<string, string | undefined> = {};
const KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;

beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k];
    process.env[k] = "https://example.test";
  }
  answer = { data: { user: null }, error: null };
  fromResetEmail = false;
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

async function render(): Promise<string> {
  return renderToStaticMarkup(await UpdatePassword());
}

describe("the new-password page", () => {
  it("asks for the current password on an ordinary session (Settings' Change password)", async () => {
    answer = { data: { user: { id: "u1", email: "r@example.test" } }, error: null };
    const html = await render();
    expect(html).toContain(t("auth.update.title"));
    expect(html).toContain('id="current"');
    expect(html).toContain('id="password"');
  });

  it("does not ask for it straight from the reset email", async () => {
    answer = { data: { user: { id: "u1", email: "r@example.test" } }, error: null };
    fromResetEmail = true;
    expect(await render()).not.toContain('id="current"');
  });

  it("sends a reader with no session to ask for a link", async () => {
    answer = {
      data: { user: null },
      error: { name: "AuthSessionMissingError", status: 400, message: "Auth session missing!" },
    };
    await expect(render()).rejects.toEqual(new RedirectSentinel("/reset"));
  });

  it("says accounts are briefly unavailable when Supabase is out of reach", async () => {
    answer = {
      data: { user: null },
      error: { name: "AuthRetryableFetchError", status: 0, message: "fetch failed" },
    };
    const html = await render();
    expect(html).toContain(t("auth.error.unavailable"));
    expect(html).not.toContain('id="password"');
  });

  it("sends a keyless deployment to /reset without asking Supabase", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    await expect(render()).rejects.toEqual(new RedirectSentinel("/reset"));
  });
});
