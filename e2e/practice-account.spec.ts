import { test, expect, type Page } from "@playwright/test";
import { pressUntil, roundWithRoom, signIn } from "./helpers";

/**
 * The same practice journey with an account behind it: what a visitor sees on
 * screen and loses on reload, a signed-in reader keeps.
 *
 * Runs only when E2E_EMAIL and E2E_PASSWORD are set, the way `auth.spec.ts`
 * does — the owner creates one test user by signing up once. Until then every
 * test in this file skips, and nothing here needs a fixture beyond that user.
 *
 * Written to be run more than once against the same account: attempts are
 * append-only and a round remembers where it stopped, so nothing below
 * assumes a position of 1 or an empty misses queue. Each step is its own
 * test, so a failure in the first does not hide the four behind it.
 *
 * That append-only-ness is also why no test here names a round. Answering is
 * one-way — there is no un-answer — so a round the suite has been through
 * enough times is finished for good, and a test pinned to round 1 starts
 * failing on every machine at once the day round 1 fills up. `roundWithRoom`
 * reads the hub and picks a round that still has questions left, and says so
 * loudly when none does. It, `signIn` and `pressUntil` are in `./helpers`,
 * shared with `journey.spec.ts`, which walks the same account.
 */
test.skip(
  !process.env.E2E_EMAIL || !process.env.E2E_PASSWORD,
  "no test account configured",
);

/** Where a run currently stands: the `N` of the head's `N of <total>`. */
async function positionOf(page: Page, total: number): Promise<number> {
  const head = await page.locator(".run-pos").first().innerText();
  const m = new RegExp(`(\\d+) of ${total}`).exec(head);
  if (!m) throw new Error(`no position in the run head: ${head}`);
  return Number(m[1]);
}

/**
 * Answer the question on screen wrong, walking forward until one is.
 *
 * The key travels with the question but is not in the page before the reader
 * commits, so the only way to answer wrong on purpose is to pick A and read
 * the marking back. Returns the stem of the question that was missed.
 */
async function answerOneWrong(page: Page): Promise<string> {
  const card = page.locator(".qp");
  for (let i = 0; i < 6; i++) {
    const stem = (await card.locator(".qp-stem").innerText()).trim();
    // A press only reaches the card the reader is looking at, so scroll to it
    // first, the way `practice-visitor.spec.ts` does.
    await card.scrollIntoViewIfNeeded();
    await pressUntil(page, ["1", "Enter"], () =>
      expect(card.locator(".qp-row-correct")).toHaveCount(1, { timeout: 1000 }),
    );
    // The marking is client side; "Recorded" is the server saying it has the
    // attempt. Leaving the page before that aborts the write in flight, and
    // the queue this feeds is built from what was written.
    await expect(card.getByText("Recorded", { exact: true })).toBeVisible();
    if ((await card.locator(".qp-row-chosen-wrong").count()) > 0) return stem;
    const stemNow = stem;
    await pressUntil(page, ["n"], async () => {
      const shown = (await card.locator(".qp-stem").innerText()).trim();
      if (shown === stemNow) throw new Error("still on the same question");
    });
  }
  throw new Error("six questions running answered right by picking A");
}

/**
 * The inline wiring: the section screen hands the player `initialAnswers` from
 * `latestAttempts` and `recordAttemptAction` as `onAnswer`, in `inline` mode
 * and with no session id.
 */
test("an inline answer at the end of 7.1 is recorded and survives a reload", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/mpre/chapters/7/7.1");

  const card = page.locator(".qp");
  await expect(card.locator(".qp-lab")).toHaveText(/Question 1 of 2/);
  // The questions sit at the foot of the section, and a keypress only reaches
  // the card that is on screen, so scroll to it before pressing anything.
  await card.scrollIntoViewIfNeeded();
  // Answer it only if this account has not already; an attempt on file comes
  // back marked, which is the same end state.
  await pressUntil(page, ["1", "Enter"], () =>
    expect(card.locator(".qp-row-correct")).toHaveCount(1, { timeout: 1000 }),
  );
  await expect(card.getByText("Why C is right")).toBeVisible();
  await expect(card.getByText("Recorded", { exact: true })).toBeVisible();
  // With an account, the page never asks for one.
  await expect(page.getByText("Create a free account")).toHaveCount(0);

  await page.getByRole("button", { name: "Next question" }).click();
  await expect(card.locator(".qp-lab")).toHaveText(/Question 2 of 2/);
  await card.scrollIntoViewIfNeeded();
  await pressUntil(page, ["4", "Enter"], () =>
    expect(card.locator(".qp-row-correct")).toHaveCount(1, { timeout: 1000 }),
  );
  await expect(card.getByText("Recorded", { exact: true })).toBeVisible();

  // The whole point of an account: the marking is still there on a reload.
  await page.reload();
  await expect(card.locator(".qp-row-correct")).toHaveCount(1);
  await expect(card.locator(".qp-row-chosen-wrong")).toHaveCount(1);
  await expect(card.getByText("Why C is right")).toBeVisible();
});

