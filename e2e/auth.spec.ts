import { test, expect } from "@playwright/test";

// Runs only when E2E_EMAIL and E2E_PASSWORD are set; the owner creates one
// test user by signing up once.
test.skip(
  !process.env.E2E_EMAIL || !process.env.E2E_PASSWORD,
  "no test account configured",
);

test("sign in, see the shell, collapse it, sign out", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(process.env.E2E_EMAIL!);
  await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Today sends a reader with no plan to Start, so either URL is a signed-in
  // landing. Which one depends on whether this account has chosen a plan yet,
  // and that is not this spec's business.
  //
  // The wait is long on purpose: the landing is two round trips this site
  // does not control — Supabase checking the password, then Today reading the
  // reader's plan and their answers — and the default five seconds is about
  // the width of the first one alone. What is under test here is the shell.
  await expect(page).toHaveURL(/\/mpre\/(today|start)/, { timeout: 30_000 });
  // `exact: true`: since B2 in the pre-beta audit the sidebar also carries a
  // "Study aids" landmark (the five finished documents), and an inexact name
  // match reads "Study" as a substring of "Study aids" too — five links
  // becomes ten.
  await expect(
    page.getByRole("navigation", { name: "Study", exact: true }).getByRole("link"),
  ).toHaveCount(5);
  // The sidebar is server-rendered, so the button is on the page and clickable
  // before React has attached its handler to it. Locally hydration wins that
  // race; against a deployed worker it does not, and a click that lands first
  // goes nowhere at all - no request, and a wait for one that times out.
  //
  // So press until the press is acted on, the way `practice-account.spec.ts`
  // does with the card: the button flipping to "Expand sidebar" is client
  // state, so it only flips once React owns the element, and a second click
  // never happens after the first one lands. Nothing here reads React's
  // internals to find that out.
  //
  // The preference is also a cookie the browser is told to set over
  // `/api/prefs`; reloading before that answer lands would race the write, not
  // test it. The wait is armed before the first click so no answer is missed.
  const saved = page.waitForResponse((r) => r.url().includes("/api/prefs"));
  await expect(async () => {
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible({
      timeout: 2000,
    });
  }).toPass({ timeout: 30_000 });
  await saved;
  await page.reload();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  await page.goto("/mpre/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  // Signing out is the same kind of wait as signing in — Supabase ends the
  // session and the redirect follows — so it gets the same thirty seconds.
  // At the default five it was the one line of this file still failing a
  // full-suite run, where every other spec is on the dev server at once.
  await expect(page).toHaveURL("/", { timeout: 30_000 });
});
