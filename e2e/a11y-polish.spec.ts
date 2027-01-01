import { test, expect, type Page } from "@playwright/test";
import { fullNotes } from "./helpers";

/**
 * Stage 8 A1 (9 October): the accessibility and polish items from part 2 of
 * the October audit (F2-05 to F2-25), and the diagram's big view on a laptop.
 * All signed out; nothing here writes to the database. The theme tests write
 * the `obr-theme` cookie of their own throwaway browser context and nothing
 * else.
 */

const BAR = /rgb\(194, 132, 26\)/; // --sig, the focus ring

/** Start the browser with a theme saved, the way a returning reader has one. */
async function saveTheme(page: Page, baseURL: string | undefined, value: "light" | "dark") {
  await page.context().addCookies([{ name: "obr-theme", value, url: baseURL ?? "http://localhost:3000" }]);
}

async function themeOf(page: Page) {
  return page.evaluate(() => document.documentElement.dataset.theme ?? null);
}

test.describe("the 404 (F2-11)", () => {
  for (const path of ["/this-page-is-not-here", "/mpre/chapters/99"]) {
    test(`${path} is a 404 with the dark theme, the full menu and its title`, async ({ page, baseURL }) => {
      await saveTheme(page, baseURL, "dark");
      const res = await page.goto(path);
      expect(res?.status()).toBe(404);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page does not exist.");
      await expect.poll(() => themeOf(page)).toBe("dark");
      await expect(page).toHaveTitle("Not found · Open Bar Prep");
      const nav = page.getByRole("navigation", { name: "Site" });
      await expect(nav.getByRole("link", { name: "Downloads" })).toHaveAttribute("href", "/mpre/downloads");
      await expect(page.getByRole("button", { name: "Dark", exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("footer.pubfoot")).toBeVisible();
    });
  }

  test("a light reader gets the light 404", async ({ page, baseURL }) => {
    await saveTheme(page, baseURL, "light");
    await page.goto("/this-page-is-not-here");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect.poll(() => themeOf(page)).toBe("light");
  });
});

test.describe("the theme switch (F2-06, F2-25)", () => {
  test("the house bar has it, it is named Dark, and pressing it keeps the choice", async ({ page }) => {
    await page.goto("/about");
    const dark = page.getByRole("button", { name: "Dark", exact: true });
    await expect(dark).toHaveAttribute("aria-pressed", (await themeOf(page)) === "dark" ? "true" : "false");
    const before = await themeOf(page);
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/prefs"));
    await dark.click();
    await saved;
    const after = before === "dark" ? "light" : "dark";
    expect(await themeOf(page)).toBe(after);
    await expect(dark).toHaveAttribute("aria-pressed", after === "dark" ? "true" : "false");
    await page.reload();
    expect(await themeOf(page)).toBe(after);
  });

  test("the course header's switch has no hidden name and says whether dark is on", async ({ page, baseURL }) => {
    await saveTheme(page, baseURL, "light");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/mpre/chapters");
    const dark = page.locator("header").getByRole("button", { name: "Dark", exact: true });
    await expect(dark).toHaveAttribute("aria-pressed", "false");
    await expect(dark).not.toHaveAttribute("aria-label", /.*/);
    await dark.click();
    await expect(dark).toHaveAttribute("aria-pressed", "true");
    await expect(dark).toHaveText("Dark");
  });

  // Signed in the line is a link to Settings (F2-05; `theme-switch.test.tsx`
  // holds that). A visitor has no Settings, so nothing is said (December 2026).
  test("a visitor is not told to set an exam date in Settings", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/mpre/chapters");
    await expect(page.locator("header").getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(page.getByText("Set your exam date")).toHaveCount(0);
  });

  // W9 in the December audit: it kept the first page opened.
  test("the header's Sign in comes back to the page the reader is on now", async ({ page }) => {
    await page.goto("/mpre/chapters");
    const signIn = page.locator("header").getByRole("link", { name: "Sign in" });
    await expect(signIn).toHaveAttribute("href", "/sign-in?next=%2Fmpre%2Fchapters");
    await page.locator(".chrow").first().click();
    await expect(page).toHaveURL(/\/mpre\/chapters\/1$/);
    await expect(signIn).toHaveAttribute("href", "/sign-in?next=%2Fmpre%2Fchapters%2F1");
  });
});

test.describe("controls you can see (F2-07, F2-08)", () => {
  test("a form field is a --g500 box and keeps the amber focus ring", async ({ page, baseURL }) => {
    await saveTheme(page, baseURL, "light");
    await page.goto("/sign-in");
    const email = page.getByLabel("Email");
    await expect(email).toHaveCSS("border-top-color", "rgb(128, 128, 128)");
    await expect(email).toHaveCSS("border-left-width", "1px");
    await email.focus();
    await expect(email).toHaveCSS("outline-style", "solid");
    await expect(email).toHaveCSS("outline-color", BAR);
  });

  test("a checklist box has a --g500 edge", async ({ page, baseURL }) => {
    await saveTheme(page, baseURL, "light");
    await page.goto("/mpre/chapters/6/close");
    await expect(page.locator(".tick input").first()).toHaveCSS("border-top-color", "rgb(128, 128, 128)");
  });
});

test.describe("keyboard and screen reader (F2-09, F2-10, F2-13, F2-19)", () => {
  test("a table that scrolls sideways is a named stop", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/mpre/chapters/13/13.2.5");
    const box = page.getByRole("region", { name: "Table, scrolls sideways" }).first();
    await expect(box).toHaveAttribute("tabindex", "0");
    await box.focus();
    await expect(box).toBeFocused();
  });

  // From 7 Nov 2026 the explanation ends with "Report a problem with this
  // question", so Tab reaches that link first, then Next question.
  test("after Check, focus is on the explanation, then Tab reaches the report link and Next question", async ({ page }) => {
    await page.goto("/mpre/chapters/7/7.1");
    const card = page.locator(".qp").first();
    await card.scrollIntoViewIfNeeded();
    await card.getByRole("radio").first().click();
    await card.getByRole("button", { name: "Check" }).focus();
    await page.keyboard.press("Enter");
    await expect(card.locator(".qp-expl")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(card.getByRole("link", { name: "Report a problem with this question" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(card.getByRole("button", { name: "Next question" })).toBeFocused();
  });

  // Check round 1, must-fix 1: the focus move above used to scroll the page
  // so the marked choices went off the top of the window, for a click or a
  // tap as much as for a key (a click on Check puts the focus in the card).
  for (const width of [375, 1280]) {
    test(`at ${width}, Check does not scroll the page, and focus is on the explanation`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 768 ? 812 : 800 });
      await page.goto("/mpre/chapters/7/7.1");
      const card = page.locator(".qp").first();
      const first = card.getByRole("radio").first();
      const check = card.getByRole("button", { name: "Check" });
      await first.scrollIntoViewIfNeeded();
      await first.click();
      // Check in view before the reading, so the click itself has nothing to scroll.
      await check.scrollIntoViewIfNeeded();
      const before = await page.evaluate(() => window.scrollY);
      await check.click();
      await expect(card.locator(".qp-expl")).toBeFocused();
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => window.scrollY)).toBe(before);
      const box = await first.boundingBox();
      expect(box!.y).toBeGreaterThanOrEqual(0);
    });
  }

  test("the flashcard page has an h1", async ({ page }) => {
    await page.goto("/mpre/practice/cards/ch-1");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Flashcards: Chapter 1 · /);
  });

  test("row links are named by number and title", async ({ page }) => {
    await page.goto("/mpre/chapters");
    await expect(
      page.getByRole("link", { name: "01 Admission, discipline, and reporting", exact: true }),
    ).toHaveAttribute("href", "/mpre/chapters/1");
    await page.goto("/mpre/practice");
    await expect(
      page.getByRole("link", { name: "R1 Confidentiality and privilege", exact: true }),
    ).toHaveAttribute("href", "/mpre/practice/rounds/1");
    await page.goto("/mpre/downloads");
    await expect(page.getByRole("link", { name: /^01 Book Download$/i })).toHaveAttribute(
      "href",
      "/files/mpre/01-BOOK.pdf",
    );
  });
});

