import { test, expect, type Locator, type Page } from "@playwright/test";

/**
 * The whole practice journey a visitor can make, in one run: the front door,
 * the course text, the two questions at the end of a section, the practice
 * hub, a bank round, a mixed set, the deck, and the one screen that asks for
 * an account.
 *
 * Signed out from first click to last. Nothing here is saved, which is the
 * point: the single line under a card is the only thing that says so, and the
 * run itself is whole without an account.
 *
 * Every number below is the course files' own — 10 rounds, 12 subjects, 61
 * questions in round 1, 20 in a mixed set, 32 cards in chapter 7, and the two
 * answers in 7.1 (C, then D). A change to the bank changes this spec.
 */
/** A cold dev server compiles a route on first request, and this spec is the
 * first to ask for several of them; five seconds is not always enough for the
 * URL to land. Only the navigations get the longer wait. */
const NAV = { timeout: 20_000 };

/**
 * A keystroke only lands once the player has hydrated, and on a cold dev
 * server the first one can arrive before that. Repeating it is safe — picking
 * the same choice twice, or turning an already-turned card over — so the press
 * is repeated until the page shows it took.
 */
async function pressUntil(page: Page, key: string, took: Locator) {
  await expect(async () => {
    await page.keyboard.press(key);
    await expect(took).toHaveCount(1, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

test.describe("the practice journey, signed out", () => {
  test("home to a section, its questions, a round, a set and the deck", async ({
    page,
  }) => {
    test.slow();
    // --- the front door -------------------------------------------------
    await page.goto("/");
    await page.getByRole("link", { name: "Start reading" }).click();
    await expect(page).toHaveURL(/\/mpre\/chapters$/, NAV);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chapters");

    // --- chapter 7, then its first section ------------------------------
    await page.getByRole("link", { name: /^07 / }).click();
    await expect(page).toHaveURL(/\/mpre\/chapters\/7$/, NAV);
    await page.getByRole("link", { name: /^Start with 7\.1/ }).click();
    await expect(page).toHaveURL(/\/mpre\/chapters\/7\/7\.1$/, NAV);

    // --- the two questions at the end of the reading --------------------
    const card = page.locator(".qp");
    await expect(card.locator(".qp-lab")).toHaveText(/Question 1 of 2/);
    // Nothing is given away before the reader answers, and no account is
    // mentioned until there is something that would have been kept.
    await expect(card.getByText("is right")).toHaveCount(0);
    await expect(page.getByText("Create a free account")).toHaveCount(0);

    // The card's keys work while the card is on screen; a reader reaches the
    // questions by finishing the reading, so scroll there first.
    await card.scrollIntoViewIfNeeded();

    // 1 picks A; the answer is C, so this one is wrong on purpose.
    await pressUntil(page, "1", card.locator(".qp-row-picked"));
    await page.keyboard.press("Enter");
    await expect(card.getByText("Why C is right")).toBeVisible();
    // The reader's own letter is explained first, then the other two.
    await expect(card.locator(".qp-eh")).toHaveText([
      "Why C is right",
      "Why A is wrong",
      "Why B is wrong",
      "Why D is wrong",
    ]);
    await expect(card.locator(".qp-row-chosen-wrong")).toHaveCount(1);
    const prompt = page.getByRole("link", {
      name: "Create a free account to keep your progress.",
    });
    await expect(prompt).toHaveAttribute(
      "href",
      "/sign-up?next=%2Fmpre%2Fchapters%2F7%2F7.1",
    );

    // N moves on; 4 picks D, which is the answer here.
    await page.getByRole("button", { name: "Next question" }).click();
    await expect(card.locator(".qp-lab")).toHaveText(/Question 2 of 2/);
    await card.scrollIntoViewIfNeeded();
    await page.keyboard.press("4");
    await page.keyboard.press("Enter");
    await expect(card.getByText("Why D is right")).toBeVisible();
    await expect(card.locator(".qp-row-chosen-wrong")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Done" })).toBeVisible();

    // --- practice, from the sidebar -------------------------------------
    await page
      .getByRole("navigation", { name: "Study" })
      .getByRole("link", { name: "Practice" })
      .click();
    await expect(page).toHaveURL(/\/mpre\/practice$/, NAV);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Practice");

    const roundsBlk = page.locator("section[aria-labelledby='prac-rounds']");
    const mixedBlk = page.locator("section[aria-labelledby='prac-mixed']");
    await expect(roundsBlk.getByRole("link")).toHaveCount(10);
    await expect(mixedBlk.getByRole("link")).toHaveCount(12);
    // A visitor has nothing on file, so no row carries a progress bar and no
    // round claims to be done.
    await expect(page.locator(".prac-prog")).toHaveCount(0);
    await expect(page.locator(".prac-done")).toHaveCount(0);

    // --- round 1: three questions with the keyboard ---------------------
    await roundsBlk.getByRole("link", { name: /^R1 / }).click();
    await expect(page).toHaveURL(/\/mpre\/practice\/rounds\/1$/, NAV);
    await expect(page.locator(".run-rail-name")).toHaveText(
      "Confidentiality and privilege",
    );
    await expect(page.locator(".run-pos")).toHaveText("1 of 61");

    for (const n of [1, 2, 3]) {
      await expect(page.locator(".run-pos")).toContainText(`${n} of 61`);
      // Whatever the key is, 1 answers it; the run's score is what moves.
      await pressUntil(page, "1", card.locator(".qp-row-picked"));
      await page.keyboard.press("Enter");
      await expect(card.locator(".qp-row-correct")).toHaveCount(1);
      // The answer is on screen and is not kept, and the line under the card
      // is the whole of what the run says about that.
      await expect(prompt).toBeVisible();
      await page.keyboard.press("n");
    }
    await expect(page.locator(".run-pos")).toContainText("4 of 61");
    // Three answered: counted by the bar, and scored beside the position.
    await expect(page.locator(".run-prog")).toHaveAttribute(
      "aria-valuenow",
      "3",
    );
    await expect(page.locator(".run-pos")).toContainText(/\d correct$/);
    // A fresh question, so nothing is marked and nothing is offered yet.
    await expect(prompt).toHaveCount(0);

    // --- a mixed set ----------------------------------------------------
    // Three answers are on file this sitting, so leaving asks first (B4 in
    // the pre-beta audit) — a button that opens the confirm, not a link
    // straight off the round.
    await page.getByRole("button", { name: "Leave the round" }).click();
    await page.getByRole("link", { name: "Leave" }).click();
    await expect(page).toHaveURL(/\/mpre\/practice$/, NAV);
    await mixedBlk.getByRole("link", { name: /^S4 / }).click();
    await expect(page).toHaveURL(/\/mpre\/practice\/mixed\/3$/, NAV);
    await expect(page.locator(".run-rail-name")).toHaveText(
      "Conflicts of interest",
    );
    await expect(page.locator(".run-pos")).toHaveText("1 of 20");

    // --- the deck, and one card ----------------------------------------
    await page.goto("/mpre/practice/cards");
    await expect(page.getByRole("heading", { name: "Flashcards" })).toBeVisible();
    await page.getByRole("link", { name: /^07 .* cards/ }).click();
    await expect(page).toHaveURL(/\/mpre\/practice\/cards\/ch-7$/, NAV);

    const player = page.locator(".cp");
    await expect(player.locator(".cp-lab")).toHaveText(/Card 1 of 32/);
    await expect(player.locator(".cp-back")).toHaveCount(0);
    // Space turns the card over; 3 is Good, and the deck moves on.
    await pressUntil(page, "Space", player.locator(".cp-back"));
    await expect(player.locator(".cp-back")).toBeVisible();
    await expect(player.locator(".cp-rate")).toHaveCount(4);
    await page.keyboard.press("3");
    await expect(player.locator(".cp-lab")).toHaveText(/Card 2 of 32/);
    await expect(player.locator(".cp-back")).toHaveCount(0);
    // No schedule is kept for a visitor, so no next-review line is printed.
    await expect(page.getByText("Next review")).toHaveCount(0);

    // --- misses, the one screen that needs an account -------------------
    // Public like the rest of practice, but the queue is made of saved
    // answers, so a visitor gets the sentence that says so and the offer.
    await page.goto("/mpre/practice/misses");
    await expect(page).toHaveURL(/\/mpre\/practice\/misses$/, NAV);
    await expect(page.getByRole("heading", { name: "Misses" })).toBeVisible();
    await expect(
      page.getByText(
        "A miss is a question you answered wrong the last time you tried it.",
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Create a free account to keep your progress." }),
    ).toHaveAttribute("href", "/sign-up?next=%2Fmpre%2Fpractice%2Fmisses");
  });
});
