import { test, expect } from "@playwright/test";

/**
 * The five products as pages, read by someone with no account.
 *
 * The whole point of the phase is that these five are open: the strategy, the
 * schedules, the one-sheet, the review sheet and the rule index are the text
 * of five of the ten PDFs, and a visitor reads them without signing in. So
 * every test here runs signed out, and what it pins is the frame the five
 * share — the file's own H1, the rail that lists what is on the page, and the
 * line offering the PDF — plus the one thing each page does that the others
 * do not.
 *
 * The frame is what they share BELOW the fold. Above it they share nothing:
 * each opens on its own content at its own size, and the first test in this
 * file measures the five H1s to hold that. It is measured and not asserted
 * off a class name because the fault it guards against — five headings at one
 * size on one line — is a rendered fact and not a markup one.
 *
 * The rail folds into a disclosure below 1180px (see `products.css`), so the
 * rail tests set a desktop viewport rather than trusting the runner's
 * default to stay on the wide side of that line.
 *
 * The rail is found by its class and not by `aria-label="Contents"`, because
 * it no longer has one: it is named by the head inside it (`aria-labelledby`)
 * rather than by a second copy of the same word sitting on top of it.
 */

/** The wide side of the rail's breakpoint. */
const DESKTOP = { width: 1440, height: 900 };

/**
 * What each page is, as the page itself prints it: the H1 out of the file,
 * and how many sections the rail lists.
 *
 * The counts are the files' own section counts, not a shape this spec
 * prefers — the review sheet has a section per chapter, so 24, and the rule
 * index has one per code, so 2. A file that grows a section fails here, which
 * is the point: the rail is generated from the file and this is the only
 * place that says what the file contains.
 */
const PAGES = [
  {
    name: "strategy",
    h1: "Exam strategy",
    sections: 6,
    pdf: "/files/mpre/07-EXAM-STRATEGY.pdf",
  },
  {
    name: "schedules",
    h1: "Study schedules",
    sections: 7,
    pdf: "/files/mpre/08-STUDY-SCHEDULES.pdf",
  },
  {
    name: "exam-dates",
    h1: "MPRE exam dates",
    sections: 5,
    pdf: null,
  },
  {
    name: "one-sheet",
    h1: "The one-sheet",
    sections: 13,
    pdf: "/files/mpre/06-ONE-SHEET.pdf",
  },
  {
    name: "review-sheet",
    h1: "Review sheet — every night-before checklist in one place",
    sections: 24,
    pdf: "/files/mpre/09-REVIEW-SHEET.pdf",
  },
  {
    name: "rule-index",
    h1: "Rule index",
    sections: 2,
    pdf: "/files/mpre/10-RULE-INDEX.pdf",
  },
] as const;

