/**
 * F3-16 in the October audit: after "Delete my account" the reader lands on
 * a small page that says the account is gone. These pin what it says, that
 * it stays out of search results and the sitemap, and that the page itself
 * reads no cookie, no header and no query string, so the home page did not
 * have to start reading one to say one sentence.
 *
 * No account is created or deleted anywhere in this file; the action's own
 * test is `tests/study/delete-account-action.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import AccountDeleted, * as page from "@/app/(public)/account-deleted/page";
import sitemap from "@/app/sitemap";

const SOURCE = readFileSync("src/app/(public)/account-deleted/page.tsx", "utf8");

describe("the account-deleted page", () => {
  const html = renderToString(<AccountDeleted />);

  it("says the account and everything saved with it are gone", () => {
    expect(html).toContain("Your account and everything saved with it have been deleted.");
    expect(html).toContain('role="status"');
  });

  it("offers the way on, and nothing that needs an account", () => {
    expect(html).toContain('href="/"');
    expect(html).not.toContain("/sign-in");
    expect(html).not.toContain("/settings");
  });

  it("is kept out of search results and out of the sitemap", () => {
    expect(page.metadata.robots).toEqual({ index: false });
    expect(sitemap().some((e) => e.url.endsWith("/account-deleted"))).toBe(false);
  });

  it("reads nothing per request itself, and sets no dynamic flag", () => {
    expect("dynamic" in page).toBe(false);
    expect(SOURCE).not.toMatch(/next\/headers|searchParams|cookies\(|headers\(/);
  });

  it("is written without em dashes", () => {
    expect(html).not.toContain("—");
  });
});
