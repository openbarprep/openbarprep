import { test, expect } from "@playwright/test";

/**
 * Practice with no account. A visitor can answer the questions at the end of a
 * section, see the whole four-way explanation, and move on; the server keeps
 * nothing, and the one line under the card offers the account that would.
 * What their own browser keeps brings them back to their place in a round.
 *
 * Section 7.1 carries two questions; their answers (C, then D) are the course
 * files', so a wrong key here is a key that is not those.
 */
test.describe("inline questions, signed out", () => {
  test("answer one wrong, one right, with the keyboard", async ({ page }) => {
    await page.goto("/mpre/chapters/7/7.1");

    const card = page.locator(".qp");
    await expect(card.locator(".qp-lab")).toHaveText(/Question 1 of 2.*Rule 1\.6\(a\)/);
    // Nothing is given away before the reader answers.
    await expect(page.getByText("is right")).toHaveCount(0);
    await expect(page.getByText("Create a free account")).toHaveCount(0);

    // The questions sit at the end of the reading, and the card's own keys
    // only work while the card is on screen — a page can carry more than one,
    // and one scrolled past must not eat the reader's number keys. So scroll
    // to them the way a reader who has finished reading does.
    await card.scrollIntoViewIfNeeded();

    // 1 picks A, which is not the answer; Enter checks it.
    await page.keyboard.press("1");
    await expect(card.locator(".qp-row-picked")).toHaveCount(1);
    await page.keyboard.press("Enter");

    await expect(card.getByText("Why C is right")).toBeVisible();
    await expect(card.getByText("Why A is wrong")).toBeVisible();
    await expect(card.locator(".qp-row-chosen-wrong")).toHaveCount(1);
    await expect(card.locator(".qp-row-correct")).toHaveCount(1);
    // The reader's own letter is explained before the two they did not pick.
    const heads = await card.locator(".qp-eh").allTextContents();
    expect(heads).toEqual([
      "Why C is right",
      "Why A is wrong",
      "Why B is wrong",
      "Why D is wrong",
    ]);
    await expect(
      page.getByRole("link", { name: "Create a free account to keep your progress." }),
    ).toHaveAttribute("href", "/sign-up?next=%2Fmpre%2Fchapters%2F7%2F7.1");

    // N moves on, and the second question arrives unanswered.
    await expect(page.getByRole("button", { name: "Next question" })).toBeVisible();
    await page.keyboard.press("n");
    await expect(card.locator(".qp-lab")).toHaveText(/Question 2 of 2/);
    await expect(card.getByText("is right")).toHaveCount(0);

    // 4 picks D, which is the answer here.
    await page.keyboard.press("4");
    await page.keyboard.press("Enter");
    await expect(card.getByText("Why D is right")).toBeVisible();
    await expect(card.locator(".qp-row-chosen-wrong")).toHaveCount(0);
    await expect(card.locator(".qp-row-correct .qp-mk")).toHaveText(/Your answer/);
    await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Next question" })).toHaveCount(0);

    // F3-08: both answers are kept in this browser, the first letter given
    // for each, so an account made later can take them over.
    const kept = await page.evaluate(() =>
      JSON.parse(window.localStorage.getItem("obr.visitorAnswers.v1") ?? "[]"),
    );
    expect(kept).toEqual([
      expect.objectContaining({ course: "mpre", chosen: "A", mode: "inline" }),
      expect.objectContaining({ course: "mpre", chosen: "D", mode: "inline" }),
    ]);
    // Signed out, nothing offers to add them yet.
    await expect(page.getByText(/you gave before signing up/)).toHaveCount(0);
  });

  test("the card's keys belong to the card the reader is looking at", async ({
    page,
  }) => {
    await page.goto("/mpre/chapters/7/7.1");
    const card = page.locator(".qp");
    await expect(card.locator(".qp-lab")).toBeVisible();

    // At the top of the reading the questions are far below the fold, and a
    // number key there is not an answer to something the reader cannot see.
    await page.keyboard.press("1");
    await expect(card.locator(".qp-row-picked")).toHaveCount(0);

    // Scrolled to, the same key picks.
    await card.scrollIntoViewIfNeeded();
    await page.keyboard.press("1");
    await expect(card.locator(".qp-row-picked")).toHaveCount(1);
    await expect(card.locator('[aria-checked="true"] .qp-ltr')).toHaveText("A");

    // The arrows are the page's own scroll keys until the reader puts the
    // focus in the choices: a question card overlaps the window for most of a
    // long section, and taking ArrowUp/ArrowDown there would hijack the
    // reader's scrolling.
    await page.keyboard.press("ArrowDown");
    await expect(card.locator('[aria-checked="true"] .qp-ltr')).toHaveText("A");

    // Focused, they walk the choices the way they do in any radio group, and
    // wrap at the ends.
    await card.locator(".qp-row").first().focus();
    await page.keyboard.press("ArrowDown");
    await expect(card.locator('[aria-checked="true"] .qp-ltr')).toHaveText("B");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(card.locator('[aria-checked="true"] .qp-ltr')).toHaveText("D");
  });

  test("the mouse path works too, and a section with no questions shows no question block at all", async ({
    page,
  }) => {
    await page.goto("/mpre/chapters/7/7.1");
    const check = page.getByRole("button", { name: "Check" });
    await expect(check).toBeDisabled();
    await page.getByRole("radio").nth(2).click();
    await expect(check).toBeEnabled();
    await check.click();
    await expect(page.getByText("Why C is right")).toBeVisible();

    // 8.3 is a screen the chapter-end set never points at (a reference
    // table and a diagram, not a rule the chapter tests directly). B3 in
    // the pre-beta audit: the block used to print "Questions 0, No
    // questions are attached to this section" on a screen like this one,
    // which read as a broken page rather than as a section with none of
    // its own. It is now hidden entirely rather than shown empty.
    //
    // Not 1.1.1, which this test used before B3's retag (part 2, the
    // content half's own work) gave it a question of its own.
    await page.goto("/mpre/chapters/8/8.3");
    await expect(
      page.getByText("No questions are attached to this section."),
    ).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Questions" })).toHaveCount(0);
  });
});

