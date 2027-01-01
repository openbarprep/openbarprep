import { test, expect, type Page } from "@playwright/test";

/**
 * The small look fixes of December 2026 (audit report 07), where only a real
 * browser can answer: how tall a tap area is, whether the slim footer is clear
 * of the phone's tab bar, that opening Downloads fetches no PDF, and that the
 * front page's question works. Signed out throughout.
 */

const PHONE = { width: 375, height: 812 };

/** How far up and down from its middle a link still answers, in px. */
async function tapHeights(page: Page, selector: string): Promise<{ words: string; tall: number }[]> {
  // `next dev` (GitHub's run) puts its own badge in the corner, over the
  // first footer link. No reader has it.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  return page.locator(selector).evaluateAll((nodes) =>
    nodes
      .filter((n) => (n as HTMLElement).offsetParent !== null)
      .map((node) => {
        node.scrollIntoView({ block: "center" });
        const r = node.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const mid = r.top + r.height / 2;
        const hits = (y: number) => {
          const at = document.elementFromPoint(x, y);
          return !!at && (at === node || node.contains(at));
        };
        let up = 0;
        let down = 0;
        while (up < 40 && hits(mid - up - 1)) up++;
        while (down < 40 && hits(mid + down + 1)) down++;
        return { words: node.textContent ?? "", tall: up + down };
      }),
  );
}

test.describe("on a phone", () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  for (const [path, selector] of [
    ["/", ".pubbar a, .pubbar button, .homego a, .pubfoot a"],
    ["/sign-in", ".authcol a"],
    ["/mpre/downloads", ".drow-read a"],
    ["/mpre/strategy", ".prod-pdf a, .sfoot a, header .tap"],
    ["/mpre/chapters", "main ul .tap"],
  ] as const) {
    test(`${path}: the small links answer about 44px tall`, async ({ page }) => {
      await page.goto(path);
      const found = await tapHeights(page, selector);
      expect(found.length).toBeGreaterThan(0);
      // 38 and not 44: two lines of links may share a few pixels.
      for (const { words, tall } of found) expect(tall, words).toBeGreaterThanOrEqual(38);
    });
  }

  test("the course footer ends above the tab bar and covers nothing", async ({ page }) => {
    for (const path of ["/mpre/practice/rounds/1", "/mpre/exams", "/mpre/chapters/13/13.2.5"]) {
      await page.goto(path);
      const foot = page.locator("footer.sfoot");
      await expect(foot.getByRole("link")).toHaveText(["Terms", "Privacy", "Corrections", "Code", "Contact"]);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const box = (await foot.boundingBox())!;
      const bar = (await page.locator(".mnav").boundingBox())!;
      const main = (await page.locator("main").boundingBox())!;
      expect(box.y + box.height, path).toBeLessThanOrEqual(bar.y + 1);
      expect(box.y, path).toBeGreaterThanOrEqual(main.y + main.height - 1);
    }
  });
});

test("opening Downloads fetches no PDF", async ({ page }) => {
  const pdfs: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes(".pdf")) pdfs.push(r.url());
  });
  await page.goto("/mpre/downloads");
  await expect(page.locator('a[href^="/files/mpre/"]')).toHaveCount(10);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForLoadState("networkidle");
  expect(pdfs).toEqual([]);
});

test("the front page's question is answered on the spot, with no account", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  const card = page.locator(".hometry");
  await expect(card.locator(".qp-lab")).toHaveText("Chapter 13 · Rule 3.3(a)(3)");
  // The whole card is on the first screen of a small laptop.
  const check = card.getByRole("button", { name: "Check" });
  const box = (await check.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(768);
  await card.getByRole("radio").nth(0).click();
  await check.click();
  await expect(card.locator(".qp-eh")).toHaveCount(4);
  await expect(card.getByRole("link", { name: "More practice questions" })).toHaveAttribute(
    "href",
    "/mpre/practice",
  );
  await expect(page).toHaveURL("/");
});
