import { test, expect } from "@playwright/test";

/**
 * Flashcards with no account, and the one practice screen that needs one.
 *
 * A visitor can browse the deck and flip and rate every card; nothing is kept,
 * and the one line under the deck says so. Chapter 7 carries 32 cards, which
 * is the file's count, so a wrong number here is a deck that is not that file.
 */
test.describe("flashcards, signed out", () => {
  test("the hub files the deck by chapter", async ({ page }) => {
    await page.goto("/mpre/practice/cards");

    await expect(page.getByRole("heading", { name: "Flashcards" })).toBeVisible();
    await expect(page.locator(".mstat")).toHaveText("342 cards");

    // Twenty-four chapters, and no due line: nothing is scheduled for a
    // reader whose ratings are not kept.
    const rows = page.locator(".cardslist-ch .crow");
    await expect(rows).toHaveCount(24);
    await expect(rows.first().locator(".crow-no")).toHaveText("01");
    await expect(page.locator(".crow-due")).toHaveCount(0);
    await expect(page.getByText("Due today")).toHaveCount(0);

    await expect(
      page.getByText("Ratings are not saved until you have an account."),
    ).toBeVisible();

    // The whole deck, and one chapter, are both a click away.
    await expect(
      page.getByRole("link", { name: /The whole deck/ }),
    ).toHaveAttribute("href", "/mpre/practice/cards/all");
    // Signed out nothing is scheduled, so no row claims to have been reviewed.
    await expect(page.getByText("reviewed")).toHaveCount(0);
    await page.locator(".cardslist-ch .crow").nth(6).click();
    await expect(page).toHaveURL("/mpre/practice/cards/ch-7");
  });

  test("a card flips with the keyboard and a rating moves on", async ({ page }) => {
    await page.goto("/mpre/practice/cards/ch-7");

    const player = page.locator(".cp");
    await expect(player.locator(".cp-lab")).toHaveText(/Card 1 of 32/);
    // The chapter is the breadcrumb's, above the deck — the card's own label
    // does not say it a second time.
    await expect(player.locator(".cp-lab")).not.toHaveText(/Chapter 7/);
    await expect(page.locator(".cphead .label")).toContainText("Chapter 7");
    // The back is not on the page before it is asked for.
    await expect(player.locator(".cp-back")).toHaveCount(0);
    await expect(player.locator(".cp-rate")).toHaveCount(0);

    await page.keyboard.press("Space");
    await expect(player.locator(".cp-back")).toBeVisible();
    await expect(player.locator(".cp-ptr")).toHaveText(/Section 7\./);
    await expect(player.locator(".cp-rate")).toHaveCount(4);
    // Four rows on one scale, each with the words a reader would use beside
    // the word the scheduler uses.
    await expect(player.locator(".cp-word")).toHaveText([
      "Again",
      "Hard",
      "Good",
      "Easy",
    ]);
    await expect(player.locator(".cp-hint")).toHaveText([
      "forgot it",
      "got there slowly",
      "knew it",
      "no thinking needed",
    ]);

    // 3 is Good: the button it presses goes amber, and only then does the
    // deck move on. Without the hold a keystroke rates and advances inside one
    // frame and the reader never sees which of the four they pressed.
    //
    // What is read here is what the reader is served. The player also writes
    // the press to a `data-rated` attribute, but that is instrumentation the
    // production build strips (`CardPlayer.tsx`, `ratingMarks`), so a spec
    // that reads it can never run against a deployment. The visible
    // consequence of the press is the deck moving on: the counter advances,
    // the back is put away, and no button is left amber behind it.
    await page.keyboard.press("3");

    await expect(player.locator(".cp-lab")).toHaveText(/Card 2 of 32/);
    await expect(player.locator(".cp-back")).toHaveCount(0);
    // The amber belongs to the press, not to the next card.
    await expect(player.locator(".cp-rate-on")).toHaveCount(0);

    // Nothing was saved, and that is the only thing the page says about it.
    // Card ratings are not kept in the browser, so the line under the cards
    // promises only what an account saves from now on.
    await expect(
      page.getByRole("link", {
        name: "Create a free account to save your card ratings from now on.",
      }),
    ).toHaveAttribute("href", "/sign-up?next=%2Fmpre%2Fpractice%2Fcards%2Fch-7");
    await expect(page.getByText("Next review")).toHaveCount(0);
  });

  test("a scope word that does not exist is a wrong URL", async ({ page }) => {
    const res = await page.goto("/mpre/practice/cards/nope");
    expect(res?.status()).toBe(404);
    // `ch-07` is not a second URL for chapter 7.
    expect((await page.goto("/mpre/practice/cards/ch-07"))?.status()).toBe(404);
    expect((await page.goto("/mpre/practice/cards/ch-99"))?.status()).toBe(404);
  });
});

test.describe("misses, signed out", () => {
  /**
   * The misses page is public: a visitor reaches it and is told what a miss is
   * and what an account buys, rather than being bounced to a sign-in form for
   * a screen they have not seen yet.
   */
  test("a visitor is told what a miss is, and offered an account", async ({ page }) => {
    await page.goto("/mpre/practice/misses");

    await expect(page).toHaveURL("/mpre/practice/misses");
    await expect(page.getByRole("heading", { name: "Misses" })).toBeVisible();
    await expect(
      page.getByText(
        "A miss is a question you answered wrong the last time you tried it.",
      ),
    ).toBeVisible();
    // An empty screen that says only "nothing here" leaves the reader to
    // guess what would have been here, so the row's own shape is printed.
    await expect(page.locator(".miss-shape")).toContainText(
      "the question’s first line",
    );
    await expect(
      page.getByRole("link", { name: "Create a free account to keep your progress." }),
    ).toHaveAttribute("href", "/sign-up?next=%2Fmpre%2Fpractice%2Fmisses");
  });
});