test("a round remembers where it stopped", async ({ page }) => {
  // Over 30 s on a busy 2-core server and on the live site (main); passes with more time.
  test.slow();
  await signIn(page);
  // Three answers and the question they leave the run on: four.
  const { n, total } = await roundWithRoom(page, 4);
  await page.goto(`/mpre/practice/rounds/${n}`);

  const card = page.locator(".qp");
  const from = await positionOf(page, total);
  for (let i = 0; i < 3; i++) {
    await expect(page.locator(".run-pos")).toContainText(`${from + i} of ${total}`);
    await pressUntil(page, ["1", "Enter"], () =>
      expect(card.getByText("Recorded", { exact: true })).toBeVisible({ timeout: 3000 }),
    );
    await pressUntil(page, ["n"], () =>
      expect(page.locator(".run-pos")).toContainText(
        `${from + i + 1} of ${total}`,
        { timeout: 1000 },
      ),
    );
  }
  await expect(page.locator(".run-pos")).toContainText(`${from + 3} of ${total}`);

  // A reload picks the run up at the same question, not back at the top.
  await page.reload();
  await expect(page.locator(".run-pos")).toContainText(`${from + 3} of ${total}`);
  await expect(page.locator(".run-pos")).toContainText(/correct$/);
  // Signed in, the rail counts the misses of the run so far.
  await expect(page.locator(".run-rail-miss")).toContainText("Misses so far:");
});

test("the hub prints the round's progress once there are answers", async ({
  page,
}) => {
  // Over 30 s at times on a busy 2-core server and on the live site (main); passes with more time.
  test.slow();
  await signIn(page);
  // A row carries numbers only once the round has an answer — a signed-in
  // reader who has not started one is told what a visitor is told — so this
  // answers a question rather than leaning on where the account happens to
  // stand, and then reads back the row it answered in. The rows are in round
  // order, so round `n` is the nth of them.
  const { n, total } = await roundWithRoom(page, 2);
  await page.goto(`/mpre/practice/rounds/${n}`);
  const card = page.locator(".qp");
  await card.scrollIntoViewIfNeeded();
  await pressUntil(page, ["1", "Enter"], () =>
    expect(card.getByText("Recorded", { exact: true })).toBeVisible({ timeout: 3000 }),
  );

  await page.goto("/mpre/practice");
  const row = page
    .locator("section[aria-labelledby='prac-rounds'] a.prac-row")
    .nth(n - 1);
  // Part way through, the row counts what has been answered; run to the end
  // and closed, it says so and scores itself against the whole round.
  await expect(row).toContainText(
    new RegExp(
      `(\\d+ of ${total} · \\d+ correct|done · \\d+ of ${total} correct)`,
      "i",
    ),
  );
  // And draws it, which is what makes ten rounds comparable at a glance.
  await expect(row.locator(".prac-prog")).toBeVisible();
});

/**
 * F3-14: a section counts as read when the reader reaches the end of its
 * reading, not on open. The beacon is a server action, so its post is a POST
 * carrying the `next-action` header; none goes out while the end is below
 * the fold, and one goes out once it is scrolled into view. Marking a
 * section read twice is one row, so this leaves the account as it found it
 * (or with 7.1 read, which the tests above already open).
 */