test.describe("the six product pages, signed out", () => {
  test.use({ viewport: DESKTOP });

  for (const product of PAGES) {
    test(`${product.name} prints its own heading and lists its sections`, async ({
      page,
    }) => {
      await page.goto(`/mpre/${product.name}`);

      // The H1 is the file's title. Nothing on this page is rewritten, so a
      // heading that does not match means the page stopped reading the file.
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(product.h1);

      // The rail lists the sections, as links to the ids on the page — the
      // list is the contents, so every entry has to land somewhere.
      const rail = page.locator("aside.prod-rail");
      await expect(rail).toBeVisible();
      // Named by the head it already contains, not beside it.
      await expect(rail).toHaveAttribute("aria-labelledby", "prod-contents-head");
      await expect(rail).not.toHaveAttribute("aria-label", /./);
      const entries = rail.locator("ol.prod-toc > li > a");
      await expect(entries).toHaveCount(product.sections);

      const first = entries.first();
      const href = await first.getAttribute("href");
      expect(href).toMatch(/^#.+/);
      await expect(page.locator(href!)).toHaveCount(1);
      await expect(first).not.toBeEmpty();

      // And the offer of the PDF the page is the text of. The exam dates have
      // none: they go out of date, so nothing printed carries them.
      const link = page.getByRole("link", { name: "Download the PDF" });
      if (product.pdf) await expect(link).toHaveAttribute("href", product.pdf);
      else await expect(link).toHaveCount(0);
    });
  }

  /**
   * The PDF behind each page is really there. Fetched rather than clicked:
   * what is under test is that the href resolves, and a browser asked to open
   * a PDF opens a viewer, which is not this site's business.
   */
  for (const product of PAGES.filter((p) => p.pdf)) {
    test(`${product.name} offers a PDF that resolves`, async ({ page, request }) => {
      await page.goto(`/mpre/${product.name}`);
      const href = await page
        .getByRole("link", { name: "Download the PDF" })
        .getAttribute("href");
      expect(href).toBe(product.pdf);

      const res = await request.get(href!);
      expect(res.status()).toBe(200);
      expect(res.headers()["content-type"]).toBe("application/pdf");
    });
  }
});

/**
 * The five mastheads, measured.
 *
 * Each product opens on its own content, and the page's title leads it at the
 * size Chapters and Practice use (December audit, report 07, item 12). A class
 * name cannot prove a size, so the browser is asked.
 */
test.describe("the five products open their own way", () => {
  test.use({ viewport: DESKTOP });

  test("the title is the big heading on each of them", async ({ page }) => {
    const seen: { name: string; size: number }[] = [];

    for (const product of PAGES) {
      await page.goto(`/mpre/${product.name}`);
      const h1 = page.getByRole("heading", { level: 1 });
      const size = await h1.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
      seen.push({ name: product.name, size });
    }

    // Four titles at one size; the rule index's sits beside its count.
    for (const h of seen) expect(h.size, h.name).toBe(h.name === "rule-index" ? 33 : 42);
  });

  /**
   * And each opening carries a figure the other four do not. The strategy
   * has none.
   */
  test("four of the five carry a figure under or beside the title", async ({ page }) => {
    const sizes: number[] = [];
    for (const [name, selector] of [
      ["review-sheet", ".open-sheet-fig"],
      ["schedules", ".open-plans-fig"],
      ["one-sheet", ".open-one-fig"],
      ["rule-index", ".open-index-fig"],
    ] as const) {
      await page.goto(`/mpre/${name}`);
      const fig = page.locator(selector).first();
      await expect(fig).toBeVisible();
      sizes.push(
        await fig.evaluate((node) => parseFloat(getComputedStyle(node).fontSize)),
      );
    }
    // Under the 42px title on the first three; the rule index's count is its
    // own instrument, 42px beside a 33px name.
    expect(sizes).toEqual([33, 33, 33, 42]);

    await page.goto("/mpre/strategy");
    await expect(page.locator('[class^="open-"], [class*=" open-"]')).toHaveCount(0);
  });

  /**
   * The one-sheet's amber: a 1px rule whose WIDTH is the heaviest subject's
   * share of the exam. One mark, and the only amber in any of the openings.
   */
  test("the one-sheet draws its heaviest band as a hairline of amber", async ({
    page,
  }) => {
    await page.goto("/mpre/one-sheet");
    const bar = page.locator(".open-one-bar");
    await expect(bar).toHaveCount(1);
    const drawn = await bar.evaluate((node) => {
      const s = getComputedStyle(node);
      const parent = node.parentElement!.getBoundingClientRect().width;
      return {
        height: node.getBoundingClientRect().height,
        colour: s.backgroundColor,
        share: node.getBoundingClientRect().width / parent,
      };
    });
    expect(drawn.height).toBeLessThanOrEqual(1.5);
    expect(drawn.colour).toBe("rgb(194, 132, 26)"); // --sig, a mark not text
    // The file says 12–18%, so the rule runs 18% of the measure.
    expect(drawn.share).toBeGreaterThan(0.15);
    expect(drawn.share).toBeLessThan(0.21);
  });

  /** The schedules' three columns are the comparison, and each is a link. */
  test("the schedules open on the three plans compared", async ({ page }) => {
    await page.goto("/mpre/schedules");
    const columns = page.locator(".open-plans-col");
    await expect(columns).toHaveCount(3);

    // The figures are the three lengths, and the hours come off FACTS.
    await expect(columns.nth(0).locator(".open-plans-fig")).toHaveText("7");
    await expect(columns.nth(1).locator(".open-plans-fig")).toHaveText("14");
    await expect(columns.nth(2).locator(".open-plans-fig")).toHaveText("30");
    for (const [i, hours] of [49, 52, 55].entries()) {
      await expect(columns.nth(i).locator(".open-plans-hours")).toHaveText(`${hours} h`);
    }

    // And the whole column is the way down to that plan's own table.
    const first = columns.first().locator("a.open-plans-link");
    const href = await first.getAttribute("href");
    expect(href).toMatch(/^#the-.+-plan$/);
    await first.click();
    await expect(page.locator(`section${href}`)).toBeInViewport();
  });
});

/**
 * The rule index's reason to exist: a hundred rules, and a way to get to one
 * of them without scrolling. The jump is ids as numbers, so clicking a number
 * has to land the reader on that rule and not near it.
 *
 * It is the MASTHEAD now: a lookup instrument that sits under the title, the
 * PDF line and the contents is not a lookup instrument. So the test also pins
 * where it is — above the PDF line — and that no line of it ever opens on a
 * separator.
 */
test.describe("the rule index jumps to a rule", () => {
  test.use({ viewport: DESKTOP });

  test("clicking 1.6 on the mono jump line lands on Rule 1.6", async ({ page }) => {
    await page.goto("/mpre/rule-index");

    const jump = page.locator('nav[aria-label="Jump to a rule"]');
    await expect(jump).toBeVisible();

    // In the masthead, above the line offering the PDF.
    const run = (await jump.boundingBox())!;
    const pdf = (await page.locator(".prod-pdf").boundingBox())!;
    expect(run.y).toBeLessThan(pdf.y);

    // The count in the masthead is the number of links in the run.
    const numbers = await jump.locator("a").count();
    await expect(page.locator(".open-index-fig")).toContainText(String(numbers));
    // Two codes, two lines: the Rules of Professional Conduct and the Code of
    // Judicial Conduct.
    const lines = jump.locator("p.ri-jump-row");
    await expect(lines).toHaveCount(2);

    // A line of numbers, not a list of chips: no list at all in here, and the
    // numbers are separated by dots the reader is not asked to read.
    await expect(jump.locator("ul, ol")).toHaveCount(0);
    await expect(jump.locator(".ri-jump-dot").first()).toBeVisible();

    // And nothing in the jump carries a border, which is what a chip is.
    const bordered = await jump.locator("a").evaluateAll((nodes) =>
      nodes.filter((n) => getComputedStyle(n).borderTopWidth !== "0px").length,
    );
    expect(bordered).toBe(0);

    // No dot ever wraps away from the number it FOLLOWS: a line of a hundred
    // numbers breaks many times, and never between the two.
    const split = await jump.locator(".ri-jump-n").evaluateAll((nodes) =>
      nodes.filter((n) => n.getClientRects().length > 1).length,
    );
    expect(split).toBe(0);

    // And the fault the binding is FOR: no line of the run may open on a
    // separator. Every dot must have its own number to the left of it, on the
    // same line — the dot belongs to the number before it, not after it.
    const orphans = await jump.locator(".ri-jump-dot").evaluateAll((dots) =>
      dots.filter((dot) => {
        const d = dot.getBoundingClientRect();
        const n = dot.previousElementSibling?.getBoundingClientRect();
        return !n || n.left >= d.left || Math.abs(n.top - d.top) > d.height;
      }).length,
    );
    expect(orphans).toBe(0);

    const rule = page.locator("li#rule-1-6");
    await expect(rule).toContainText("Rule 1.6");

    await lines.first().locator('a[href="#rule-1-6"]').click();

    // `:target` is what the highlight on the row is drawn from, so it is what
    // "landed on it" means here — and the row has to be on the screen, not
    // merely in the document.
    await expect(page.locator("li#rule-1-6:target")).toHaveCount(1);
    await expect(rule).toBeInViewport();
  });

  /** The register: the number in its own column, the title beside it. */
  test("prints every rule as a number column and a text column", async ({ page }) => {
    await page.goto("/mpre/rule-index");
    const row = page.locator("li#rule-1-6");
    await expect(row.locator(".ri-no")).toHaveText("Rule 1.6");
    await expect(row.locator(".ri-txt")).toContainText("Confidentiality of Information");
  });
});

/**
 * The one amber mark on a public page: the rail says which section the reader
 * is currently inside. Anchors and the keyboard still do the navigating —
 * this only puts a slug beside the line.
 */
test.describe("the contents rail follows the reader", () => {
  test.use({ viewport: DESKTOP });

  test("marks the section the reader has scrolled into", async ({ page }) => {
    await page.goto("/mpre/strategy");

    const marked = page.locator("aside.prod-rail .prod-toc li[data-here]");
    // Nothing is marked before anything has been scrolled into the band.
    await expect(marked).toHaveCount(0);

    const decoder = page.locator("section#the-call-decoder");
    await decoder.scrollIntoViewIfNeeded();

    await expect(marked).toHaveCount(1);
    await expect(marked.locator("a")).toHaveAttribute("href", "#the-call-decoder");
    await expect(marked.locator("a")).toHaveAttribute("aria-current", "true");

    // The anchors are the browser's own and are untouched by the mark.
    await page.locator('aside.prod-rail a[href="#the-five-steps"]').click();
    await expect(page).toHaveURL(/#the-five-steps$/);
    await expect(page.locator("section#the-five-steps")).toBeInViewport();
  });
});

/**
 * The schedules page carries the three plan tables. Signed out there is no
 * plan to mark, so what is printed is what the PDF prints: three tables, no
 * tag on any of them.
 */
test.describe("the schedules print the three plans", () => {
  test.use({ viewport: DESKTOP });

  test("three plan tables, and no plan marked for a visitor", async ({ page }) => {
    await page.goto("/mpre/schedules");

    const tables = page.locator("table.plan-table");
    await expect(tables).toHaveCount(3);
    await expect(tables.first().locator("tbody tr").first()).toBeVisible();

    // Nothing is anybody's plan, and no row is anybody's day.
    await expect(page.locator(".plan-tag")).toHaveCount(0);
    await expect(page.locator(".plan-slug")).toHaveCount(0);
    await expect(page.locator('tr[aria-current="step"]')).toHaveCount(0);

    // The three headings the tables belong to.
    for (const name of ["The 7-day plan", "The 14-day plan", "The 1-month plan"]) {
      await expect(
        page.getByRole("heading", { name, level: 2 }),
      ).toBeVisible();
    }
  });
});

/**
 * Below the rail's breakpoint the contents are still on the page — as a
 * closed disclosure above the text, which is the browser's own and needs no
 * JavaScript. A phone with no contents at all is a 24-section page with no
 * way through it.
 */
test.describe("the contents on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the rail becomes a closed Contents disclosure", async ({ page }) => {
    await page.goto("/mpre/review-sheet");

    await expect(page.locator("aside.prod-rail")).toBeHidden();

    const fold = page.locator("details.prod-fold");
    await expect(fold).toBeVisible();
    await expect(fold).not.toHaveAttribute("open", /.*/);

    await fold.getByText("Contents").click();
    await expect(fold.locator("ol.prod-toc > li > a")).toHaveCount(24);
  });
});
