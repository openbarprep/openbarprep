import { test, expect, type Locator, type Page } from "@playwright/test";
import { fullNotes } from "./helpers";

/**
 * The table box hint (17 Oct 2026), signed out. On a laptop 8.3.1's table
 * ran about 8,600px tall in a 640px box and nothing said the box scrolled
 * (macOS hides scroll bars). Now a line above the table says so, and a soft
 * fade over the bottom of the box shows while rows lie below.
 */

const URL = "/mpre/chapters/8/8.3.1";

/** The first table box in the reading column, and its hint and fade. */
function parts(page: Page) {
  const tbl = page.locator(".sec-read .tbl").first();
  return { tbl, box: tbl.locator(":scope > .tbl-scroll"), hint: tbl.locator(":scope > .tbl-hint"), fade: tbl.locator(":scope > .tbl-fade") };
}

/** The fade is drawn: present, switched on, and fully opaque once settled. */
async function fadeShows(fade: Locator) {
  return fade.evaluate((el) => el.classList.contains("tbl-fade-on") && getComputedStyle(el).opacity === "1");
}

/** Scrolls the box to `top` (or its end) and waits a frame for the fade to follow. */
async function scrollBox(box: Locator, top: number | "end") {
  await box.evaluate((el, top) => {
    el.scrollTop = top === "end" ? el.scrollHeight : top;
  }, top);
  await box.page().waitForTimeout(100);
}

