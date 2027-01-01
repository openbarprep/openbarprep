import { test, expect } from "@playwright/test";

/**
 * The three screens that hold the course together: the map, a chapter landing,
 * and the chapter close. All read signed out.
 */
test.describe("chapter map, landing and close", () => {
  test("the map lists every chapter under its subject", async ({ page }) => {
    await page.goto("/mpre/chapters");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chapters");
    await expect(page.getByText("Client confidentiality")).toBeVisible();
    // The manifest once lost everything after the first comma of this subject
    // to an unquoted YAML flow mapping, and the map printed "Competence".
    await expect(
      page.getByText("Competence, legal malpractice, and other civil liability"),
    ).toBeVisible();

    const rows = page.locator(".chrow");
    await expect(rows).toHaveCount(24);
    await expect(rows.first()).toHaveAttribute("href", "/mpre/chapters/1");
  });

  test("the chapter landing lists its sections and points at the first", async ({
    page,
  }) => {
    await page.goto("/mpre/chapters/7");

    await expect(page.getByRole("heading", { level: 1 })).toContainText("Chapter 7");
    await expect(page.getByRole("link", { name: /7\.1/ }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Start with 7\.1/ })).toHaveAttribute(
      "href",
      "/mpre/chapters/7/7.1",
    );
  });

  test("the close ticks boxes and leads to the next chapter", async ({ page }) => {
    await page.goto("/mpre/chapters/7/close");

    const boxes = page.getByRole("checkbox");
    expect(await boxes.count()).toBeGreaterThanOrEqual(5);
    await expect(boxes.first()).not.toBeChecked();
    await boxes.first().check();
    await expect(boxes.first()).toBeChecked();

    await expect(page.getByRole("link", { name: /^Next chapter/ })).toHaveAttribute(
      "href",
      "/mpre/chapters/8",
    );
  });

  test("a chapter that does not exist is a 404", async ({ page }) => {
    expect((await page.goto("/mpre/chapters/99"))?.status()).toBe(404);
    expect((await page.goto("/mpre/chapters/99/close"))?.status()).toBe(404);
  });
});
