import { test, expect, type Page } from "@playwright/test";

/**
 * Stage 8 B, E5: the robot check (Cloudflare Turnstile) on the three forms
 * that make Supabase send an email, and not on sign-in. Run with Cloudflare's
 * TEST site key in the build (`NEXT_PUBLIC_TURNSTILE_SITE_KEY=
 * 1x00000000000000000000AA`; CI sets it), which always passes, or against the
 * live site with its real key.
 *
 * NO FORM IS SUBMITTED HERE. Pressing Create, Send the link or Send a new
 * link with a passing token would make Supabase email a real address. The
 * tests stop at "the widget is there and has handed the form a token".
 *
 * Signed out throughout; nothing here touches the database.
 */

const CHALLENGES = "https://challenges.cloudflare.com/";

/**
 * Against the live site the widget has the REAL key, and Cloudflare may ask a
 * headless test browser to prove itself instead of passing it, so there the
 * tests stop at "the widget is drawn". Locally and in CI (the test key) they
 * also wait for the token.
 */
const base = process.env.E2E_BASE_URL ?? "";
const realKey = base !== "" && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(base);

/** The widget box, its Cloudflare frame, and the token it puts in the form. */
async function expectWidget(page: Page, scope = page.locator("main")) {
  const box = scope.getByTestId("robot-check");
  await expect(box).toBeVisible();
  // The frame comes from Cloudflare: the script loaded and the content
  // policy let both the script and the frame through. Turnstile draws its
  // frame inside a closed shadow root, which no locator can enter, so the
  // page's list of frames is asked instead.
  await expect
    .poll(() => page.frames().filter((f) => f.url().startsWith(CHALLENGES)).length, { timeout: 20_000 })
    .toBeGreaterThanOrEqual(1);
  await expect(box.locator(":scope > div")).toHaveCount(1);
  const token = scope.locator('input[name="cf-turnstile-response"]');
  await expect(token).toHaveCount(1);
  if (realKey) return;
  // The test key always passes, without a click, and hands over a token.
  await expect(token).not.toHaveValue("", { timeout: 30_000 });
}

/** Content-policy refusals the browser reports, kept for the end of a test. */
function watchPolicy(page: Page) {
  const refused: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Refused to (load|frame|execute)/i.test(m.text())) refused.push(m.text());
  });
  return refused;
}

test("sign-up has the robot check, above the button", async ({ page }) => {
  const refused = watchPolicy(page);
  await page.goto("/sign-up");
  await expectWidget(page);
  const box = await page.getByTestId("robot-check").boundingBox();
  const button = await page.getByRole("button", { name: "Create the account" }).boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(button!.y);
  expect(refused).toEqual([]);
});

test("the reset request has the robot check", async ({ page }) => {
  const refused = watchPolicy(page);
  await page.goto("/reset");
  await expectWidget(page);
  await expect(page.getByRole("button", { name: "Send the link" })).toBeVisible();
  expect(refused).toEqual([]);
});

test("the 'send a new link' box has its own robot check, the sign-in form none", async ({ page }) => {
  await page.goto("/sign-in?resend=signup");
  const box = page.getByRole("region", { name: "Send a new confirmation link" });
  await expectWidget(page, box);
  // One widget on the page: the box's. The sign-in form above has none.
  await expect(page.getByTestId("robot-check")).toHaveCount(1);
});

test("the dead reset link's box has the robot check too", async ({ page }) => {
  await page.goto("/sign-in?error=link&kind=reset");
  const box = page.getByRole("region", { name: "Send a new reset link" });
  await expectWidget(page, box);
});

test("plain sign-in has no robot check and asks Cloudflare's challenge for nothing", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => {
    if (r.url().startsWith(CHALLENGES)) asked.push(r.url());
  });
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("robot-check")).toHaveCount(0);
  await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveCount(0);
  expect(asked).toEqual([]);
});

test("moving from sign-in to sign-up inside the site still draws the widget", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Create one" }).click();
  await expect(page).toHaveURL(/\/sign-up/);
  await expectWidget(page);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("the widget fits the column and the page does not scroll sideways", async ({ page }) => {
    await page.goto("/sign-up");
    await expectWidget(page);
    const box = (await page.getByTestId("robot-check").boundingBox())!;
    const field = (await page.getByLabel("Email").boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(300);
    expect(box.x).toBeGreaterThanOrEqual(field.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(field.x + field.width + 1);
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sideways).toBeLessThanOrEqual(0);
  });
});
