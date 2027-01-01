import { test, expect, type Locator, type Page } from "@playwright/test";

/**
 * Tappable table rows (Stage 7 part 2), signed out, on a phone and on a
 * laptop. The may-or-must table (7.3.3) and the fee-sharing table (5.1.4)
 * open each row's example under the row; every other table stays as it was.
 */

/**
 * Where a row's example shows at this width. The button controls two: the
 * panel row under the row (laptop) and the card's own cell under its title
 * (phone); only one of them is ever drawn. Found by id (React's ids carry
 * characters a CSS id selector would need escaped).
 */
async function panelOf(page: Page, button: Locator): Promise<Locator> {
  const ids = (await button.getAttribute("aria-controls"))?.split(" ") ?? [];
  expect(ids).toHaveLength(2);
  const phone = (page.viewportSize()?.width ?? 1280) <= 640;
  return page.locator(`[id="${phone ? ids[1] : ids[0]}"]`);
}

/** Every example drawn on screen right now, panel rows and card cells alike. */
const shown = (page: Page) => page.locator("tr.rowx-panel:visible, td.rowx-card:visible");

/** The page has no sideways scroll at all; on a phone, neither has the table's box. */
async function noSideways(page: Page) {
  const { doc, win, box, boxW } = await page.evaluate(() => {
    const el = document.querySelector(".rowx .tbl-scroll")!;
    return {
      doc: document.documentElement.scrollWidth,
      win: window.innerWidth,
      box: el.scrollWidth,
      boxW: el.clientWidth,
    };
  });
  expect(doc).toBeLessThanOrEqual(win);
  if (win <= 640) expect(box).toBeLessThanOrEqual(boxW);
}

/** Puts a button in the middle of the screen, scrolling its box and the page. */
async function centre(button: Locator) {
  await button.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await button.page().waitForTimeout(100);
}

const top = (button: Locator) => button.evaluate((el) => el.getBoundingClientRect().top);
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

/**
 * Laptop only: places row i of the first tappable table in its box, either
 * with its top just under the column headings ("top") or with its bottom at
 * the bottom of the box ("bottom"), and the whole box on screen. This is
 * how the Stage 7 part 2 check measured it.
 */
async function placeRow(page: Page, i: number, mode: "top" | "bottom") {
  await page.evaluate(
    ({ i, mode }) => {
      const box = document.querySelector<HTMLElement>(".rowx .tbl-scroll")!;
      box.scrollIntoView({ block: "start" });
      const tr = document.querySelectorAll(".rowx tbody tr.rowx-row")[i];
      const head = box.querySelector("thead")!.getBoundingClientRect().height;
      const b = box.getBoundingClientRect();
      const r = tr.getBoundingClientRect();
      if (mode === "top") box.scrollTop += r.top - b.top - head;
      else box.scrollTop += r.bottom - b.bottom;
      // A row taller than the box: with its bottom at the box's bottom, its
      // button is above the visible part and no reader could press it. The
      // nearest spot a reader could press it from is just under the headings.
      const btn = tr.querySelector(".rowx-btn")!.getBoundingClientRect().top;
      const visTop = box.getBoundingClientRect().top + head;
      if (btn < visTop) box.scrollTop += btn - visTop;
      // the whole box on screen, just under the site's sticky top bar
      window.scrollBy(0, box.getBoundingClientRect().top - 72);
    },
    { i, mode },
  );
}

/**
 * Laptop only: is the top of the open panel, and its "Read the section"
 * link, inside the part of the table's box the reader can see (under the
 * held column headings and the site's top bar, above the box's bottom and
 * the window's bottom)?
 */
async function panelInBox(page: Page, button: Locator) {
  const panel = await panelOf(page, button);
  return panel.evaluate((p) => {
    const box = p.closest<HTMLElement>(".tbl-scroll")!;
    const b = box.getBoundingClientRect();
    const head = box.querySelector("thead")!.getBoundingClientRect().height;
    // the bottom of whatever is pinned over the top of the window (the site's top bar)
    let bar = 0;
    for (let el = document.elementFromPoint(b.left + 8, 1); el && el !== document.body; el = el.parentElement) {
      const pos = getComputedStyle(el).position;
      if (pos === "fixed" || pos === "sticky") {
        bar = Math.max(el.getBoundingClientRect().bottom, 0);
        break;
      }
    }
    const top = Math.max(b.top + box.clientTop + head, bar);
    const bottom = Math.min(b.top + box.clientTop + box.clientHeight, innerHeight);
    const r = p.getBoundingClientRect();
    const a = p.querySelector("a")!.getBoundingClientRect();
    return r.top >= top - 1 && a.top >= top - 1 && a.bottom <= bottom + 1;
  });
}