test.describe("a card back (F2-21)", () => {
  test("says where it comes from once, and links there", async ({ page }) => {
    await page.goto("/mpre/practice/cards/ch-1");
    const player = page.locator(".cp");
    await expect(player.locator(".cp-lab")).toHaveText(/Card 1 of/);
    // Space turns the card, once the page's keys are listening.
    await expect(async () => {
      await page.keyboard.press("Space");
      await expect(player.locator(".cp-back")).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    await expect(player.locator(".cp-back-body")).not.toContainText("(Chapter 1, section");
    const ptr = player.locator(".cp-ptr a");
    await expect(ptr).toHaveAttribute("href", /^\/mpre\/chapters\/1\/1\.\d/);
    await expect(ptr).toHaveText(/^Chapter 1 · Section 1\./);
  });
});

test.describe("on a phone (F2-12, F2-16, F2-23)", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("tab labels are 12px and the account tabs carry a lock", async ({ page }) => {
    await page.goto("/mpre/chapters");
    const bar = page.getByRole("navigation", { name: "Study, mobile" });
    await expect(bar.getByRole("link").first()).toHaveCSS("font-size", "12px");
    // Five tabs: Settings is the header's account box now (7 Nov 2026), so
    // two account tabs are left, Today and Progress.
    await expect(bar.getByRole("link")).toHaveCount(5);
    await expect(bar.locator(".mnav-lock")).toHaveCount(2);
    await expect(bar.getByRole("link", { name: "Today account", exact: true })).toBeVisible();
    // Signed out, the bar starts with a page that opens (W12, December audit).
    await expect(bar.getByRole("link").first()).toHaveText("Chapters");
  });

  test("Read on the site starts where the row's name starts", async ({ page }) => {
    await page.goto("/mpre/downloads");
    const lefts = await page.evaluate(() =>
      [...document.querySelectorAll(".drow-read a")].map((a) => {
        const name = a.closest("li")!.querySelector(".drow-name")!;
        return Math.round(a.getBoundingClientRect().left) - Math.round(name.getBoundingClientRect().left);
      }),
    );
    expect(lefts).toEqual([0, 0, 0, 0, 0]);
  });

  test("no keyboard stop on the chapter map ends up under the tab bar", async ({ page }) => {
    await page.goto("/mpre/chapters");
    await expect(page.locator(".chrow").first()).toBeVisible();
    let under = 0;
    for (let i = 0; i < 70; i++) {
      await page.keyboard.press("Tab");
      under += await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        if (!a || a === document.body || a.closest(".mnav") || a.tagName === "NEXTJS-PORTAL") return 0;
        const r = a.getBoundingClientRect();
        if (r.height === 0) return 0;
        return r.bottom > document.querySelector(".mnav")!.getBoundingClientRect().top ? 1 : 0;
      });
    }
    expect(under).toBe(0);
  });

  // 7 Nov 2026, check round 1 must-fix: under 340 the page gutter is 16px,
  // and a diagram that still reached out 20px made the page scroll sideways.
  for (const width of [320, 339, 340, 375]) {
    test(`at ${width}, a page with a diagram does not scroll sideways`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await page.goto("/mpre/chapters/8/8.3");
      await expect(page.locator(".reader-img-btn").first()).toBeVisible();
      const { scroll, client } = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(scroll).toBeLessThanOrEqual(client);
    });
  }

  for (const width of [320, 340, 360, 375, 390]) {
    test(`at ${width}, the five tab labels have space between them`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await page.goto("/mpre/chapters");
      const gaps = await page.evaluate(() => {
        const spans = [...document.querySelectorAll(".mnav a > span:first-child")];
        const boxes = spans.map((s) => s.getBoundingClientRect());
        return boxes.slice(1).map((b, i) => Math.round(b.left - boxes[i].right));
      });
      expect(gaps).toHaveLength(4);
      for (const g of gaps) expect(g).toBeGreaterThanOrEqual(10);
      // Even: the narrowest gap is not much less than the widest.
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(4);
    });
  }
});

