import { test, expect, type Dialog, type Page } from "@playwright/test";
import { pressUntil } from "./helpers";

/**
 * What a visitor's leave sentence says: the answers are kept in this browser
 * (F3-08), and the round is picked up from them (W8). A round begun again is
 * not kept, because only the first answer to a question is.
 */
const VISITOR_LEAVE =
  "Your answers are kept in this browser; you can pick this round up later.";
const VISITOR_LEAVE_AGAIN =
  "Leave? This browser keeps your first answer to each question, not this new try.";

/** The twelve subject rows of the hub. */
const mixedRow = (page: Page) =>
  page.locator("section[aria-labelledby='prac-mixed'] .prac-row");

/**
 * The practice hub and the two runs a visitor can start from it.
 *
 * Signed out throughout: a round and a mixed set both run with no account.
 * Coming back to one is in `practice-visitor.spec.ts`. The numbers here are the
 * course files' own — ten rounds of 602 questions, 342 cards, round 1
 * holding 61, a mixed set drawing 20 — so a change to the bank changes this
 * spec.
 */
test.describe("practice, signed out", () => {
  test("the hub lists the ten rounds and the twelve subjects", async ({ page }) => {
    await page.goto("/mpre/practice");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Practice");
    // What is on the page, not what is in its first block: the rounds and the
    // mixed sets are two cuts of one bank, so the bank is counted once and the
    // deck is the other thing here. It read "8 rounds · 400 questions" until
    // the mixed sets and the deck arrived beside them, at which point counting
    // the rounds twice on one line and the cards not at all was the wrong
    // summary of the screen. The ten rounds are still counted, one assertion
    // below, where they are the rows rather than a headline.
    await expect(page.locator(".mstat")).toHaveText("602 questions · 342 cards");

    const rounds = page.locator("section[aria-labelledby='prac-rounds'] .prac-row");
    await expect(rounds).toHaveCount(10);
    // Rounds are R1…R10 and sets are S1…S12, so no two rows on this screen
    // both call themselves 01.
    await expect(rounds.first().locator(".prac-no")).toHaveText("R1");
    await expect(mixedRow(page).first().locator(".prac-no")).toHaveText("S1");
    await expect(rounds.first()).toContainText("Confidentiality and privilege");
    await expect(rounds.first()).toContainText("61 questions");
    await expect(rounds.first()).toContainText("try it after chapter 7");
    // A visitor has no plan (W11, December audit).
    await expect(page.locator("main")).not.toContainText("in your plan");
    // The deck is one press from the top, not under twenty-two rows (W13).
    await expect(page.getByRole("link", { name: "Go to the flashcards" })).toHaveAttribute(
      "href",
      "/mpre/practice/cards",
    );
    // Nothing is on file for a visitor, so no row claims any progress.
    await expect(rounds.first()).not.toContainText("answered");

    const mixed = mixedRow(page);
    await expect(mixed).toHaveCount(12);
    await expect(mixed.nth(3)).toContainText("Conflicts of interest");
    await expect(mixed.nth(3)).toContainText("20 questions");

    // The misses queue is the one block an account is needed for.
    await expect(
      page.getByRole("link", { name: "Create a free account to keep your progress." }),
    ).toHaveAttribute("href", "/sign-up?next=%2Fmpre%2Fpractice");

    await expect(
      page.locator("section[aria-labelledby='prac-cards'] .prac-row"),
    ).toHaveAttribute("href", "/mpre/practice/cards");
  });

  test("a round runs from the hub, one question to the next", async ({ page }) => {
    await page.goto("/mpre/practice");
    await page
      .locator("section[aria-labelledby='prac-rounds'] .prac-row")
      .first()
      .click();
    await expect(page).toHaveURL(/\/mpre\/practice\/rounds\/1$/);

    const card = page.locator(".qp");
    // The run's own furniture: the rail names it, the head says where the
    // reader is, and the bar says how far that is through sixty-one.
    await expect(page.locator(".run-rail-kick")).toHaveText("Round 1");
    await expect(page.locator(".run-rail-name")).toHaveText(
      "Confidentiality and privilege",
    );
    await expect(page.locator(".run-rail-note")).toHaveText(
      "try it after chapter 7",
    );
    await expect(page.locator(".run-pos")).toHaveText("1 of 61");
    await expect(page.locator(".run-prog")).toHaveAttribute(
      "aria-valuemax",
      "61",
    );

    // Answer it, whatever the key is, and move on.
    await page.getByRole("radio").first().click();
    await page.getByRole("button", { name: "Check" }).click();
    await expect(card.locator(".qp-row-correct")).toHaveCount(1);
    await page.getByRole("button", { name: "Next question" }).click();

    await expect(page.locator(".run-pos")).toHaveText(/^2 of 61/);
    await expect(page.locator(".run-pos")).toContainText("1 correct");

    // Nothing is saved, and the line under the card is what says so.
    await expect(
      page.getByRole("link", { name: "Create a free account to keep your progress." }),
    ).toHaveCount(0);
    await page.getByRole("radio").first().click();
    await page.getByRole("button", { name: "Check" }).click();
    await expect(
      page.getByRole("link", { name: "Create a free account to keep your progress." }),
    ).toBeVisible();

    // The run says how to leave it, rather than leaving the reader to notice
    // that a word at the top of the screen is a link. Two answers are on
    // file this sitting by now, so leaving asks first (B4 in the pre-beta
    // audit) — it is a button, not a link, until the reader confirms.
    await page.getByRole("button", { name: "Leave the round" }).click();
    await expect(
      page.getByText(VISITOR_LEAVE),
    ).toBeVisible();
    await page.getByRole("link", { name: "Leave" }).click();
    await expect(page).toHaveURL(/\/mpre\/practice$/);
  });

  /**
   * B4: leaving with something answered this sitting asks first, and "Stay"
   * cancels back into the run with nothing lost — the regression the audit
   * found was five answers in, "Leave the round", no dialog, re-entry back
   * at question one.
   */
  test("leaving asks first once something is answered, and Stay cancels it", async ({
    page,
  }) => {
    await page.goto("/mpre/practice/rounds/1");

    // Nothing answered yet: leaving costs nothing, so it is still a plain
    // link and leaves at once.
    await expect(page.getByRole("link", { name: "Leave the round" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Leave the round" })).toHaveCount(0);

    await page.getByRole("radio").first().click();
    await page.getByRole("button", { name: "Check" }).click();
    await expect(page.locator(".qp-row-correct")).toHaveCount(1);

    // One answer on file now: the same words, but a button that asks first.
    await expect(page.getByRole("link", { name: "Leave the round" })).toHaveCount(0);
    await page.getByRole("button", { name: "Leave the round" }).click();
    await expect(
      page.getByText(VISITOR_LEAVE),
    ).toBeVisible();

    // Stay: back to the run, nothing lost, no navigation happened.
    await page.getByRole("button", { name: "Stay" }).click();
    await expect(
      page.getByText(VISITOR_LEAVE),
    ).toHaveCount(0);
    await expect(page).toHaveURL(/\/mpre\/practice\/rounds\/1$/);
    await expect(page.locator(".qp-row-correct")).toHaveCount(1);

    // Asked again, Leave this time goes.
    await page.getByRole("button", { name: "Leave the round" }).click();
    await page.getByRole("link", { name: "Leave" }).click();
    await expect(page).toHaveURL(/\/mpre\/practice$/);
  });

  test("a mixed set draws twenty questions from its subject", async ({ page }) => {
    await page.goto("/mpre/practice/mixed/3");
    await expect(page.locator(".run-rail-kick")).toHaveText("Mixed set");
    await expect(page.locator(".run-rail-name")).toHaveText(
      "Conflicts of interest",
    );
    await expect(page.locator(".run-pos")).toHaveText("1 of 20");
    // A set is left, not a round.
    await expect(
      page.getByRole("link", { name: "Leave the set" }),
    ).toBeVisible();
  });

  /**
   * The end of a run, and the one thing there is to do with it. Round 8 is the
   * short one — 26 questions — so this walks it rather than mocking a score.
   */
  test("a finished round scores itself and drills what was missed", async ({
    page,
  }) => {
    test.slow();
    await page.goto("/mpre/practice/rounds/8");
    await page.locator(".qp-stem").first().waitFor();
    // The question is drawn before the page's script listens to the keys. A
    // pick that shows on the row is the sign that it does.
    await pressUntil(page, ["1"], () =>
      expect(page.locator(".qp-row-picked")).toHaveCount(1, { timeout: 500 }),
    );

    for (let i = 0; i < 40; i++) {
      if (await page.locator(".run-end").count()) break;
      await page.keyboard.press("1");
      await page.keyboard.press("Enter");
      await expect(page.locator(".qp-row-correct")).toHaveCount(1);
      await page.keyboard.press("n");
    }

    const end = page.locator(".run-end");
    await expect(end).toBeVisible();
    await expect(end.locator(".run-end-lab")).toHaveText("Round 8 complete");
    // The score is the one big number, and its numerals are the amber.
    await expect(end.locator(".run-score")).toHaveText(/^\d+ of 26 correct$/);
    await expect(end.locator(".run-score-n")).toHaveCount(2);
    // Nothing was left, so nothing is said about what was not answered.
    await expect(end).not.toContainText("not answered");

    // A visitor has no misses queue to be sent to, so the same control runs
    // this run's own misses again, here, and goes on offering the account.
    const drill = page.getByRole("button", { name: /^Drill the \d+ you missed here$/ });
    const wanted = Number(/\d+/.exec(await drill.innerText())![0]);
    await drill.click();

    await expect(page.locator(".run-pos")).toHaveText(`1 of ${wanted}`);
    await expect(page.locator(".run-prog")).toHaveAttribute(
      "aria-valuemax",
      String(wanted),
    );
    // And the rail stops claiming to be the whole round.
    await expect(page.locator(".run-rail-kick")).toHaveText(
      "Round 8 · second pass",
    );
    await expect(page.locator(".run-rail-note")).toHaveText(
      `the ${wanted} you missed`,
    );

    await page.keyboard.press("1");
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("link", { name: "Create a free account to keep your progress." }),
    ).toBeVisible();
  });

  /**
   * "Start again" from the end of a run. Signed out there is no run on file
   * to open a second one of, so it is the same twenty-six questions again
   * with the score cleared — which is the whole of what it can mean here.
   */
  test("a finished round can be run again from the top", async ({ page }) => {
    test.slow();
    await page.goto("/mpre/practice/rounds/8");
    await page.locator(".qp-stem").first().waitFor();
    // The question is drawn before the page's script listens to the keys. A
    // pick that shows on the row is the sign that it does.
    await pressUntil(page, ["1"], () =>
      expect(page.locator(".qp-row-picked")).toHaveCount(1, { timeout: 500 }),
    );

    for (let i = 0; i < 40; i++) {
      if (await page.locator(".run-end").count()) break;
      await page.keyboard.press("1");
      await page.keyboard.press("Enter");
      await expect(page.locator(".qp-row-correct")).toHaveCount(1);
      await page.keyboard.press("n");
    }
    await expect(page.locator(".run-end")).toBeVisible();

    await page.getByRole("button", { name: "Start again" }).click();
    // Back at the first question, with nothing marked and no score beside
    // the position.
    await expect(page.locator(".run-pos")).toHaveText("1 of 26");
    await expect(page.locator(".qp-row-correct")).toHaveCount(0);
    await expect(page.locator(".run-prog")).toHaveAttribute("aria-valuenow", "0");
    // And it is the round again, not the drill.
    await expect(page.locator(".run-rail-note")).toHaveText(
      "try it after chapter 24",
    );
  });

  /**
   * F3-09: while leaving would lose a visitor something, reloading or closing
   * the tab asks the browser's own "Leave site?" question, and a link
   * elsewhere on the page (the tab bar, the sidebar) asks the round's leave
   * sentence. The round's own Leave still asks once, in the page, and nothing
   * else. The first time through is kept in the browser, so a reload asks
   * nothing (W8); the round begun again is what would be lost.
   */
  test("a visitor is asked before a round begun again is lost", async ({ page }) => {
    await page.goto("/mpre/practice/rounds/1");
    const card = page.locator(".qp");
    await expect(card).toBeVisible();
    await page.getByRole("radio").first().click();
    await page.getByRole("button", { name: "Check" }).click();
    await expect(page.locator(".run-pos")).toContainText("correct");

    let asks = 0;
    const count = async (d: Dialog) => {
      asks++;
      await d.accept();
    };
    page.on("dialog", count);
    await page.reload();
    await expect(page.locator(".run-pos")).toHaveText(/^2 of 61/);
    expect(asks).toBe(0);
    page.off("dialog", count);

    await page.getByRole("button", { name: "Start again" }).click();
    await expect(page.locator(".run-pos")).toHaveText("1 of 61");
    await page.getByRole("radio").first().click();
    await page.getByRole("button", { name: "Check" }).click();
    await expect(page.locator(".run-pos")).toContainText("correct");

    // Reload: the browser's own question. Saying stay keeps the round.
    const unload = page.waitForEvent("dialog");
    void page.reload().catch(() => {});
    const asked = await unload;
    expect(asked.type()).toBe("beforeunload");
    await asked.dismiss();
    await expect(page.locator(".run-pos")).toContainText("correct");

    // A link elsewhere on the page: the round's own sentence. Saying stay
    // keeps the reader on the round.
    page.once("dialog", async (d) => {
      expect(d.type()).toBe("confirm");
      expect(d.message()).toBe(VISITOR_LEAVE_AGAIN);
      await d.dismiss();
    });
    await page.locator('a[href="/mpre/chapters"]:visible').first().click();
    await expect(page).toHaveURL(/\/mpre\/practice\/rounds\/1$/);
    await expect(page.locator(".run-pos")).toContainText("correct");

    // The round's own Leave asks in the page and nowhere else.
    let dialogs = 0;
    page.on("dialog", async (d) => {
      dialogs++;
      await d.accept();
    });
    await page.getByRole("button", { name: "Leave the round" }).click();
    await page.getByRole("link", { name: "Leave", exact: true }).click();
    await expect(page).toHaveURL(/\/mpre\/practice$/);
    expect(dialogs).toBe(0);
  });

  test("there is no eleventh round, and no thirteenth subject", async ({ page }) => {
    expect((await page.goto("/mpre/practice/rounds/11"))?.status()).toBe(404);
    expect((await page.goto("/mpre/practice/rounds/01"))?.status()).toBe(404);
    expect((await page.goto("/mpre/practice/mixed/12"))?.status()).toBe(404);
  });
});
