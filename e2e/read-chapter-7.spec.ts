import { test, expect } from "@playwright/test";

/**
 * The whole reason phase 2 exists: a visitor with no account lands on the home
 * page and reads a chapter end to end, clicking only what is on the screen.
 *
 * Every step goes through a control a reader can see — a link by its role and
 * its name — rather than `page.goto`, because the thing under test is that the
 * path forward is always there and always points at the right screen. The
 * other specs check the screens; this one checks the road between them.
 */

/** Chapter 7's seven sections, in reading order. */
const SECTIONS = ["7.1", "7.2.1", "7.2.2", "7.2.3", "7.3.1", "7.3.2", "7.3.3"];

test("a reader walks from home through chapter 7 to chapter 8", async ({ page }) => {
  // twelve pages, each drawn for the first time when `next dev` serves them
  test.setTimeout(90_000);
  await page.goto("/");
  await page.getByRole("link", { name: "Start reading" }).click();

  await expect(page).toHaveURL("/mpre/chapters");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chapters");

  // The whole row is the link, so its accessible name starts with the padded
  // chapter number: "07 Confidentiality: the duty and its exceptions ... Read".
  await page.getByRole("link", { name: /^07\b/ }).click();

  await expect(page).toHaveURL("/mpre/chapters/7");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Chapter 7");

  await page.getByRole("link", { name: /Start with 7\.1/ }).click();
  await expect(page).toHaveURL("/mpre/chapters/7/7.1");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("7.1");

  // Next, seven times: six more sections and then the close.
  for (const id of SECTIONS.slice(1)) {
    await page.getByRole("link", { name: /^Next/ }).click();
    await expect(page).toHaveURL(`/mpre/chapters/7/${id}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(id);
  }

  await page.getByRole("link", { name: /^Next/ }).click();
  await expect(page).toHaveURL("/mpre/chapters/7/close");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Night-before checklist");

  const boxes = page.getByRole("checkbox");
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await expect(boxes.nth(0)).toBeChecked();
  await expect(boxes.nth(1)).toBeChecked();

  await page.getByRole("link", { name: /^Next chapter/ }).click();
  await expect(page).toHaveURL("/mpre/chapters/8");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Chapter 8");
});