test.describe("layout (F2-17, F2-18, F2-24)", () => {
  test("the house bar and footer start at the page's left edge", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");
    const x = await page.evaluate(() =>
      [".pubmark", ".pubwrap", ".pubfoot-house"].map((s) =>
        Math.round(document.querySelector(s)!.getBoundingClientRect().left),
      ),
    );
    expect(x).toEqual([64, 64, 64]);
  });

  test("the home page's subjects are h3s under Every chapter", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 2, name: "Every chapter" })).toBeVisible();
    expect(await page.locator("h3.subj-h").count()).toBeGreaterThan(5);
    await expect(page.locator("h2.subj-h")).toHaveCount(0);
  });

  test("13.2.5's sentence with a list in it is not broken into far-apart blocks", async ({ page }) => {
    await fullNotes(page);
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/mpre/chapters/13/13.2.5");
      const gaps = await page.evaluate(() => {
        const ol = [...document.querySelectorAll(".reader ol")].find((o) =>
          /intends to engage/.test(o.textContent ?? ""),
        )!;
        const blk = ol.closest(".blk")!;
        const prev = blk.previousElementSibling!.getBoundingClientRect();
        const here = blk.getBoundingClientRect();
        const next = blk.nextElementSibling!.getBoundingClientRect();
        return [Math.round(here.top - prev.bottom), Math.round(next.top - here.bottom)];
      });
      expect(gaps).toEqual([8, 8]);
    }
  });
});

test.describe("the diagram's big view", () => {
  test("on a laptop it fills about 90% of the window, on the white card", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/mpre/chapters/8/8.3");
    await page.locator(".reader-img-btn").first().click();
    const img = page.locator(".img-overlay-img");
    await expect(img).toHaveCSS("background-color", "rgb(255, 255, 255)");
    const box = (await img.boundingBox())!;
    // Whichever of the two it meets first: 90% of 800 is 720.
    expect(Math.max(box.width / 1280, box.height / 800)).toBeGreaterThan(0.85);
    expect(box.height).toBeLessThanOrEqual(800 - 76);
  });

  test("on a phone it is still the 720px pane that drags", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/mpre/chapters/8/8.3");
    await page.locator(".reader-img-btn").first().click();
    const box = (await page.locator(".img-overlay-img").boundingBox())!;
    expect(Math.round(box.width)).toBe(720);
  });
});
