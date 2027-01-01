import { test, expect } from "@playwright/test";

/**
 * The exams with no account.
 *
 * The LIST is public (F3-20 in the October audit): a visitor sees the four
 * papers, what each one is, and one line saying that sitting a timed paper
 * online needs a free account and that the same papers are a free PDF on
 * Downloads. A paper and its results are not: a sitting is a row and a clock,
 * and neither has anywhere to live without an account. Those two URLs are
 * behind the middleware, and this spec asserts the redirect for them.
 */
/** Every row's way on (W1 in the December audit): an account, then back here. */
const SIGN_UP = `/sign-up?next=${encodeURIComponent("/mpre/exams")}`;

test.describe("exams, signed out", () => {
  test("the list shows the four papers, and says what an account is for", async ({
    page,
  }) => {
    await page.goto("/mpre/exams");
    await expect(page).toHaveURL(/\/mpre\/exams$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Exams" }),
    ).toBeVisible();

    // Four papers, each named and each sixty questions in a hundred and
    // twenty minutes. No state on any of them, since there is no reader to
    // read: where the state would be is the way to an account.
    const rows = page.locator(".exam-row");
    await expect(rows).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      await expect(rows.nth(i)).toContainText(`Practice exam ${i + 1}`);
      await expect(rows.nth(i)).toContainText(/60 q\s*·\s*120 min/);
    }
    for (let i = 0; i < 4; i++)
      await expect(
        rows.nth(i).getByRole("link", { name: "create a free account" }),
      ).toHaveAttribute("href", SIGN_UP);

    const line = page.locator(".exam-visitor");
    await expect(line).toContainText(
      "Sitting a timed paper online needs a free account. The four papers are also a free PDF.",
    );
    await expect(line.getByRole("link").first()).toHaveText("Create a free account");
    await expect(line.getByRole("link").first()).toHaveAttribute("href", SIGN_UP);
    await expect(line.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      `/sign-in?next=${encodeURIComponent("/mpre/exams")}`,
    );
    await expect(line.getByRole("link", { name: "Downloads" })).toHaveAttribute(
      "href",
      "/mpre/downloads",
    );
  });

  test("pressing a row opens the sign-up form", async ({ page }) => {
    await page.goto("/mpre/exams");
    await page.getByRole("link", { name: "Practice exam 1", exact: true }).click();
    await expect(page).toHaveURL(SIGN_UP);
    await expect(
      page.getByRole("heading", { level: 1, name: "Create a free account" }),
    ).toBeVisible();
  });

  test("the Downloads link lands on the page with the exam PDF on it", async ({
    page,
  }) => {
    await page.goto("/mpre/exams");
    await page
      .locator(".exam-visitor")
      .getByRole("link", { name: "Downloads" })
      .click();
    await expect(page).toHaveURL(/\/mpre\/downloads$/);
    await expect(
      page.locator('a[href="/files/mpre/04-PRACTICE-EXAMS.pdf"]'),
    ).toHaveCount(1);
  });

  for (const path of ["/mpre/exams/1", "/mpre/exams/1/results"]) {
    test(`${path} tells a visitor what it is, and remembers where`, async ({
      page,
    }) => {
      await page.goto(path);
      await expect(page).toHaveURL(
        `/account?next=${encodeURIComponent(path)}`,
      );
      await expect(page.getByRole("heading", { level: 1, name: "Exams" })).toBeVisible();
      await expect(
        page.getByRole("main").getByRole("link", { name: "Create a free account" }),
      ).toHaveAttribute("href", `/sign-up?next=${encodeURIComponent(path)}`);
    });
  }
});
