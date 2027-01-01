/**
 * Stage 4b, the auth pieces (October audit F3-18, F3-19).
 *
 * - The links between Sign in, Sign up and Reset keep `next`, so a reader
 *   who arrived from a question's prompt comes back to the question.
 * - Sign out ends this device's session only.
 *
 * The forms are rendered to a string with the query string stubbed; the
 * actions are stubbed so nothing reaches Supabase.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";

let query = new URLSearchParams();
const signOutSpy = vi.fn();

class RedirectSentinel extends Error {
  constructor(public readonly path: string) {
    super(`redirect:${path}`);
  }
}
vi.mock("next/navigation", () => ({
  useSearchParams: () => query,
  redirect: (path: string) => {
    throw new RedirectSentinel(path);
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: async () => ({ auth: { signOut: signOutSpy } }),
}));

const { SignInForm } = await import("@/app/(auth)/sign-in/SignInForm");
const { SignUpForm } = await import("@/app/(auth)/sign-up/SignUpForm");
const { ResetForm } = await import("@/app/(auth)/reset/ResetForm");
const { signOut } = await import("@/app/(auth)/actions");

/** Every `href` on the rendered page, in order. */
function hrefs(html: string): string[] {
  return [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
}

const NEXT = "/mpre/chapters/7/7.1";
const ENC = encodeURIComponent(NEXT);

beforeEach(() => {
  query = new URLSearchParams();
  signOutSpy.mockReset();
});

describe("F3-18: the three links keep `next`", () => {
  it("Sign in → Reset and Sign in → Sign up carry it", () => {
    query = new URLSearchParams({ next: NEXT });
    const links = hrefs(renderToString(<SignInForm />));
    expect(links).toContain(`/reset?next=${ENC}`);
    expect(links).toContain(`/sign-up?next=${ENC}`);
  });

  it("Sign up → Sign in carries it", () => {
    query = new URLSearchParams({ next: NEXT });
    expect(hrefs(renderToString(<SignUpForm />))).toContain(`/sign-in?next=${ENC}`);
  });

  it("Reset → Back to sign in hands it back", () => {
    query = new URLSearchParams({ next: NEXT });
    expect(hrefs(renderToString(<ResetForm />))).toContain(`/sign-in?next=${ENC}`);
  });

  it("adds nothing when there is no `next`", () => {
    const links = [
      ...hrefs(renderToString(<SignInForm />)),
      ...hrefs(renderToString(<SignUpForm />)),
      ...hrefs(renderToString(<ResetForm />)),
    ];
    expect(links).toEqual(expect.arrayContaining(["/reset", "/sign-up", "/sign-in"]));
    expect(links.some((h) => h.includes("next="))).toBe(false);
  });

  it("drops a `next` that points off the site rather than passing it on", () => {
    query = new URLSearchParams({ next: "https://evil.example/" });
    const links = hrefs(renderToString(<SignInForm />));
    expect(links).toContain("/reset");
    expect(links).toContain("/sign-up");
    expect(links.some((h) => h.includes("evil"))).toBe(false);
  });
});

describe("F3-19: Sign out", () => {
  it("signs out this device only, then goes home", async () => {
    await expect(signOut()).rejects.toEqual(new RedirectSentinel("/"));
    expect(signOutSpy).toHaveBeenCalledWith({ scope: "local" });
  });
});
