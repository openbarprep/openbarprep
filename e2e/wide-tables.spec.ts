import { test, expect, type Page } from "@playwright/test";

/**
 * Wide tables (5 Nov 2026, the owner's pick "B: wide tables only"), signed
 * out. On a laptop a table in the reading column of a section page was held
 * to the text's width while the space to its right stood empty; 7.3.3's
 * table, for one, was 554px wide beside about 470px of nothing. From 1180px
 * up (where the margin labels come in) a reading-column table now keeps its
 * left edge on the text's left edge and runs right: on a page with no rail
 * to the grid's right edge, on a page with a rail to the rail's column, one
 * grid gap short of the rail. The text measure, phones and tablets are as
 * they were. A table inside a callout (a rule box, say) is left alone.
 */

const SIX = ["7.3.3", "8.3.1", "5.1.4", "13.2.5", "24.3", "23.1.1"];
const url = (id: string) => `/mpre/chapters/${id.split(".")[0]}/${id}`;

/**
 * The first body paragraph's width on `main` (c66dd41) before this change,
 * measured on the preview: the reading column's 62ch measure less the 104px
 * label track and its 24px gap at 1440, and the column's own track less the
 * same 128px at 1280, where the track is narrower than the measure.
 */
const TEXT_WIDTH: Record<number, number> = { 1440: 554, 1280: 531 };

type Box = { left: number; right: number; width: number };
type Geo = {
  tbl: Box;
  p: Box;
  col: Box;
  grid: Box;
  rail: Box | null;
  gap: number;
  read: number;
};

/** Where the first reading-column table, the first body paragraph, the column, the grid and the rail sit. */
async function geo(page: Page): Promise<Geo> {
  const tbl = page.locator(".sec-read > .blk > .bcol > .tbl, .sec-read > .blk > .bcol > .rowx > .tbl").first();
  await expect(tbl).toBeVisible();
  return page.evaluate(() => {
    const box = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width };
    };
    const tbl = document.querySelector(
      ".sec-read > .blk > .bcol > .tbl, .sec-read > .blk > .bcol > .rowx > .tbl",
    )!;
    const p = document.querySelector(".sec-read > .blk > .bcol > p")!;
    const grid = document.querySelector(".sec-grid")!;
    // the --read measure, resolved on the paragraph itself (62ch of its own font)
    const probe = document.createElement("div");
    probe.style.width = "var(--read)";
    probe.style.position = "absolute";
    probe.style.visibility = "hidden";
    p.parentElement!.appendChild(probe);
    const read = probe.getBoundingClientRect().width;
    probe.remove();
    return {
      tbl: box(tbl)!,
      p: box(p)!,
      col: box(document.querySelector(".sec-col"))!,
      grid: box(grid)!,
      rail: box(document.querySelector(".srail")),
      gap: parseFloat(getComputedStyle(grid).columnGap),
      read,
    };
  });
}

