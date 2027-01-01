import { test, expect } from "@playwright/test";
import { fullNotes } from "./helpers";

/**
 * The section screen, read signed out. The journey a reader actually makes is
 * forward: 7.1 to 7.2.1, and the last section of the chapter to the close.
 */
test.describe("section screen", () => {
  // Both lengths, each with its own box title and first lead.
  for (const { view, title, lead, rail } of [
    { view: "short", title: "Rule 1.6(a) — The duty", lead: "What is covered", rail: "Rule 1.6(a) — The duty" },
    { view: "full", title: "Rule 1.6 — general duty and authorized disclosures", lead: "Scope (Rule 1.6(a))", rail: "Rule 1.6 — general duty" },
  ]) {
    test(`7.1 shows its heading, its rule box and the way forward (${view})`, async ({ page }) => {
      if (view === "full") await fullNotes(page);
      await page.goto("/mpre/chapters/7/7.1");

      await expect(page.getByRole("heading", { level: 1 })).toContainText("7.1");

      // The rule box prints its title once, as its own label. The same words are
      // also in the rail's "Rules on this page" list and in the narrow-screen
      // fold, so the box is addressed rather than the words.
      const box = page.locator("section.rule").first();
      await expect(box.locator(".label", { hasText: title })).toBeVisible();
      // and its bullets are rows with a mono lead, not a paragraph of dashes
      await expect(box.locator(".rb-list .lead", { hasText: lead }).first()).toBeVisible();

      // The rail names the same rule. Where the screen sits is the footer's
      // line, said once at the foot of the page rather than twice.
      const side = page.getByRole("complementary", { name: "On this page" });
      await expect(side.getByText(rail)).toBeVisible();
      await expect(side.getByText(/Section 1 of 7/)).toHaveCount(0);
      await expect(page.locator(".secfoot-count")).toHaveText(/Section\s*1\s*of\s*7/);

      const next = page.getByRole("link", { name: /^Next/ });
      await expect(next).toHaveAttribute("href", "/mpre/chapters/7/7.2.1");
    });
  }

  test("the last section leads to the chapter close", async ({ page }) => {
    // 7.3.3, the may-or-must table, has been the last section since Stage 7
    // part 1; 7.3.2 now leads to it.
    await page.goto("/mpre/chapters/7/7.3.3");
    await expect(page.getByRole("link", { name: /^Next/ })).toHaveAttribute(
      "href",
      "/mpre/chapters/7/close",
    );
  });

  // One grammar per box: the body's left edge is the same line on every row
  // of a box, whether or not that row carries a lead.
  test("a rule box's body edge is the same on labelled and unlabelled rows", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    // the full notes' boxes mix the two kinds of row; the short ones do not
    await fullNotes(page);
    for (const url of ["/mpre/chapters/7/7.1", "/mpre/chapters/20/20.2.1"]) {
      await page.goto(url);
      const edges = await page.evaluate(() =>
        [...document.querySelectorAll(".rule .rb-list")].map((list) => {
          const rows = [...list.querySelectorAll(":scope > li")].map((li) => ({
            labelled: (li.querySelector(".lead")?.textContent ?? "").trim().length > 0,
            left: Math.round(
              (li.querySelector(".rb-body") as HTMLElement).getBoundingClientRect().left,
            ),
          }));
          return {
            kinds: new Set(rows.map((r) => r.labelled)).size,
            lefts: [...new Set(rows.map((r) => r.left))].length,
          };
        }),
      );
      expect(edges.length).toBeGreaterThan(0);
      // at least one box mixes the two kinds of row, and every box has one edge
      expect(edges.some((e) => e.kinds === 2)).toBe(true);
      for (const e of edges) expect(e.lefts).toBe(1);
    }
  });

  // A screen with no rule box and no mnemonic has nothing to put in a rail,
  // so the column is not drawn at all — neither on the desktop grid nor as
  // the narrow-screen fold.
  test("a screen with no rules and no mnemonic has no rail", async ({ page }) => {
    await page.goto("/mpre/chapters/1/1.1.1");
    await expect(page.locator(".srail")).toHaveCount(0);
    await expect(page.locator(".sec-rail-fold")).toHaveCount(0);
    await expect(page.locator(".sec-grid-norail")).toHaveCount(1);
  });

  // F2-01 (October audit): the diagram used to take focus on load, so every
  // page with one opened scrolled down to it. Focus goes back to the diagram
  // only after the big view has been opened and closed.
  test("a diagram page opens at the top, and closing the big view returns to the diagram", async ({ page }) => {
    await page.goto("/mpre/chapters/6/6.1.1");
    await page.waitForLoadState("networkidle");
    const diagram = page.locator(".reader-img-btn").first();
    await expect(diagram).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(diagram).not.toBeFocused();

    await diagram.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(diagram).toBeFocused();
  });

  // Stage 1 of the October fix plan, on a phone: the big view draws the
  // diagram wider than the screen in a pane you drag (old B4), and a
  // comparison table wraps its cells instead of running one line per cell
  // (F2-03: 13.2.5's table was 5,516px wide).
  test.describe("on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("the big view is wider than the screen and scrolls sideways", async ({ page }) => {
      await page.goto("/mpre/chapters/6/6.1.1");
      await page.waitForLoadState("networkidle");
      await page.locator(".reader-img-btn").first().click();
      const pane = page.getByRole("dialog");
      await expect(pane).toBeVisible();
      const size = await pane.evaluate((el) => ({
        img: (el.querySelector("img") as HTMLElement).getBoundingClientRect().width,
        left: (el.querySelector("img") as HTMLElement).getBoundingClientRect().left,
        scroll: el.scrollWidth,
        box: el.clientWidth,
      }));
      expect(size.img).toBe(720);
      // it starts at the left edge, where scrolling can reach it
      expect(size.left).toBeGreaterThanOrEqual(0);
      expect(size.scroll).toBeGreaterThan(size.box);
    });

    test("a comparison table wraps instead of running screens wide", async ({ page }) => {
      await page.goto("/mpre/chapters/13/13.2.5");
      const width = await page
        .locator(".tbl-scroll")
        .first()
        .evaluate((el) => el.scrollWidth);
      expect(width).toBeGreaterThanOrEqual(560);
      expect(width).toBeLessThanOrEqual(600);
    });
  });

  test("a section id that does not exist is a 404", async ({ page }) => {
    const response = await page.goto("/mpre/chapters/7/9.9");
    expect(response?.status()).toBe(404);
  });

  // Stage 7 part 1: a rule named in the text is a link to the section that
  // teaches it. The may-or-must table (7.3.3) names Rule 3.3(a)(2), which the
  // perjury protocol (7.3.1) teaches, so the link stays inside chapter 7 and
  // the landing is checked by its own heading. The mention of the screen's
  // own rule, had it one, would print plain; here every link leaves 7.3.3.
  test("a rule mention on a reading screen links to the section that teaches the rule", async ({ page }) => {
    await page.goto("/mpre/chapters/7/7.3.3");
    const link = page.locator('.reader a[href="/mpre/chapters/7/7.3.1"]').first();
    await expect(link).toBeVisible();
    await expect(link).toHaveText(/^Rule 3\.3/);
    await expect(page.locator('.reader a[href="/mpre/chapters/7/7.3.3"]')).toHaveCount(0);
    await link.click();
    await expect(page).toHaveURL(/\/mpre\/chapters\/7\/7\.3\.1$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("7.3.1");
  });
});
