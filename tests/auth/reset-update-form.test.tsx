/**
 * The new-password form shows the "Current password" box when the page
 * asked for it, and also when a save comes back asking for it (the page
 * decided on load; the 30 minutes may have run out since). Without the
 * second case the message had no field to sit under and nothing appeared.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

let state: Record<string, unknown> = {};
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  useActionState: () => [state, () => {}, false],
}));
vi.mock("@/app/(auth)/actions", () => ({ updatePassword: async () => ({}) }));

const { ResetUpdateForm } = await import("@/app/(auth)/reset/update/ResetUpdateForm");

describe("ResetUpdateForm", () => {
  it("no box straight from the reset email", () => {
    state = {};
    expect(renderToStaticMarkup(<ResetUpdateForm />)).not.toContain('id="current"');
  });

  it("the box when the page asks for it", () => {
    state = {};
    expect(renderToStaticMarkup(<ResetUpdateForm askCurrent />)).toContain('id="current"');
  });

  it("the box, with its message, when the save asks for it", () => {
    state = { error: "Enter your current password.", field: "current" };
    const html = renderToStaticMarkup(<ResetUpdateForm />);
    expect(html).toContain('id="current"');
    expect(html).toContain("Enter your current password.");
  });
});