for (const vp of [
  { name: "phone", width: 375, height: 812 },
  { name: "laptop", width: 1280, height: 800 },
]) {
  test.describe(`tappable table rows, ${vp.name} ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("a tap opens one row at a time, with its example and a link to the teaching section", async ({ page }) => {
      await page.goto("/mpre/chapters/7/7.3.3");
      const buttons = page.locator("button.rowx-btn");
      await expect(buttons).toHaveCount(14);
      // the script has run: the plain list below the table is gone
      await expect(page.locator(".rowx-fallback")).toHaveCount(0);

      const perjury = buttons.nth(2); // 3.3(a)(3), (b)
      await expect(perjury.locator(".rowx-key")).toHaveText("3.3(a)(3), (b)");
      await expect(perjury).toHaveAttribute("aria-expanded", "false");
      await perjury.click();
      await expect(perjury).toHaveAttribute("aria-expanded", "true");
      const panel = await panelOf(page, perjury);
      await expect(panel).toBeVisible();
      await expect(panel).toContainText("At trial a lawyer's client testifies to a material fact");
      await expect(shown(page)).toHaveCount(1);
      if (vp.width <= 640) {
        // on a phone the example sits in the card, straight under its title
        const gap = await page.evaluate(
          ([b, p]) => p!.getBoundingClientRect().top - b!.getBoundingClientRect().bottom,
          [await perjury.elementHandle(), await panel.elementHandle()],
        );
        expect(gap).toBeGreaterThanOrEqual(0);
        expect(gap).toBeLessThan(24);
      }
      await expect(panel.getByRole("link", { name: "Read the section: 7.3.1" })).toHaveAttribute(
        "href",
        "/mpre/chapters/7/7.3.1",
      );

      const adverse = buttons.nth(3); // 3.3(a)(2)
      await adverse.click();
      await expect(adverse).toHaveAttribute("aria-expanded", "true");
      await expect(perjury).toHaveAttribute("aria-expanded", "false");
      await expect(panel).toBeHidden();
      await expect(page.locator('button.rowx-btn[aria-expanded="true"]')).toHaveCount(1);
      await expect(shown(page)).toHaveCount(1);

      // pressing the open row again closes it
      await adverse.click();
      await expect(page.locator('button.rowx-btn[aria-expanded="true"]')).toHaveCount(0);
      await expect(shown(page)).toHaveCount(0);
    });

    test("the keyboard reaches each row's button; Enter and Space open and close it; focus stays", async ({ page }) => {
      await page.goto("/mpre/chapters/5/5.1.4");
      const first = page.locator("button.rowx-btn").first();
      await expect(first).toBeVisible();
      // Tab from the top of the page until the first row's button has focus.
      let reached = false;
      for (let i = 0; i < 80 && !reached; i++) {
        await page.keyboard.press("Tab");
        reached = await first.evaluate((el) => el === document.activeElement);
      }
      expect(reached).toBe(true);
      const y = await scrollY(page);
      await page.keyboard.press("Enter");
      await expect(first).toHaveAttribute("aria-expanded", "true");
      await expect(first).toBeFocused();
      await expect(await panelOf(page, first)).toContainText("Two partners in the same firm");
      await page.keyboard.press("Space");
      await expect(first).toHaveAttribute("aria-expanded", "false");
      await expect(first).toBeFocused();
      // Space on a button must not scroll the page either
      expect(Math.abs((await scrollY(page)) - y)).toBeLessThanOrEqual(1);

      // Tab onward reaches the next row's button
      const second = page.locator("button.rowx-btn").nth(1);
      reached = false;
      for (let i = 0; i < 20 && !reached; i++) {
        await page.keyboard.press("Tab");
        reached = await second.evaluate((el) => el === document.activeElement);
      }
      expect(reached).toBe(true);
    });

    test("opening a row does not move the page; the pressed button never moves down", async ({ page }) => {
      // Reduced motion: the laptop's scroll inside the table box (below) is
      // then instant, so it can be measured straight after the press.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/mpre/chapters/7/7.3.3");
      const buttons = page.locator("button.rowx-btn");
      await expect(buttons).toHaveCount(14);
      const laptop = vp.width > 640;
      /**
       * Where the pressed button may be after a press. On a phone it stays
       * put. On a laptop the table's box may scroll down to show the example
       * (fix round 1), which moves the button up inside the box, never down.
       */
      const stayed = async (button: Locator, before: number) => {
        const moved = (await top(button)) - before;
        if (laptop) expect(moved).toBeLessThanOrEqual(1);
        else expect(Math.abs(moved)).toBeLessThanOrEqual(1);
      };

      // 1. A plain open: nothing above the button changes, so nothing moves.
      const b = buttons.nth(4);
      await centre(b);
      const y0 = await scrollY(page);
      const t0 = await top(b);
      await b.click();
      await expect(b).toHaveAttribute("aria-expanded", "true");
      await stayed(b, t0);
      expect(Math.abs((await scrollY(page)) - y0)).toBeLessThanOrEqual(1);
      await expect(b).toBeFocused();

      // 2. Opening a row further down closes the open one above it. Its panel
      // goes, so without the correction the pressed button would jump up by
      // the panel's height. It must stay where the reader saw it.
      const below = buttons.nth(6);
      await centre(below);
      const t1 = await top(below);
      await below.click();
      await expect(below).toHaveAttribute("aria-expanded", "true");
      await expect(b).toHaveAttribute("aria-expanded", "false");
      await stayed(below, t1);
      await expect(below).toBeFocused();

      // 3. And back up: opening a row above the open one closes a panel below
      // the pressed button, which moves nothing above it.
      const above = buttons.nth(5);
      await centre(above);
      const y2 = await scrollY(page);
      const t2 = await top(above);
      await above.click();
      await expect(above).toHaveAttribute("aria-expanded", "true");
      await stayed(above, t2);
      expect(Math.abs((await scrollY(page)) - y2)).toBeLessThanOrEqual(1);
    });

    test("the page never scrolls sideways, closed or open", async ({ page }) => {
      for (const url of ["/mpre/chapters/7/7.3.3", "/mpre/chapters/5/5.1.4"]) {
        await page.goto(url);
        await expect(page.locator("button.rowx-btn").first()).toBeVisible();
        await noSideways(page);
        const longest = page.locator("button.rowx-btn").nth(url.includes("7.3.3") ? 4 : 2);
        await longest.click();
        await noSideways(page);
      }
    });

    test("a row's link opens the section that teaches its rule", async ({ page }) => {
      await page.goto("/mpre/chapters/5/5.1.4");
      const anyone = page.locator("button.rowx-btn", { hasText: "Anyone, for recommending" });
      await anyone.click();
      const link = (await panelOf(page, anyone)).getByRole("link", { name: "Read the section: 21.2.2" });
      await expect(link).toBeVisible();
      await link.click();
      await expect(page).toHaveURL(/\/mpre\/chapters\/21\/21\.2\.2$/);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("21.2.2");
    });

    test("nothing to tap is set below 12px", async ({ page }) => {
      await page.goto("/mpre/chapters/7/7.3.3");
      const sizes = await page.locator("button.rowx-btn").first().evaluate((el) =>
        [el, ...el.querySelectorAll("*")].map((n) => parseFloat(getComputedStyle(n).fontSize)),
      );
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
    });

    test("every other table keeps its plain rows", async ({ page }) => {
      for (const url of ["/mpre/chapters/13/13.2.5", "/mpre/schedules", "/mpre/strategy"]) {
        await page.goto(url);
        await expect(page.locator(".tbl").first()).toBeVisible();
        await expect(page.locator(".rowx")).toHaveCount(0);
        await expect(page.locator(".tbl button")).toHaveCount(0);
      }
    });
  });
}

test.describe("on a laptop, an opened example is brought into view inside the table's box", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  for (const url of ["/mpre/chapters/7/7.3.3", "/mpre/chapters/5/5.1.4"]) {
    test(`every row of ${url}, at the top and at the bottom of the box`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(url);
      const buttons = page.locator("button.rowx-btn");
      await expect(buttons.first()).toBeVisible();
      const n = await buttons.count();
      for (let i = 0; i < n; i++) {
        for (const mode of ["top", "bottom"] as const) {
          await placeRow(page, i, mode);
          const y = await scrollY(page);
          const button = buttons.nth(i);
          await button.click();
          await expect(button).toHaveAttribute("aria-expanded", "true");
          expect(await panelInBox(page, button), `row ${i}, ${mode}`).toBe(true);
          // the box scrolled, not the page; focus stays on the button
          expect(Math.abs((await scrollY(page)) - y), `row ${i}, ${mode}`).toBeLessThanOrEqual(1);
          await expect(button).toBeFocused();
          await button.click();
          await expect(button).toHaveAttribute("aria-expanded", "false");
        }
      }
    });
  }

  test("an example already in view moves nothing", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/mpre/chapters/5/5.1.4");
    const first = page.locator("button.rowx-btn").first();
    await expect(first).toBeVisible();
    await placeRow(page, 0, "top");
    const box = page.locator(".rowx .tbl-scroll");
    const before = await box.evaluate((el) => el.scrollTop);
    const t0 = await top(first);
    await first.click();
    await expect(first).toHaveAttribute("aria-expanded", "true");
    expect(await panelInBox(page, first)).toBe(true);
    expect(Math.abs((await box.evaluate((el) => el.scrollTop)) - before)).toBeLessThanOrEqual(1);
    expect(Math.abs((await top(first)) - t0)).toBeLessThanOrEqual(1);
  });

  test("without reduced motion the box glides to the example, and still not the page", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/mpre/chapters/7/7.3.3");
    const tall = page.locator("button.rowx-btn").first(); // 1.6(b)(1) to (7), a tall row
    await expect(tall).toBeVisible();
    await placeRow(page, 0, "bottom");
    const y = await scrollY(page);
    await tall.click();
    await expect.poll(() => panelInBox(page, tall), { timeout: 3000 }).toBe(true);
    expect(Math.abs((await scrollY(page)) - y)).toBeLessThanOrEqual(1);
    await expect(tall).toBeFocused();
  });
});

test.describe("on a phone, each row is a card", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("the first cell is the card's title and the other cells carry their column headings", async ({ page }) => {
    await page.goto("/mpre/chapters/7/7.3.3");
    await expect(page.locator("button.rowx-btn").first()).toBeVisible();
    // the heading row is not drawn; each card fits the screen
    await expect(page.locator(".rowx thead")).toHaveCSS("position", "absolute");
    const row = page.locator("tr.rowx-row").first();
    // the row's own cells; the card's example cell (closed, empty) is not one
    const cells = row.locator("td:not(.rowx-card)");
    await expect(cells).toHaveCount(5);
    const before = await cells.evaluateAll((tds) =>
      tds.map((td) => getComputedStyle(td, "::before").content),
    );
    expect(before).toEqual([
      "none",
      '"Situation"',
      '"May or must, and the trigger"',
      '"Does it beat Rule 1.6?"',
      '"Source"',
    ]);
    const box = await row.evaluate((el) => el.getBoundingClientRect().width);
    expect(box).toBeLessThanOrEqual(375);
  });

  test("a row button's focus ring is drawn inside the table's box, all four sides", async ({ page }) => {
    await page.goto("/mpre/chapters/7/7.3.3");
    const first = page.locator("button.rowx-btn").first();
    await expect(first).toBeVisible();
    await first.focus();
    await expect(first).toBeFocused();
    const ring = await first.evaluate((el) => {
      const cs = getComputedStyle(el);
      const offset = parseFloat(cs.outlineOffset);
      const width = parseFloat(cs.outlineWidth);
      const b = el.getBoundingClientRect();
      const box = el.closest(".tbl-scroll")!.getBoundingClientRect();
      // the ring's outer edge: the border box grown by offset + width
      const grow = offset + width;
      return {
        style: cs.outlineStyle,
        width,
        inside: b.left - grow >= box.left - 0.5 && b.right + grow <= box.right + 0.5,
      };
    });
    expect(ring.style).toBe("solid");
    expect(ring.width).toBe(2);
    expect(ring.inside).toBe(true);
  });
});
