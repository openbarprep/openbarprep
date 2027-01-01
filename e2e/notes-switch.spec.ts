import { test, expect, type Locator } from "@playwright/test";

/**
 * Short or full, on every chapter page: short first, the choice kept from page
 * to page and after a reload, and nothing else about the page changed by it.
 * Signed out; writes nothing but the reader's own cookie.
 */

/** Click until it takes: a click before React has the page is dropped. Clicking the pressed one again does nothing. */
async function choose(button: Locator) {
  await expect(async () => {
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true", { timeout: 3000 });
  }).toPass({ timeout: 20_000 });
}

for (const vp of [
  { name: "phone", width: 375, height: 812 },
  { name: "laptop", width: 1280, height: 800 },
]) {
  test.describe(`short and full, ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("short first; Full notes stays on from page to page, and Short comes back", async ({ page }) => {
      await page.goto("/mpre/chapters/7/7.1");
      const short = page.getByRole("button", { name: "Short", exact: true });
      const full = page.getByRole("button", { name: "Full notes" });
      const reading = page.locator(".sec-read");
      await expect(short).toHaveAttribute("aria-pressed", "true");
      await expect(reading).not.toContainText("Plain English");
      const shortLength = (await reading.innerText()).length;

      await choose(full);
      await expect(short).toHaveAttribute("aria-pressed", "false");
      await expect(page).toHaveURL("/mpre/chapters/7/7.1");
      await expect(page.getByRole("heading", { level: 1 })).toContainText("7.1");
      await expect(reading).toContainText("Plain English");
      expect((await reading.innerText()).length).toBeGreaterThan(shortLength);

      await page.getByRole("link", { name: /^Next/ }).click();
      await expect(page).toHaveURL("/mpre/chapters/7/7.2.1");
      await expect(full).toHaveAttribute("aria-pressed", "true");
      await page.reload();
      await expect(full).toHaveAttribute("aria-pressed", "true");

      await choose(short);
      await page.goto("/mpre/chapters/7/7.1");
      await expect(short).toHaveAttribute("aria-pressed", "true");
      await expect(reading).not.toContainText("Plain English");
    });

    test("the switch is on the chapter's first page and its checklist, and fits the screen", async ({ page }) => {
      for (const url of ["/mpre/chapters/7", "/mpre/chapters/7/7.1", "/mpre/chapters/7/close"]) {
        await page.goto(url);
        const group = page.getByRole("group", { name: "Length of this chapter" });
        await expect(group).toBeVisible();
        for (const b of await group.getByRole("button").all())
          expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
    });

    test("ticks on the short checklist are not ticks on the full one", async ({ page }) => {
      await page.goto("/mpre/chapters/7/close");
      const box = page.getByRole("checkbox").first();
      await expect(async () => {
        await box.check();
        await expect(box).toBeChecked({ timeout: 1000 });
      }).toPass({ timeout: 20_000 });
      const full = page.getByRole("button", { name: "Full notes" });
      await choose(full);
      await expect(page.getByRole("checkbox").first()).not.toBeChecked();
    });
  });
}