/**
 * W8 in the December audit: a round used to start at question 1 after a
 * reload, though the answers were kept in the browser all along.
 */
test("a visitor who answers two questions and reloads lands on the third", async ({ page }) => {
  const complaints: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") complaints.push(m.text());
  });
  page.on("pageerror", (e) => complaints.push(e.message));

  await page.goto("/mpre/practice/rounds/1");
  const at = page.locator(".run-pos");
  for (const n of [1, 2]) {
    await expect(at).toHaveText(new RegExp(`^${n} of 61`));
    await page.getByRole("radio").first().click();
    await page.getByRole("button", { name: "Check" }).click();
    await expect(page.locator(".qp-row-correct")).toHaveCount(1);
    if (n === 1) await page.getByRole("button", { name: "Next question" }).click();
  }
  const score = /\d+ correct$/.exec(await at.innerText())![0];
  const stored = () => page.evaluate(() => window.localStorage.getItem("obr.visitorAnswers.v1"));
  const kept = await stored();

  await page.reload();
  await expect(at).toHaveText(`3 of 61 · ${score}`);
  await expect(page.locator(".qp-row-correct")).toHaveCount(0);
  await expect(
    page.getByText("You have answered 2 of these questions before, so this starts at question 3."),
  ).toBeVisible();

  // The Practice list counts them, on this round's row and no other.
  await page.goto("/mpre/practice");
  const rows = page.locator("section[aria-labelledby='prac-rounds'] .prac-row");
  await expect(rows.first()).toContainText(`2 of 61 · ${score}`);
  await expect(page.locator(".prac-prog")).toHaveCount(1);
  await rows.first().click();
  await expect(at).toHaveText(`3 of 61 · ${score}`);

  // Start again is question 1 with nothing marked, and what was kept stays.
  await page.getByRole("button", { name: "Start again" }).click();
  await expect(at).toHaveText("1 of 61");
  await page.getByRole("radio").nth(1).click();
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.locator(".qp-row-correct")).toHaveCount(1);
  expect(await stored()).toBe(kept);
  expect(complaints).toEqual([]);
});