test.describe("table box hint, laptop 1280x800", () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("8.3.1: the line above says the table scrolls down, and the bottom fades", async ({ page }) => {
    await page.goto(URL);
    const { box, hint, fade } = parts(page);
    await expect(page.locator("button.rowx-btn").first()).toBeVisible();
    // the hint, above the table, worded for a mouse
    await expect(hint).toBeVisible();
    // both wordings are in the line; the one for a mouse is the one drawn here
    await expect(hint.locator("span:visible")).toHaveText(["Scroll inside the table for more rows"]);
    await expect(hint).toHaveAttribute("aria-hidden", "true");
    expect(await hint.evaluate((h, b) => h.getBoundingClientRect().bottom <= b!.getBoundingClientRect().top, await box.elementHandle())).toBe(true);
    // the fade, over the bottom of the box, clear of the held column headings
    await expect(fade).toHaveCount(1);
    expect(await fadeShows(fade)).toBe(true);
    // the whole box on screen (the page scrolls; the box does not)
    await box.evaluate((el) => el.scrollIntoView({ block: "end" }));
    const geo = await fade.evaluate((f) => {
      const box = f.parentElement!.querySelector<HTMLElement>(":scope > .tbl-scroll")!;
      const b = box.getBoundingClientRect();
      const r = f.getBoundingClientRect();
      const head = box.querySelector("thead")!.getBoundingClientRect();
      const visBottom = b.top + box.clientTop + box.clientHeight;
      // what a click in the middle of the fade lands on
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        bottomGap: Math.abs(r.bottom - visBottom),
        left: r.left - b.left,
        overHead: r.top < head.bottom,
        pointer: getComputedStyle(f).pointerEvents,
        hitInBox: !!hit && box.contains(hit),
        height: r.height,
      };
    });
    expect(geo.bottomGap).toBeLessThanOrEqual(1);
    expect(geo.left).toBeGreaterThanOrEqual(0);
    expect(geo.overHead).toBe(false);
    expect(geo.pointer).toBe("none");
    expect(geo.hitInBox).toBe(true);
    expect(geo.height).toBeGreaterThan(0);
  });

  test("8.3.1: scrolling the box to its end hides the fade; scrolling back up brings it back", async ({ page }) => {
    await page.goto(URL);
    const { box, fade } = parts(page);
    await expect(page.locator("button.rowx-btn").first()).toBeVisible();
    expect(await fadeShows(fade)).toBe(true);
    await scrollBox(box, 2000);
    expect(await fadeShows(fade)).toBe(true);
    await scrollBox(box, "end");
    await expect.poll(() => fadeShows(fade)).toBe(false);
    expect(await fade.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
    await scrollBox(box, 1000);
    await expect.poll(() => fadeShows(fade)).toBe(true);
  });

  test("8.3.1: the fade stands aside while a row button inside the box shows its focus ring", async ({ page }) => {
    await page.goto(URL);
    const { fade } = parts(page);
    const first = page.locator("button.rowx-btn").first();
    await expect(first).toBeVisible();
    // Tab from the top of the page to the first row's button: the keyboard draws the ring
    let reached = false;
    for (let i = 0; i < 80 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await first.evaluate((el) => el === document.activeElement);
    }
    expect(reached).toBe(true);
    expect(await first.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
    expect(await fade.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
    // focus leaves the table: the fade is back
    await first.evaluate((el) => el.blur());
    await expect.poll(() => fade.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  });

  test("8.3.1: an opened example, and the button that opened it, are never under the fade", async ({ page }) => {
    // 26 rows, twice each: 25 seconds on a busy machine with nothing wrong
    test.setTimeout(90_000);
    await page.goto(URL);
    const { box } = parts(page);
    const buttons = page.locator("button.rowx-btn");
    await expect(buttons.first()).toBeVisible();
    const n = await buttons.count();
    expect(n).toBe(26);
    for (let i = 0; i < n; i++) {
      for (const mode of ["top", "bottom"] as const) {
        // the row just under the headings, or with its bottom at the box's bottom
        await box.evaluate(
          (el, { i, mode }) => {
            el.scrollIntoView({ block: "start" });
            const tr = el.querySelectorAll("tbody tr.rowx-row")[i];
            const head = el.querySelector("thead")!.getBoundingClientRect().height;
            const b = el.getBoundingClientRect();
            const r = tr.getBoundingClientRect();
            if (mode === "top") el.scrollTop += r.top - b.top - head;
            else el.scrollTop += r.bottom - b.bottom;
            const btn = tr.querySelector(".rowx-btn")!.getBoundingClientRect().top;
            const visTop = el.getBoundingClientRect().top + head;
            if (btn < visTop) el.scrollTop += btn - visTop;
            window.scrollBy(0, el.getBoundingClientRect().top - 72);
          },
          { i, mode },
        );
        await page.waitForTimeout(50);
        const button = buttons.nth(i);
        await button.click();
        await expect(button).toHaveAttribute("aria-expanded", "true");
        await page.waitForTimeout(100);
        const ids = (await button.getAttribute("aria-controls"))!.split(" ");
        const clear = await page.evaluate(
          ({ panelId }) => {
            const panel = document.getElementById(panelId)!;
            const f = panel.closest(".tbl")!.querySelector<HTMLElement>(":scope > .tbl-fade")!;
            const on = f.classList.contains("tbl-fade-on") && getComputedStyle(f).opacity !== "0";
            const fadeTop = f.getBoundingClientRect().top;
            const p = panel.getBoundingClientRect();
            const a = panel.querySelector("a")!.getBoundingClientRect();
            const btn = document.activeElement!.getBoundingClientRect();
            const box = panel.closest<HTMLElement>(".tbl-scroll")!;
            const b = box.getBoundingClientRect();
            const head = box.querySelector("thead")!.getBoundingClientRect().height;
            const btnShown = btn.bottom > b.top + head && btn.top < b.top + box.clientHeight;
            return {
              on,
              panelClear: !on || (p.bottom <= fadeTop + 1 && a.bottom <= fadeTop + 1),
              // a pressed button still on view in the box sits above the fade
              buttonClear: !on || !btnShown || btn.bottom <= fadeTop + 1,
            };
          },
          { panelId: ids[0] },
        );
        expect(clear.panelClear, `row ${i}, ${mode}: example under the fade`).toBe(true);
        expect(clear.buttonClear, `row ${i}, ${mode}: button under the fade`).toBe(true);
        await button.click();
        await expect(button).toHaveAttribute("aria-expanded", "false");
      }
    }
  });

  test("8.3.1: closing a row with a mouse click, its button low in the box under the fade, lifts the button clear", async ({ page }) => {
    // Check round 1 of the table box hint: the reader scrolls an OPEN row's
    // button down into the fade and clicks it to close the row. A mouse press
    // draws no focus ring, so the fade stays on; the button must not stay
    // under it.
    await page.goto(URL);
    const { box, fade } = parts(page);
    const button = page.locator("button.rowx-btn").nth(5);
    await expect(button).toBeVisible();
    await box.evaluate((el) => {
      el.scrollIntoView({ block: "start" });
      window.scrollBy(0, el.getBoundingClientRect().top - 72);
    });
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await page.waitForTimeout(100);
    // the open row's button wholly inside the fade, at the bottom of the box
    await button.evaluate((btn) => {
      const el = btn.closest<HTMLElement>(".tbl-scroll")!;
      const f = el.parentElement!.querySelector<HTMLElement>(":scope > .tbl-fade")!;
      el.scrollTop += btn.getBoundingClientRect().top - (f.getBoundingClientRect().top + 4);
    });
    await page.waitForTimeout(100);
    expect(await fadeShows(fade)).toBe(true);
    const before = await button.evaluate((btn) => {
      const r = btn.getBoundingClientRect();
      const f = btn.closest(".tbl")!.querySelector<HTMLElement>(":scope > .tbl-fade")!.getBoundingClientRect();
      const x = r.left + Math.min(20, r.width / 2);
      const y = r.top + Math.min(12, r.height / 2);
      // what a real click at that point lands on (the fade lets clicks through)
      const hit = document.elementFromPoint(x, y);
      return { x, y, underFade: r.top >= f.top - 1 && y < f.bottom, hits: !!hit && hit.closest(".rowx-btn") === btn };
    });
    expect(before.underFade, "set-up: the button sits in the fade").toBe(true);
    expect(before.hits, "set-up: a click there presses the button").toBe(true);
    // a real mouse click: no focus ring, so the fade stays on
    await page.mouse.click(before.x, before.y);
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await page.waitForTimeout(100);
    expect(await button.evaluate((el) => el.matches(":focus-visible"))).toBe(false);
    expect(await fadeShows(fade)).toBe(true);
    const after = await button.evaluate((btn) => {
      const el = btn.closest<HTMLElement>(".tbl-scroll")!;
      // The bottom of the held column headings: the box's top plus the heading
      // row's height (as RowExamples measures it). Not thead's own box: only
      // its cells stay pinned, and its box scrolls away with the rows.
      const head = el.getBoundingClientRect().top + el.clientTop + el.querySelector("thead")!.getBoundingClientRect().height;
      const r = btn.getBoundingClientRect();
      const f = btn.closest(".tbl")!.querySelector<HTMLElement>(":scope > .tbl-fade")!.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, head, fadeTop: f.top };
    });
    expect(after.bottom, "the closed row's button sits above the fade").toBeLessThanOrEqual(after.fadeTop + 1);
    expect(after.top, "and still under the column headings").toBeGreaterThanOrEqual(after.head - 1);
  });

  // Check round 2 of the table box hint: room kept clear for the fade made the
  // box lift up to 48px more when a row OPENS, so on these tall rows the
  // button just pressed slid under the held column headings (main left it
  // below them). The button must stay at or below the headings line, the
  // example must still come into view, and the fade must not lie over it.
  for (const { url, row } of [
    { url: "/mpre/chapters/8/8.3.1", row: 10 },
    { url: "/mpre/chapters/7/7.3.3", row: 1 },
  ]) {
    test(`${url.split("/").pop()} row ${row}: opening a tall row from low in the box keeps its button under the headings`, async ({ page }) => {
      await page.goto(url);
      // the table with the row buttons (7.3.3 may hold other tables)
      const fade = page.locator(".sec-read .rowx .tbl").first().locator(":scope > .tbl-fade");
      const button = page.locator(".sec-read .rowx button.rowx-btn").nth(row);
      await expect(button).toBeVisible();
      // the whole box on screen, the row's button low in it (in the fade)
      const before = await button.evaluate((btn) => {
        const el = btn.closest<HTMLElement>(".tbl-scroll")!;
        window.scrollBy(0, el.getBoundingClientRect().top - 72);
        const visBottom = () => el.getBoundingClientRect().top + el.clientTop + el.clientHeight;
        el.scrollTop += btn.getBoundingClientRect().top - (visBottom() - 60);
        const r = btn.getBoundingClientRect();
        const x = r.left + 20;
        const y = Math.min(r.top + 12, visBottom() - 3);
        const hit = document.elementFromPoint(x, y);
        return { x, y, hits: !!hit && hit.closest(".rowx-btn") === btn, scrollY: window.scrollY };
      });
      await page.waitForTimeout(100);
      expect(await fadeShows(fade), "set-up: the fade is on").toBe(true);
      expect(before.hits, "set-up: a click there presses the button").toBe(true);
      // a real mouse click: no focus ring, so the fade would stay on
      await page.mouse.click(before.x, before.y);
      await expect(button).toHaveAttribute("aria-expanded", "true");
      await page.waitForTimeout(100);
      const after = await button.evaluate((btn) => {
        const el = btn.closest<HTMLElement>(".tbl-scroll")!;
        const b = el.getBoundingClientRect();
        const head = b.top + el.clientTop + el.querySelector("thead")!.getBoundingClientRect().height;
        const visBottom = Math.min(b.top + el.clientTop + el.clientHeight, innerHeight);
        const panel = document.getElementById(btn.getAttribute("aria-controls")!.split(" ")[0])!;
        const p = panel.getBoundingClientRect();
        const a = panel.querySelector("a")!.getBoundingClientRect();
        const f = el.parentElement!.querySelector<HTMLElement>(":scope > .tbl-fade")!;
        const on = f.classList.contains("tbl-fade-on") && getComputedStyle(f).opacity !== "0";
        const fadeTop = f.getBoundingClientRect().top;
        return { top: btn.getBoundingClientRect().top, head, linkInBox: a.top >= head - 1 && a.bottom <= visBottom + 1, panelTop: p.top, fadeOver: on && p.bottom > fadeTop + 1, scrollY: window.scrollY };
      });
      expect(after.top, "the pressed button stays at or below the headings line").toBeGreaterThanOrEqual(after.head - 1);
      expect(after.panelTop, "the example's top is under the headings").toBeGreaterThanOrEqual(after.head - 1);
      expect(after.linkInBox, "the example's link is in view in the box").toBe(true);
      expect(after.fadeOver, "the fade does not lie over the opened example").toBe(false);
      expect(Math.abs(after.scrollY - before.scrollY), "the page did not move").toBeLessThanOrEqual(1);
      // closing the row brings the fade back
      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "false");
      await expect.poll(() => fadeShows(fade)).toBe(true);
    });
  }

  // Check round 3 of the table box hint: after an open from low in the box,
  // the pressed button sits right at the headings line. Close the row and
  // open it again there: the box cannot lift at all, and the fade lay over
  // the example and half its "Read the section" link.
  // Wide tables (5 Nov 2026): at 1280 these two tables now run into the
  // empty rail track (864px, was 531), so their rows and examples are much
  // shorter and at 1280x800 no row's example fills the box any more (it was
  // 8.3.1 row 8 and 7.3.3 row 1). A shorter window brings the case back,
  // so each runs at the height where a row of its table still meets it.
  for (const { url, row, height } of [
    { url: "/mpre/chapters/8/8.3.1", row: 13, height: 480 },
    { url: "/mpre/chapters/7/7.3.3", row: 6, height: 560 },
  ]) {
    test(`${url.split("/").pop()} row ${row}: open low, close, open again where it sits: the fade is not over the example`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height });
      // the rows and heights above are the full notes' tables
      await fullNotes(page);
      await page.goto(url);
      const fade = page.locator(".sec-read .rowx .tbl").first().locator(":scope > .tbl-fade");
      const button = page.locator(".sec-read .rowx button.rowx-btn").nth(row);
      await expect(button).toBeVisible();
      // the whole box on screen, the row's button low in it
      await button.evaluate((btn) => {
        const el = btn.closest<HTMLElement>(".tbl-scroll")!;
        window.scrollBy(0, el.getBoundingClientRect().top - 72);
        el.scrollTop += btn.getBoundingClientRect().top - (el.getBoundingClientRect().top + el.clientTop + el.clientHeight - 60);
      });
      await page.waitForTimeout(100);
      expect(await fadeShows(fade), "set-up: the fade is on").toBe(true);
      // where a real click on the button lands, and what it hits
      const spot = () =>
        button.evaluate((btn) => {
          const el = btn.closest<HTMLElement>(".tbl-scroll")!;
          const b = el.getBoundingClientRect();
          const head = b.top + el.clientTop + el.querySelector("thead")!.getBoundingClientRect().height;
          const vis = b.top + el.clientTop + el.clientHeight;
          const r = btn.getBoundingClientRect();
          const x = r.left + 20;
          const y = Math.min(Math.max(r.top + 12, head + 4), vis - 3);
          const hit = document.elementFromPoint(x, y);
          return { x, y, hits: !!hit && hit.closest(".rowx-btn") === btn, gap: r.top - head };
        });
      const press = async (expanded: "true" | "false") => {
        const s = await spot();
        expect(s.hits, `set-up: a click presses the button (to ${expanded === "true" ? "open" : "close"})`).toBe(true);
        await page.mouse.click(s.x, s.y);
        await expect(button).toHaveAttribute("aria-expanded", expanded);
        await page.waitForTimeout(100);
        return s;
      };
      await press("true");
      await press("false");
      const before = await page.evaluate(() => window.scrollY);
      const s = await press("true");
      // the case: the button already at the headings line, so the box has no room to lift
      expect(s.gap, "set-up: the button sat at the headings line").toBeLessThanOrEqual(2);
      const after = await button.evaluate((btn) => {
        const el = btn.closest<HTMLElement>(".tbl-scroll")!;
        const panel = document.getElementById(btn.getAttribute("aria-controls")!.split(" ")[0])!;
        const p = panel.getBoundingClientRect();
        const a = panel.querySelector("a")!.getBoundingClientRect();
        const f = el.parentElement!.querySelector<HTMLElement>(":scope > .tbl-fade")!;
        const on = f.classList.contains("tbl-fade-on") && getComputedStyle(f).opacity !== "0";
        const fadeTop = f.getBoundingClientRect().top;
        return { fadeOver: on && p.bottom > fadeTop + 1, linkOver: on && a.bottom > fadeTop + 1, scrollY: window.scrollY };
      });
      expect(after.fadeOver, "the fade does not lie over the re-opened example").toBe(false);
      expect(after.linkOver, "nor over its link").toBe(false);
      expect(Math.abs(after.scrollY - before), "the page did not move").toBeLessThanOrEqual(1);
      // closing the row brings the fade back
      await press("false");
      await expect.poll(() => fadeShows(fade)).toBe(true);
    });
  }

  // Check round 3 of the table box hint, should-fix: a row opened with the
  // keyboard keeps no room for the fade (its focus ring hides the fade), so
  // the example can end in the bottom of the box. Once the reader clicks
  // elsewhere on the page, the focus ring goes and the fade came back over
  // the example.
  for (const row of [10, 8]) {
    test(`8.3.1 row ${row}: open with the keyboard, then click elsewhere: the fade is not over the example`, async ({ page }) => {
      await page.goto(URL);
      const { fade } = parts(page);
      const button = page.locator(".sec-read .rowx button.rowx-btn").nth(row);
      await expect(button).toBeVisible();
      await button.evaluate((btn) => {
        const el = btn.closest<HTMLElement>(".tbl-scroll")!;
        window.scrollBy(0, el.getBoundingClientRect().top - 72);
        el.scrollTop += btn.getBoundingClientRect().top - (el.getBoundingClientRect().top + el.clientTop + el.clientHeight - 60);
      });
      await page.waitForTimeout(100);
      expect(await fadeShows(fade), "set-up: the fade is on").toBe(true);
      // a key press first, so the browser draws the focus ring as for a keyboard reader
      await page.keyboard.press("Shift");
      await button.evaluate((btn) => btn.focus({ preventScroll: true }));
      expect(await button.evaluate((el) => el.matches(":focus-visible")), "set-up: the focus ring shows").toBe(true);
      const before = await page.evaluate(() => window.scrollY);
      await page.keyboard.press("Enter");
      await expect(button).toHaveAttribute("aria-expanded", "true");
      await page.waitForTimeout(100);
      // click a blank part of the page, right of the table. Wide tables (5
      // Nov 2026): the table now runs to the grid's right edge (1248 here),
      // so the spot is halfway between that and the window's edge, not a
      // fixed 1200, which is inside the table now.
      const spot = await page.evaluate(() => {
        const t = document.querySelector(".sec-read .rowx .tbl")!.getBoundingClientRect();
        const x = Math.round((t.right + document.documentElement.clientWidth) / 2);
        const hit = document.elementFromPoint(x, 400);
        return { x, blank: !!hit && !hit.closest("a, button, input, select, textarea, label, summary, [tabindex], .tbl") };
      });
      expect(spot.blank, "set-up: the click lands on blank page").toBe(true);
      await page.mouse.click(spot.x, 400);
      await page.waitForTimeout(100);
      const after = await button.evaluate((btn) => {
        const el = btn.closest<HTMLElement>(".tbl-scroll")!;
        const panel = document.getElementById(btn.getAttribute("aria-controls")!.split(" ")[0])!;
        const p = panel.getBoundingClientRect();
        const a = panel.querySelector("a")!.getBoundingClientRect();
        const f = el.parentElement!.querySelector<HTMLElement>(":scope > .tbl-fade")!;
        const on = f.classList.contains("tbl-fade-on") && getComputedStyle(f).opacity !== "0";
        const fadeTop = f.getBoundingClientRect().top;
        return {
          ring: !!el.querySelector(":focus-visible"),
          fadeOver: on && p.bottom > fadeTop + 1,
          linkOver: on && a.bottom > fadeTop + 1,
          scrollY: window.scrollY,
        };
      });
      expect(after.ring, "set-up: the focus ring has gone from the box").toBe(false);
      expect(after.fadeOver, "the fade does not lie over the opened example").toBe(false);
      expect(after.linkOver, "nor over its link").toBe(false);
      expect(Math.abs(after.scrollY - before), "the page did not move").toBeLessThanOrEqual(1);
      // closing the row (by key, as it was opened) brings the fade back once focus leaves
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(button).toHaveAttribute("aria-expanded", "false");
      await button.evaluate((el) => el.blur());
      await expect.poll(() => fadeShows(fade)).toBe(true);
    });
  }

  test("a table that fits its box has no hint and no fade", async ({ page }) => {
    await page.goto("/mpre/chapters/6/6.1.1");
    const { tbl, hint, fade } = parts(page);
    await expect(tbl).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(hint).toHaveCount(0);
    await expect(fade).toHaveCount(0);
  });
});