for (const vp of [
  { width: 1440, height: 900 },
  { width: 1280, height: 900 },
]) {
  test.describe(`wide tables, laptop ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: vp });

    test("7.3.3 (no rail): the table runs from the text's left edge to the grid's right edge", async ({ page }) => {
      await page.goto(url("7.3.3"));
      const g = await geo(page);
      expect(g.rail).toBeNull();
      expect(g.tbl.width).toBeGreaterThanOrEqual(g.p.width + 200);
      expect(Math.abs(g.tbl.left - g.p.left)).toBeLessThanOrEqual(1);
      expect(g.tbl.right).toBeLessThanOrEqual(g.grid.right + 1);
      // and it reaches that edge: the empty rail track is what it takes
      expect(g.tbl.right).toBeGreaterThanOrEqual(g.grid.right - 1);
    });

    test("23.1.1 (rail): the table stays a grid gap clear of the rail", async ({ page }) => {
      await page.goto(url("23.1.1"));
      const g = await geo(page);
      expect(g.rail).not.toBeNull();
      expect(Math.abs(g.tbl.left - g.p.left)).toBeLessThanOrEqual(1);
      expect(g.tbl.right).toBeLessThanOrEqual(g.rail!.left - 24);
      // never past the rail's column: one grid gap short of the rail
      expect(g.tbl.right).toBeLessThanOrEqual(g.rail!.left - g.gap + 1);
      if (vp.width === 1440) {
        // the column is wider than the measure here, so the table grows into it
        expect(g.tbl.width).toBeGreaterThan(g.p.width + 1);
        expect(g.tbl.right).toBeGreaterThanOrEqual(g.rail!.left - g.gap - 1);
      } else {
        // At 1280 the column's track (659px) is narrower than the 62ch
        // measure, so the text already runs to the column's right edge and
        // the rule (one grid gap short of the rail) leaves the table no room
        // to grow: it is as wide as the text, and no narrower.
        expect(g.tbl.width).toBeGreaterThanOrEqual(g.p.width - 1);
        expect(g.tbl.right).toBeGreaterThanOrEqual(g.rail!.left - g.gap - 1);
      }
    });

    for (const id of ["7.3.3", "7.1"]) {
      test(`${id}: the text measure does not change`, async ({ page }) => {
        await page.goto(url(id));
        const width = await page
          .locator(".sec-read > .blk > .bcol > p")
          .first()
          .evaluate((p) => {
            const probe = document.createElement("div");
            probe.style.width = "var(--read)";
            probe.style.position = "absolute";
            probe.style.visibility = "hidden";
            p.parentElement!.appendChild(probe);
            const read = probe.getBoundingClientRect().width;
            probe.remove();
            return { p: p.getBoundingClientRect().width, read };
          });
        expect(width.p).toBeLessThanOrEqual(width.read);
        expect(width.p).toBeLessThanOrEqual(TEXT_WIDTH[vp.width] + 1);
        expect(width.p).toBeGreaterThanOrEqual(TEXT_WIDTH[vp.width] - 1);
      });
    }
  });
}

for (const vp of [
  { width: 1440, height: 900 },
  { width: 1280, height: 900 },
]) {
  // Fix round 1: with JavaScript off (and for a moment while a page loads),
  // a tappable table's wrapper also shows the book's plain list of examples.
  // The table is widened; the list must keep the text's width.
  test.describe(`wide tables, laptop ${vp.width}x${vp.height}, JavaScript off`, () => {
    test.use({ viewport: vp, javaScriptEnabled: false });
    for (const id of ["7.3.3", "8.3.1", "5.1.4"]) {
      test(`${id}: the plain list of examples under the table is no wider than the text`, async ({ page }) => {
        await page.goto(url(id));
        const list = page.locator(".sec-read .rowx > .rowx-fallback");
        await expect(list).toHaveCount(1);
        const w = await page.evaluate(() => {
          const p = document.querySelector(".sec-read > .blk > .bcol > p")!.getBoundingClientRect();
          const list = document.querySelector(".sec-read .rowx > .rowx-fallback")!;
          const lines = [...list.querySelectorAll("p, li")].map((el) => el.getBoundingClientRect().right);
          const t = document.querySelector(".sec-read .rowx > .tbl")!.getBoundingClientRect();
          return { p: p.width, pRight: p.right, list: list.getBoundingClientRect().width, right: Math.max(...lines), lines: lines.length, tbl: t.width };
        });
        expect(w.lines).toBeGreaterThan(0);
        expect(w.list).toBeLessThanOrEqual(w.p + 1);
        expect(w.right).toBeLessThanOrEqual(w.pRight + 1);
        // the table itself is still the wide one
        expect(w.tbl).toBeGreaterThan(w.p + 200);
      });
    }
  });

  // Fix round 1: a table inside a callout box is out of scope and keeps its
  // old width. 23.2.2's rule box holds one; on `main` it is as wide as the
  // text (554px at 1440, 531px at 1280, measured on the preview).
  test.describe(`wide tables, laptop ${vp.width}x${vp.height}: a table in a callout`, () => {
    test.use({ viewport: vp });
    test("23.2.2: the table in the rule box keeps the text's width", async ({ page }) => {
      await page.goto(url("23.2.2"));
      const tbl = page.locator(".sec-read .rule .tbl").first();
      await expect(tbl).toBeVisible();
      const w = await page.evaluate(() => ({
        tbl: document.querySelector(".sec-read .rule .tbl")!.getBoundingClientRect().width,
        p: document.querySelector(".sec-read > .blk > .bcol > p")!.getBoundingClientRect().width,
      }));
      expect(Math.abs(w.tbl - w.p)).toBeLessThanOrEqual(1);
      expect(w.tbl).toBeLessThanOrEqual(TEXT_WIDTH[vp.width] + 1);
    });
  });
}

for (const vp of [
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 1024, height: 768 },
]) {
  test.describe(`wide tables, ${vp.name} ${vp.width}x${vp.height}: as before`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });
    for (const id of ["7.3.3", "23.1.1"]) {
      test(`${id}: the table box is no wider than the column`, async ({ page }) => {
        await page.goto(url(id));
        const g = await geo(page);
        expect(g.tbl.width).toBeLessThanOrEqual(g.col.width + 1);
        expect(g.tbl.right).toBeLessThanOrEqual(g.col.right + 1);
      });
    }
  });
}

for (const vp of [
  { width: 1440, height: 900 },
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`wide tables, no sideways page scroll at ${vp.width}`, () => {
    test.use({ viewport: vp });
    for (const id of SIX) {
      test(`${id}: the page does not scroll sideways`, async ({ page }) => {
        await page.goto(url(id));
        await expect(page.locator(".sec-read .tbl").first()).toBeVisible();
        const sideways = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          inner: window.innerWidth,
        }));
        expect(sideways.scroll).toBeLessThanOrEqual(sideways.inner);
      });
    }
  });
}

test.describe("wide tables, laptop 1440x900: the six tables fit their boxes", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  for (const id of SIX) {
    test(`${id}: no sideways scroll inside the table's box`, async ({ page }) => {
      await page.goto(url(id));
      const boxes = page.locator(".sec-read > .blk > .bcol > .tbl > .tbl-scroll, .sec-read > .blk > .bcol > .rowx > .tbl > .tbl-scroll");
      await expect(boxes.first()).toBeVisible();
      const fits = await boxes.evaluateAll((els) =>
        els.map((el) => ({ scroll: el.scrollWidth, client: el.clientWidth })),
      );
      expect(fits.length).toBeGreaterThan(0);
      for (const f of fits) expect(f.scroll).toBeLessThanOrEqual(f.client + 1);
    });
  }

  test("7.3.3: the tall box still scrolls down, and its hint line shows", async ({ page }) => {
    await page.goto(url("7.3.3"));
    const tbl = page.locator(".sec-read .tbl").first();
    const box = tbl.locator(":scope > .tbl-scroll");
    await expect(tbl.locator(":scope > .tbl-hint")).toBeVisible();
    await expect(tbl.locator(":scope > .tbl-hint span:visible")).toHaveText(["Scroll inside the table for more rows"]);
    const tall = await box.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
    expect(tall.scroll).toBeGreaterThan(tall.client);
  });
});