test("a section is marked read at its end, not on open", async ({ page }) => {
  await signIn(page);
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.headers()["next-action"]) posts.push(r.url());
  });
  await page.goto("/mpre/chapters/7/7.1");
  const mark = page.locator("[data-read-end]");
  await expect(mark).toHaveCount(1);
  // Give the page its JavaScript and a moment: nothing may post yet.
  await page.waitForLoadState("networkidle");
  const below = await mark.evaluate((el) => el.getBoundingClientRect().top > window.innerHeight);
  test.skip(!below, "the end of 7.1 is already on screen at this window size");
  expect(posts).toHaveLength(0);

  await mark.scrollIntoViewIfNeeded();
  await expect.poll(() => posts.length, { timeout: 15_000 }).toBeGreaterThan(0);
});

/**
 * The same, for a reader who jumps straight past the end: End takes the mark
 * from below the screen to above it in one step, so it is never on screen.
 * That reader has still reached the end, and the section is marked read.
 * Same section, same one row, so nothing new is left on the account.
 */
test("a section is marked read when the reader presses End past its end", async ({ page }) => {
  await signIn(page);
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.headers()["next-action"]) posts.push(r.url());
  });
  await page.goto("/mpre/chapters/7/7.1");
  const mark = page.locator("[data-read-end]");
  await expect(mark).toHaveCount(1);
  await page.waitForLoadState("networkidle");
  const below = await mark.evaluate((el) => el.getBoundingClientRect().top > window.innerHeight);
  test.skip(!below, "the end of 7.1 is already on screen at this window size");
  expect(posts).toHaveLength(0);

  // Off any field, so End scrolls the page.
  await page.locator("h1").click();
  await page.keyboard.press("End");
  await expect
    .poll(() => mark.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThan(0);
  await expect.poll(() => posts.length, { timeout: 15_000 }).toBeGreaterThan(0);
});

/**
 * The hub's chapter rows count the cards this account has rated. The test
 * rates a chapter-1 card itself first, so it does not lean on what earlier
 * runs left behind (it failed once on the live site, 7 Oct, when it did).
 * Rating a card again only moves that card's next review.
 */
test("the flashcard hub counts what has been reviewed", async ({ page }) => {
  test.slow();
  await signIn(page);
  await page.goto("/mpre/practice/cards/ch-1");
  const player = page.locator(".cp");
  await expect(player.locator(".cp-lab")).toHaveText(/Card 1 of \d+/);
  await pressUntil(page, ["Space"], () =>
    expect(player.locator(".cp-rate")).toHaveCount(4, { timeout: 1000 }),
  );
  await page.keyboard.press("3");
  // The server's answer is what proves the rating was written down.
  await expect(page.getByText(/Next review: \d{4}-\d{2}-\d{2}/)).toBeVisible({
    timeout: 20_000,
  });

  // At least one reviewed in chapter 1 now. Read again until the hub says so,
  // so one slow read is not a failure.
  await expect(async () => {
    await page.goto("/mpre/practice/cards");
    await expect(page.locator(".cardslist-ch .crow").first()).toContainText(
      /[1-9]\d* reviewed/,
      { timeout: 5_000 },
    );
  }).toPass({ timeout: 45_000 });
});

/**
 * The chapter map's own numbers. Chapter 7 carries ten chapter-end questions,
 * two of which sit under 7.1 — the two the first test in this file answers —
 * so an account that has been through that section reads `2 of 10 answered`.
 * The test answers them itself rather than leaning on the order tests run in.
 */
test("the chapter map counts the chapter's answered questions", async ({ page }) => {
  await signIn(page);

  // Answer both of 7.1's questions, unless this account already has.
  await page.goto("/mpre/chapters/7/7.1");
  const card = page.locator(".qp");
  for (const key of ["1", "4"]) {
    await card.scrollIntoViewIfNeeded();
    await pressUntil(page, [key, "Enter"], () =>
      expect(card.locator(".qp-row-correct")).toHaveCount(1, { timeout: 1000 }),
    );
    await expect(card.getByText("Recorded", { exact: true })).toBeVisible();
    if (await page.getByRole("button", { name: "Next question" }).isVisible())
      await page.getByRole("button", { name: "Next question" }).click();
  }

  await page.goto("/mpre/chapters");
  // Only the two under 7.1 are answered here, and the bank questions a round
  // uses are a different tier, so this stays 2 however often the suite runs.
  await expect(page.getByRole("link", { name: /^07 / })).toContainText(
    "2 of 10 answered",
  );

  // The chapter's own landing says the same thing under its title.
  await page.goto("/mpre/chapters/7");
  await expect(page.locator(".chprog")).toHaveText("2 of 10 answered");
});

