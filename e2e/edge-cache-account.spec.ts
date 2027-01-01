import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";

/**
 * The signed-in half of the edge copy's checks (F4-07): a reader who signs in
 * sees their own account on a reading page that a signed-out visitor had
 * just loaded from the copy. Writes nothing.
 *
 * In the `account` project (playwright.config.ts), because it signs in as the
 * shared test account. The `x-obr-cache` checks run only against a built
 * worker (E2E_BASE_URL set); against the dev server the page check alone runs.
 */
test.skip(
  !process.env.E2E_EMAIL || !process.env.E2E_PASSWORD,
  "no test account configured",
);

const built = !!process.env.E2E_BASE_URL;

test("after sign-in, a reading page shows the account, never the stored signed-out copy", async ({ page }) => {
  const path = "/mpre/chapters/4";
  if (built) {
    // Fill the copy as a signed-out visitor first.
    await page.request.get(path);
    await expect(async () => {
      const res = await page.request.get(path);
      expect(res.headers()["x-obr-cache"]).toBe("hit");
    }).toPass({ timeout: 15_000 });
  }

  await signIn(page);
  const res = await page.goto(path);
  expect(res?.status()).toBe(200);
  if (built) expect(res?.headers()["x-obr-cache"]).toBe("bypass");
  await expect(page.getByRole("link", { name: /^Account .*, Settings$/ })).toBeVisible();
  await expect(page.locator("header").getByRole("link", { name: "Sign in" })).toHaveCount(0);
});
