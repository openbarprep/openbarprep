import { test, expect } from "@playwright/test";

/**
 * Stage 3: what a reader sees when an emailed link fails, and the "send a
 * new link" boxes (audit C1, C8). No email is sent by any test here: the
 * boxes are checked for being there, never pressed, and the one call that
 * reaches Supabase is a confirmation check with a made-up token, which
 * Supabase refuses without emailing anyone.
 *
 * Alerts are looked for inside `main`: Next's own route announcer is an
 * empty `role="alert"` on every page.
 */

test("the confirm page checks nothing until the button is pressed", async ({ page }) => {
  await page.goto("/auth/confirm?token_hash=not-a-real-token&type=email&next=%2Fmpre%2Fstart");
  await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
  // Still here: loading the page used nothing up.
  await expect(page).toHaveURL(/\/auth\/confirm\?/);
  await page.getByRole("button", { name: "Finish and sign in" }).click();
  // A made-up token is a dead link: back to sign-in, sign-up kind.
  await expect(page).toHaveURL(/\/sign-in\?error=link&kind=signup/, { timeout: 30_000 });
  await expect(page.getByRole("main").getByRole("alert")).toContainText("confirmation link has expired");
  await expect(
    page.getByRole("heading", { name: "Send a new confirmation link" }),
  ).toBeVisible();
  await expect(page.getByLabel("Email to send it to")).toBeVisible();
});

test("a confirm link with no token says so", async ({ page }) => {
  await page.goto("/auth/confirm");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This link is incomplete");
  await expect(page.getByRole("button", { name: "Finish and sign in" })).toHaveCount(0);
});

test("a sign-up token arriving at the callback goes on to the confirm page", async ({
  page,
}) => {
  await page.goto("/auth/callback?next=%2Fmpre%2Fstart&token_hash=abc&type=email");
  await expect(page).toHaveURL(/\/auth\/confirm\?token_hash=abc&type=email&next=%2Fmpre%2Fstart/);
  await expect(page.getByRole("button", { name: "Finish and sign in" })).toBeVisible();
});

test("a dead reset link says why and offers a new reset link", async ({ page }) => {
  await page.goto("/auth/callback?next=%2Freset%2Fupdate&error=access_denied");
  await expect(page).toHaveURL(/\/sign-in\?error=link&kind=reset/);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("only in the browser where you asked");
  await expect(page.getByRole("heading", { name: "Send a new reset link" })).toBeVisible();
  // The sign-in form is still there, with its own Email field.
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
});

test("Supabase out of reach reads as unavailable, not as the reader's fault", async ({
  page,
}) => {
  await page.goto("/sign-in?error=unavailable");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Accounts are briefly unavailable");
  await expect(page.getByRole("heading", { name: /Send a new/ })).toHaveCount(0);
});

test("the reset page says the link opens only in this browser", async ({ page }) => {
  await page.goto("/reset");
  await expect(page.getByText("Open the link in this browser, on this device.")).toBeVisible();
});