/**
 * F3-08: answers a visitor gave before signing up are offered to the account
 * on the first signed-in visit. The answer is planted the way the site keeps
 * it (in this browser's storage) for a question this account has already
 * answered (7.1's first, which the test above answers), so "Add" files
 * nothing new: the account keeps its own answer, and the line says so.
 * "No thanks" clears without sending. Nothing about the account changes.
 */
test("answers from before sign-up are offered, and Add or No thanks clears them", async ({
  page,
}) => {
  test.slow();
  await signIn(page);
  // The id of 7.1's first question, from its card, and the account's answer
  // to it on file (the card shows Recorded or the marking on a reload).
  await page.goto("/mpre/chapters/7/7.1");
  const id = await page
    .locator(".qp-gut")
    .first()
    .evaluate((el) => el.lastChild?.textContent ?? "");
  expect(id).not.toBe("");

  const plant = () =>
    page.evaluate((questionId) => {
      window.localStorage.setItem(
        "obr.visitorAnswers.v1",
        JSON.stringify([
          { course: "mpre", questionId, chosen: "A", mode: "inline", at: Date.now() },
        ]),
      );
    }, id);
  const kept = () =>
    page.evaluate(() => window.localStorage.getItem("obr.visitorAnswers.v1"));

  // Add: the question is already on the account, so it is left out.
  await plant();
  await page.goto("/mpre/today");
  await expect(page.getByText("Add the 1 answer you gave before signing up?")).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("1 was already on your account.")).toBeVisible({
    timeout: 20_000,
  });
  expect(await kept()).toBeNull();
  await page.reload();
  await expect(page.getByText(/you gave before signing up/)).toHaveCount(0);

  // No thanks: cleared, nothing sent.
  await plant();
  await page.reload();
  await expect(page.getByText("Add the 1 answer you gave before signing up?")).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole("button", { name: "No thanks" }).click();
  await expect(page.getByText(/you gave before signing up/)).toHaveCount(0);
  expect(await kept()).toBeNull();
});

test("a wrong answer turns up in the misses queue, and leaves when it is right", async ({
  page,
}) => {
  await signIn(page);
  // `answerOneWrong` walks forward over up to six questions looking for one it
  // can get wrong, so the round needs six left in it.
  const { n } = await roundWithRoom(page, 6);
  await page.goto(`/mpre/practice/rounds/${n}`);
  const stem = await answerOneWrong(page);
  // A stem's opening words are enough to find the row, and short enough to
  // survive the 120-character cut the list makes.
  const opening = stem.replace(/\s+/g, " ").slice(0, 60);

  await page.goto("/mpre/practice/misses");
  await expect(page.getByRole("heading", { name: "Misses" })).toBeVisible();
  const rows = page.locator(".missrow");
  await expect(rows.filter({ hasText: opening })).toHaveCount(1);
  await expect(rows.first()).toContainText("answered wrong");
});

test("a card rating comes back with the day it is next owed", async ({ page }) => {
  await signIn(page);
  await page.goto("/mpre/practice/cards/due");
  // A fresh account is owed every card it has never rated; an account that
  // has been through the queue today is owed none, and a chapter deck is the
  // same card player either way.
  if ((await page.locator(".cp-none").count()) > 0) {
    await page.goto("/mpre/practice/cards/ch-7");
  }

  const player = page.locator(".cp");
  await expect(player.locator(".cp-lab")).toHaveText(/Card 1 of \d+/);
  // The label is server-rendered, so it is on screen before React has taken
  // the deck over, and a press that lands in that gap is dropped rather than
  // queued. Press until the back is up; a second Space after it is up does
  // nothing, so this asks for no less than one press would.
  await pressUntil(page, ["Space"], () =>
    expect(player.locator(".cp-rate")).toHaveCount(4, { timeout: 1000 }),
  );
  // 3 is Good; the schedule it writes is a calendar day, and the card says it.
  await page.keyboard.press("3");
  await expect(page.getByText(/Next review: \d{4}-\d{2}-\d{2}/)).toBeVisible();
  await expect(page.getByText("Create a free account")).toHaveCount(0);
});
