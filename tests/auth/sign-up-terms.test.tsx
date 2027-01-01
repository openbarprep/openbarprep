/**
 * The sign-up form points to Terms and Privacy (F5-18 in the October audit,
 * Stage 6). An account was made with no pointer to the terms that govern it;
 * the links were only in the page footer.
 *
 * Rendered to a string with the query string stubbed; nothing reaches
 * Supabase.
 */
import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  redirect: () => {
    throw new Error("redirect");
  },
}));

const { SignUpForm } = await import("@/app/(auth)/sign-up/SignUpForm");

/** The page's text with the markup taken out, one space between words. */
function text(html: string): string {
  return html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
}

describe("the line under the sign-up button", () => {
  const html = renderToString(<SignUpForm />);

  it("reads as one sentence about the Terms and one about Privacy", () => {
    expect(text(html)).toContain(
      "By creating an account you agree to the Terms. Privacy says what we keep.",
    );
  });

  it("links both pages, in the same style as the sign-in link", () => {
    expect(html).toMatch(/<a class="underline" href="\/terms">Terms<\/a>/);
    expect(html).toMatch(/<a class="underline" href="\/privacy">Privacy<\/a>/);
  });

  it("sits under the button, inside the form", () => {
    const button = html.indexOf('type="submit"');
    const terms = html.indexOf('href="/terms"');
    expect(button).toBeGreaterThan(-1);
    expect(terms).toBeGreaterThan(button);
    expect(terms).toBeLessThan(html.indexOf("</form>"));
  });
});
