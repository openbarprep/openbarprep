/**
 * The Settings page, rendered on the server with the reader and the plan
 * read mocked. Nothing reaches Supabase or the database.
 *
 * F3-15: a signed-in reader gets a "Change password" link to the existing
 * new-password page (which asks for the current password on an ordinary
 * session). No email change yet.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

let user: { id: string; email: string } | null = null;

vi.mock("@/lib/supabase/server", () => ({
  currentUser: async () => user,
  hasSupabaseSession: () => !!user,
  supabaseServer: async () => ({}),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/app/(study)/[course]/enrollment-read", () => ({
  readEnrollment: async () => ({
    known: true,
    enrollment: { examDate: null, plan: "self-paced", planStart: "2026-10-01" },
  }),
  readDisplayName: async () => null,
  readTimezone: async () => "UTC",
}));

const { default: Settings } = await import("@/app/(study)/[course]/settings/page");

async function render(): Promise<string> {
  return renderToStaticMarkup(
    await Settings({ params: Promise.resolve({ course: "mpre" }) }),
  );
}

beforeEach(() => {
  user = { id: "u1", email: "reader@example.test" };
});

describe("Settings", () => {
  it("links to the new-password page as Change password", async () => {
    const html = await render();
    expect(html).toMatch(/<a[^>]*href="\/reset\/update"[^>]*>Change password<\/a>/);
  });

  it("offers no email change yet", async () => {
    expect(await render()).not.toMatch(/Change email/i);
  });

  it("shows no Change password link to a reader who is not signed in", async () => {
    user = null;
    expect(await render()).not.toContain('href="/reset/update"');
  });
});
