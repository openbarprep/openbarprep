import { test, expect } from "@playwright/test";

/**
 * The pages a visitor meets before there is an account: the course page, the
 * downloads, the house pages, and the route that serves a PDF.
 */
test.describe("public pages", () => {
  test("the course page names the course and points at the reader", async ({ page }) => {
    await page.goto("/mpre");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("The MPRE, Complete");
    await expect(page.getByRole("link", { name: "Start reading" })).toHaveAttribute(
      "href",
      "/mpre/chapters",
    );
    // W3 in the December audit: the ways to the questions.
    for (const [name, href] of [
      ["Try a practice question", "/mpre/practice/rounds/1"],
      ["Practice", "/mpre/practice"],
      ["Flashcards", "/mpre/practice/cards"],
      ["Exams", "/mpre/exams"],
    ])
      await expect(page.getByRole("main").getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
    await expect(page.getByRole("heading", { name: "What is inside" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "A letter from the editor" })).toBeVisible();
  });

  test("downloads lists the ten files", async ({ page }) => {
    await page.goto("/mpre/downloads");

    const links = page.locator('a[href^="/files/mpre/"]');
    await expect(links).toHaveCount(10);
    await expect(links.first()).toHaveAttribute("href", "/files/mpre/01-BOOK.pdf");
    await expect(page.getByText(/MB/).first()).toBeVisible();
  });

  test("about, terms and privacy render", async ({ page }) => {
    await page.goto("/about");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("About Open Bar Prep");

    await page.goto("/terms");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Terms");
    await expect(page.getByText("Last updated 25 December 2026.")).toBeVisible();

    await page.goto("/privacy");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy");
    await expect(page.getByText("Last updated 26 December 2026.")).toBeVisible();
  });

  // A5 and F1-04: a shared link used to say "Open Bar Review" on every page,
  // with no address of its own. Now the share card carries the page's own
  // title (the tab's words) and its own address (the canonical one).
  for (const path of ["/", "/about", "/terms", "/mpre/chapters", "/mpre/chapters/1/1.1.1"]) {
    test(`${path} shares its own title and its own address`, async ({ page }) => {
      await page.goto(path);
      const title = await page.title();
      const meta = (sel: string) => page.locator(sel).getAttribute("content");
      expect(title).toContain("Open Bar Prep");
      expect(await meta('meta[property="og:title"]')).toBe(title);
      expect(await meta('meta[name="twitter:title"]')).toBe(title);
      // And its own sentence, not the one the whole site used to share.
      const says = await meta('meta[name="description"]');
      expect(says).not.toBe("The MPRE, Complete. A free MPRE course from Open Bar Prep.");
      expect(await meta('meta[property="og:description"]')).toBe(says);
      expect(await meta('meta[property="og:site_name"]')).toBe("Open Bar Prep");
      const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
      expect(await meta('meta[property="og:url"]')).toBe(canonical);
      expect(new URL(canonical!).pathname).toBe(path);
    });
  }

  test("the file route serves a PDF and refuses anything else", async ({ request }) => {
    const ok = await request.get("/files/mpre/01-BOOK.pdf");
    expect(ok.status()).toBe(200);
    expect(ok.headers()["content-type"]).toBe("application/pdf");

    expect((await request.get("/files/mpre/nope.pdf")).status()).toBe(404);
    expect((await request.get("/files/nope/01-BOOK.pdf")).status()).toBe(404);
  });
});

/**
 * The offer a visitor is given after their first answer is a round trip: the
 * sign-up page has to remember where they were, or creating the account costs
 * them the page they were on.
 */
test.describe("sign-up remembers where the reader was", () => {
  test("carries `next` into the form as a hidden field", async ({ page }) => {
    await page.goto("/sign-up?next=%2Fmpre%2Fchapters%2F7%2F7.1");
    await expect(
      page.getByRole("heading", { name: "Create a free account" }),
    ).toBeVisible();
    await expect(page.locator('form input[name="next"]')).toHaveValue(
      "/mpre/chapters/7/7.1",
    );
  });

  test("carries an empty field when there is nowhere to come back to", async ({
    page,
  }) => {
    await page.goto("/sign-up");
    await expect(page.locator('form input[name="next"]')).toHaveValue("");
  });

  // December audit, report 03 W4: the rule is on the page before anything is
  // typed, and the switch shows what was typed.
  test("says the 10-character rule, and the switch shows the password", async ({
    page,
  }) => {
    await page.goto("/sign-up");
    await expect(page.getByText("At least 10 characters.")).toBeVisible();
    const box = page.getByLabel("Password", { exact: true });
    await expect(box).toHaveAttribute("type", "password");
    await box.fill("a test only");
    await page.getByLabel("Show the password").check();
    await expect(box).toHaveAttribute("type", "text");
    await expect(box).toHaveValue("a test only");
    await page.getByLabel("Show the password").uncheck();
    await expect(box).toHaveAttribute("type", "password");
  });

  // F3-18: the links between the three auth pages keep it too, so "Already
  // have one? Sign in" from a question's prompt goes back to the question.
  test("keeps `next` on the links between sign up, sign in and reset", async ({
    page,
  }) => {
    const next = "%2Fmpre%2Fchapters%2F7%2F7.1";
    await page.goto(`/sign-up?next=${next}`);
    await expect(
      page.locator(`a[href="/sign-in?next=${next}"]`, { hasText: "Sign in" }),
    ).toHaveCount(1);
    await page.goto(`/sign-in?next=${next}`);
    await expect(page.getByRole("link", { name: "Create one" })).toHaveAttribute(
      "href",
      `/sign-up?next=${next}`,
    );
    await expect(page.getByRole("link", { name: "Forgot the password?" })).toHaveAttribute(
      "href",
      `/reset?next=${next}`,
    );
    await page.goto(`/reset?next=${next}`);
    await expect(page.getByRole("link", { name: "Back to sign in" })).toHaveAttribute(
      "href",
      `/sign-in?next=${next}`,
    );
  });
});

/**
 * F3-16: where "Delete my account" lands. Reached here by its address alone;
 * no browser test deletes an account.
 */
test("the account-deleted page says the account is gone", async ({ page }) => {
  const res = await page.goto("/account-deleted");
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Account deleted");
  await expect(
    page.getByText("Your account and everything saved with it have been deleted."),
  ).toBeVisible();
});

/**
 * The two things a phone used to lose.
 *
 * The downloads row's own affordance — the word that says what pressing the
 * row does — was `display: none` below 780px, which left a row whose only
 * mono words were "READ ON THE SITE": the one thing the row does NOT do.
 *
 * And the footer's separators. They were loose flex items; then they were
 * bound to the link AFTER each one, which put "· PRIVACY" at the start of a
 * wrapped line. They are bound to the word BEFORE each one now, which is the
 * site's single rule for separators — see `DotRun.tsx` — and what this test
 * holds is the rule: no line of the footer may OPEN on a dot.
 */
test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("a downloads row still says what pressing it does", async ({ page }) => {
    await page.goto("/mpre/downloads");
    const row = page.locator("a.drow").first();
    const go = row.locator(".drow-go");
    await expect(go).toBeVisible();
    await expect(go).toHaveText("Download");
    // Under the name, not beside it: the row has folded to two rows of grid.
    const name = await row.locator(".drow-name").boundingBox();
    const word = await go.boundingBox();
    expect(word!.y).toBeGreaterThan(name!.y);
  });

  test("the footer never opens a line on a separator", async ({ page }) => {
    await page.goto("/corrections");

    // House · Terms · Privacy · Corrections · Code · Contact: six items, five
    // dots, and the last word carries none.
    const items = page.locator(".pubfoot-item");
    await expect(items).toHaveCount(6);
    await expect(page.locator(".pubfoot-sep")).toHaveCount(5);

    // The footer does wrap at 390: this is the width the fault showed at.
    const lines = await page.locator(".pubfoot-item").evaluateAll((nodes) =>
      new Set(nodes.map((n) => Math.round(n.getBoundingClientRect().top))).size,
    );
    expect(lines).toBeGreaterThan(1);

    // Every dot has its own word to the left of it on the same line, so no
    // line can begin with one.
    const orphans = await page.locator(".pubfoot-sep").evaluateAll((dots) =>
      dots.filter((dot) => {
        const d = dot.getBoundingClientRect();
        const word = dot.previousElementSibling?.getBoundingClientRect();
        return !word || word.left >= d.left || Math.abs(word.top - d.top) > d.height;
      }).length,
    );
    expect(orphans).toBe(0);
  });
});