test.describe("table box hint, laptop 1280x800, dark", () => {
  test.use({ viewport: { width: 1280, height: 800 }, colorScheme: "dark" });

  test("8.3.1: the fade runs to the dark page colour", async ({ page }) => {
    await page.goto(URL);
    const { fade } = parts(page);
    await expect(page.locator("button.rowx-btn").first()).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const paint = await fade.evaluate((el) => ({
      image: getComputedStyle(el).backgroundImage,
      paper: getComputedStyle(document.documentElement).getPropertyValue("--paper").trim(),
    }));
    expect(paint.paper.toLowerCase()).toMatch(/^#111(111)?$/);
    expect(paint.image).toContain("rgb(17, 17, 17)");
  });
});

test.describe("table box hint, phone 375x812", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("8.3.1's rows are cards that scroll with the page: no box, no hint, no fade", async ({ page }) => {
    await page.goto(URL);
    const { hint, fade } = parts(page);
    await expect(page.locator("button.rowx-btn").first()).toBeVisible();
    await expect(hint).toHaveCount(0);
    await expect(fade).toHaveCount(0);
  });

  test("a long, wide table says both ways in one line, and fades at the bottom", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/mpre/chapters/24/24.2");
    const { box, hint, fade } = parts(page);
    await expect(hint).toBeVisible();
    await expect(hint.locator("span:visible")).toHaveText([/^(Scroll|Swipe) inside the table for more rows and columns$/]);
    await expect(box).toHaveAttribute("aria-label", "Table, scrolls sideways and down");
    expect(await fadeShows(fade)).toBe(true);
    await scrollBox(box, "end");
    await expect.poll(() => fadeShows(fade)).toBe(false);
  });
});
