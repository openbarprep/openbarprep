import { test, expect, type Page } from "@playwright/test";

/**
 * Progress, with an account behind it.
 *
 * Read-only from end to end: nothing here answers a question, rates a card,
 * ticks a row or saves a form, so the shared test account is left exactly as
 * it was found. What it pins is the shape of the page — the readiness number,
 * the five counts, the twelve subjects, the four conditions — not any
 * particular number in it, because the account's numbers move whenever
 * another spec in this project runs.
 *
 * Runs only when E2E_EMAIL and E2E_PASSWORD are set, the way the other
 * account specs do.
 */
test.skip(
  !process.env.E2E_EMAIL || !process.env.E2E_PASSWORD,
  "no test account configured",
);

async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(process.env.E2E_EMAIL!);
  await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Either landing counts as signed in: which one depends on whether this
  // account currently has a plan. See `plan-account.spec.ts` for the wait.
  await expect(page).toHaveURL(/\/mpre\/(today|start)/, { timeout: 30_000 });
}

test("Progress prints the readiness number, the five counts and the twelve subjects", async ({
  page,
}) => {
  // A sign-in and two page loads, each a round trip to an auth server and a
  // database that are not on this machine.
  test.setTimeout(120_000);
  await signIn(page);

  await page.goto("/mpre/progress");
  await expect(page).toHaveURL(/\/mpre\/progress$/);

  // The heading is the number itself, and the bar under it is twenty blocks.
  const heading = page.locator("h1.rdy-head");
  await expect(heading).toBeVisible();
  await expect(heading).toContainText(/Readiness|Ready\./);
  await expect(page.locator(".segbar i")).toHaveCount(20);
  await expect(page.locator('[role="progressbar"][aria-label="Readiness"]')).toHaveCount(
    1,
  );

  // Five counts, each a link to the screen that would move it.
  const counts = page.locator("a.prg-row");
  await expect(counts).toHaveCount(5);
  await expect(counts.nth(0)).toContainText("Chapters read");
  await expect(counts.nth(0)).toContainText(/\d+ of 24/);
  await expect(counts.nth(1)).toContainText("Rounds");
  await expect(counts.nth(1)).toContainText(/\d+ of 8/);
  await expect(counts.nth(2)).toContainText("Exams");
  await expect(counts.nth(2)).toContainText(/\d+ of 4/);
  await expect(counts.nth(3)).toContainText("Cards");
  await expect(counts.nth(3)).toContainText(/\d+ of 342 reviewed/);
  await expect(counts.nth(3)).toContainText(/\d+ due/);
  await expect(counts.nth(4)).toContainText("Misses");
  await expect(counts.nth(0)).toHaveAttribute("href", "/mpre/chapters");
  await expect(counts.nth(4)).toHaveAttribute("href", "/mpre/practice/misses");

  // Twelve subjects, in manifest order, each with its band and a bar.
  const subjects = page.locator(".prg-srow");
  await expect(subjects).toHaveCount(12);
  await expect(subjects.first()).toContainText("Regulation of the legal profession");
  await expect(subjects.first()).toContainText("6–12% of the exam");
  await expect(subjects.last()).toContainText("Judicial conduct");
  await expect(page.locator(".prg-bar")).toHaveCount(12);
  // Either a percentage or "not yet" — never an empty cell.
  await expect(subjects.first().locator(".prg-pct")).toHaveText(/%|not yet/);

  // And the four conditions that make a reader ready.
  const conditions = page.locator(".prg-cond");
  await expect(conditions).toHaveCount(4);
  await expect(conditions.nth(0)).toContainText("Every chapter read");
  await expect(conditions.nth(1)).toContainText("bank rounds finished");
  await expect(conditions.nth(2)).toContainText("practice exams sat");
  // Self-paced has no plan days to finish, and which of the two this account
  // is on is the other specs' business.
  await expect(conditions.nth(3)).toContainText(/plan finished|no plan to finish/);

  // The sidebar's Progress item is the current one on this screen. The
  // desktop nav, named: the mobile one carries the same links.
  await expect(
    page.locator('nav[aria-label="Study"] a[href="/mpre/progress"]'),
  ).toHaveAttribute("aria-current", "page");
});

test("Today prints the same readiness number Progress does", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);

  await page.goto("/mpre/progress");
  const onProgress = await page
    .locator('[role="progressbar"][aria-label="Readiness"]')
    .getAttribute("aria-valuenow");

  await page.goto("/mpre/today");
  // Today sends a reader with no plan to Start, and which of the two this
  // shared account is in depends on what the rest of the project has done to
  // it. With no Today there is no second number to compare.
  test.skip(!/\/mpre\/today$/.test(page.url()), "this account has no plan");
  const onToday = await page
    .locator('[role="progressbar"][aria-label="Readiness"]')
    .getAttribute("aria-valuenow");

  expect(onToday).toBe(onProgress);
  expect(Number(onToday)).toBeGreaterThanOrEqual(0);
  expect(Number(onToday)).toBeLessThanOrEqual(100);
});
