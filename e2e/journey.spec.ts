import { test, expect, type Page } from "@playwright/test";
import { pressUntil, roundWithRoom, signIn } from "./helpers";

/**
 * One reader, one sitting at the desk, every screen the site has a verb on.
 *
 * `practice-journey.spec.ts` is this walk signed out. This is the other half:
 * the same reader with an account behind them, so every answer, every card
 * rating and the whole exam are written down rather than lost on reload. The
 * other account specs each prove one mechanism in depth; this one proves they
 * join up — that a reader can arrive at the front door and reach Progress
 * without meeting a dead end, and that what the last screen prints is made of
 * what the earlier ones wrote.
 *
 * In the `account` project, which runs one worker, because it signs in as the
 * shared test user and writes to the same rows the other account specs read.
 *
 * ## What one run does to the account
 *
 * It answers two inline questions at the end of 7.1, three questions in a bank
 * round, rates one flashcard, and sits and hands in one practice exam with
 * three of sixty answered. All of that is additive: attempts are append-only,
 * sittings are append-only, and a card rating replaces only that card's own
 * schedule. Nothing here deletes, resets or un-answers anything, and nothing
 * here asserts that the account is empty, so the run is safe to repeat.
 *
 * The exam hand-in is the one destructive-looking step, and it is deliberate:
 * it is the only way to reach the results screen, and the paper can be sat
 * again afterwards. It is also why this file sits exactly one Submit, not two.
 *
 * ## Why so little is pinned to a number
 *
 * A round is chosen by reading the hub for one with room, the chapter Today
 * names is read off the headline rather than assumed to be 1, and the exam row
 * is matched on either wording it can carry. The account fills up as the suite
 * runs; a spec pinned to round 1 or to chapter 1 starts failing on every
 * machine at once on the day it fills. What is pinned is the shape: the
 * headline names a chapter and Start goes to that chapter, the round head
 * counts up by one per answer, the card prints a next review, the results page
 * carries sixty questions with their explanations open.
 *
 * `signIn`, `pressUntil` and `roundWithRoom` are in `./helpers`, shared with
 * `practice-account.spec.ts`: both files sign in as the same account and hunt
 * the same hub for room, and two copies of that had already drifted to two
 * sign-in waits and two error messages before this file was a day old.
 */
test.skip(
  !process.env.E2E_EMAIL || !process.env.E2E_PASSWORD,
  "no test account configured",
);

/** Serial: this is one journey told in order, and each test starts where the
 * last one left the account. */
test.describe.configure({ mode: "serial" });

/** Exam 1. `exam-account.spec.ts` deliberately sits paper 4 to stay off the
 * one the plans schedule first; this file is the journey a reader makes, and
 * the journey starts at the first paper. The two never share a sitting. */
const PAPER = 1;

/** A cold dev server compiles a route on first request, and several of these
 * are the first request that route has had. Only the navigations wait this
 * long. */
const NAV = { timeout: 30_000 };

/** Where a run stands: the `N` of the head's `N of <total>`. */
async function positionOf(page: Page, total: number): Promise<number> {
  const head = await page.locator(".run-pos").first().innerText();
  const m = new RegExp(`(\\d+) of ${total}`).exec(head);
  if (!m) throw new Error(`no position in the run head: ${head}`);
  return Number(m[1]);
}

/**
 * Mark a letter on the exam question on screen, and wait for its cell in the
 * strip to agree. Clicking until the mark holds is the same hydration wait the
 * presses make; a second click on a marked row marks the same letter.
 */
async function markExam(page: Page, letter: string, at: number) {
  const row = page
    .locator(".qp-choices button", { hasText: /\S/ })
    .nth("ABCD".indexOf(letter));
  await expect(async () => {
    await row.click();
    await expect(page.locator(".exam-cell").nth(at)).toHaveClass(
      /exam-cell-done/,
      { timeout: 1_000 },
    );
  }).toPass({ timeout: 20_000 });
}

test("the front door, chapter 7.1, and an answer that is kept", async ({
  page,
}) => {
  test.slow();
  await signIn(page);

  // --- the front door, as a reader meets it ---------------------------
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "The MPRE, Complete",
  );
  await page.getByRole("link", { name: "Start reading" }).click();
  await expect(page).toHaveURL(/\/mpre\/chapters$/, NAV);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chapters");

  // --- chapter 7, then 7.1 --------------------------------------------
  await page.getByRole("link", { name: /^07 / }).click();
  await expect(page).toHaveURL(/\/mpre\/chapters\/7$/, NAV);
  await page.getByRole("link", { name: /^Start with 7\.1/ }).click();
  await expect(page).toHaveURL(/\/mpre\/chapters\/7\/7\.1$/, NAV);

  // The rule box is the reason this section is the one the walk reads: it is
  // the shape the whole book is made of, and it prints its rule once, as its
  // own label.
  const box = page.locator("section.rule").first();
  await expect(
    box.locator(".label", {
      hasText: "Rule 1.6(a) — The duty",
    }),
  ).toBeVisible();

  // --- the two questions at the end of the reading ---------------------
  const card = page.locator(".qp");
  await expect(card.locator(".qp-lab")).toHaveText(/Question 1 of 2/);
  // A keypress only reaches the card on screen, and the questions are at the
  // foot of the reading.
  await card.scrollIntoViewIfNeeded();
  // 1 picks A and Enter commits. The answer is C, so this is wrong on
  // purpose, which is what puts a question in the misses queue. An attempt
  // already on file comes back marked, which is the same end state.
  await pressUntil(page, ["1", "Enter"], () =>
    expect(card.locator(".qp-row-correct")).toHaveCount(1, { timeout: 1_000 }),
  );
  await expect(card.getByText("Why C is right")).toBeVisible();
  // "Recorded" is the server saying it has the attempt, which is the whole
  // difference between this walk and the signed-out one.
  await expect(card.getByText("Recorded", { exact: true })).toBeVisible();
  // And with an account, nothing on the page asks for one.
  await expect(page.getByText("Create a free account")).toHaveCount(0);

  await page.getByRole("button", { name: "Next question" }).click();
  await expect(card.locator(".qp-lab")).toHaveText(/Question 2 of 2/);
  await card.scrollIntoViewIfNeeded();
  await pressUntil(page, ["4", "Enter"], () =>
    expect(card.locator(".qp-row-correct")).toHaveCount(1, { timeout: 1_000 }),
  );
  await expect(card.getByText("Recorded", { exact: true })).toBeVisible();
});

test("Today names the chapter to read, and Start opens it", async ({ page }) => {
  test.slow();
  await signIn(page);
  await page.goto("/mpre/today", NAV);
  await expect(page).toHaveURL(/\/mpre\/today$/, NAV);

  // Self-paced has no day to count down, so the heading says the thing that
  // does move: the chapter this reader is on. A dated plan (the owner's test
  // account carries one — see B11/B3's neighbouring finding in the pre-beta
  // audit) instead says which day it is, "Day N of M.", and leaves naming
  // the chapter to the first row. Either way the headline is read off the
  // screen rather than assumed to be one or the other, because which plan
  // the shared test account is on can change between runs, same as which
  // chapter it is reading.
  const greeting = await page.locator("h1.greet").innerText();
  const trimmed = greeting.trim();
  const namesChapter = /^Chapter \d+ next\.$/.test(trimmed);
  const namesDay = /^Day \d+ of \d+\.$/.test(trimmed);
  expect(
    namesChapter || namesDay,
    `Today's headline should name the chapter to read or the day of a dated plan. It said: ${greeting}`,
  ).toBe(true);

  // The first row is that reading, and its cell carries the verb. The verb is
  // `aria-hidden` and untabbable on purpose — it is a second way in for the
  // eye, not a second control for the keyboard — so it is addressed by class
  // rather than by role. Read off the row itself rather than off the
  // headline: on a dated plan the headline names the day, not the chapter,
  // and the row is where either kind of headline sends the reader.
  const first = page.locator("li.trow").first();
  const rowText = await first.innerText();
  const rowNamed = /Read Ch (\d+)/.exec(rowText);
  expect(
    rowNamed,
    `Today's first block should name a chapter to read. It said: ${rowText}`,
  ).toBeTruthy();
  const chapterNext = Number(rowNamed![1]);
  await expect(first).toContainText(`Read Ch ${chapterNext}`);
  await expect(first.locator(".tick-verb")).toHaveText("Start");

  // The row title is the control. Following it lands in the chapter the
  // headline named, at the first section of it this reader has not opened.
  await first.locator("a.tt-go").click();
  // The URL is the assertion. A heading check was here as well and was worth
  // nothing: it asked whether the `h1` contained the chapter number as a
  // string, and `1` is in "Rule 1.6", in "7.1" and in half the headings in the
  // book, so it passed on the wrong chapter as readily as the right one. The
  // URL carries the chapter as a path segment, which cannot be matched by
  // accident.
  await expect(page).toHaveURL(
    new RegExp(`/mpre/chapters/${chapterNext}(/|$)`),
    NAV,
  );
});

test("a round keeps three answers", async ({ page }) => {
  test.slow();
  await signIn(page);
  // Three answers, and the question the run is left standing on: four.
  const { n, total } = await roundWithRoom(page, 4);
  await page.goto(`/mpre/practice/rounds/${n}`, NAV);
  await expect(page.locator(".run-pos")).toContainText(`of ${total}`);

  const card = page.locator(".qp");
  const from = await positionOf(page, total);
  for (let i = 0; i < 3; i++) {
    await expect(page.locator(".run-pos")).toContainText(`${from + i} of ${total}`);
    await pressUntil(page, ["1", "Enter"], () =>
      expect(card.getByText("Recorded", { exact: true })).toBeVisible({ timeout: 3_000 }),
    );
    await pressUntil(page, ["n"], () =>
      expect(page.locator(".run-pos")).toContainText(
        `${from + i + 1} of ${total}`,
        { timeout: 2_000 },
      ),
    );
  }

  // Three more answered than the run started with, counted by the bar as well
  // as by the head. The bar counts this account's answers to the whole round,
  // not this visit's, which is why it is read as "three more" rather than as
  // a number.
  await expect(page.locator(".run-prog")).toHaveAttribute(
    "aria-valuenow",
    String(from + 2),
  );
  await expect(page.locator(".run-pos")).toContainText(/\d+ correct$/);
});

test("a card rating comes back with a next review", async ({ page }) => {
  test.slow();
  await signIn(page);
  // Chapter 7's deck rather than the due queue: a reader who is up to date
  // has nothing due, and an empty screen has no card to rate.
  await page.goto("/mpre/practice/cards/ch-7", NAV);

  const player = page.locator(".cp");
  await expect(player.locator(".cp-lab")).toHaveText(/Card 1 of 32/);
  await expect(player.locator(".cp-back")).toHaveCount(0);

  // Space turns it over; the four ratings are only on the page once it is.
  await pressUntil(page, ["Space"], () =>
    expect(player.locator(".cp-back")).toHaveCount(1, { timeout: 1_000 }),
  );
  await expect(player.locator(".cp-rate")).toHaveCount(4);

  // 3 is Good. With an account the server answers with the day the card comes
  // back, and that line is what the reader sees and the one thing here that
  // proves the rating was written down. The player's own `data-rated`
  // attribute says which of the four went in, but it is dev-only
  // instrumentation (`CardPlayer.tsx`, `ratingMarks`) and is in no deployed
  // build, so reading it would make this walk unrunnable against the live site.
  await page.keyboard.press("3");
  await expect(page.getByText(/^Next review: \d{4}-\d{2}-\d{2}$/)).toBeVisible({
    timeout: 20_000,
  });
  // The deck moves on, and nothing asks for an account.
  await expect(player.locator(".cp-lab")).toHaveText(/Card 2 of 32/);
  await expect(page.getByText("Create a free account")).toHaveCount(0);
});

test("an exam is sat, handed in, and graded", async ({ page }) => {
  // Sixty questions rendered twice over, the second time with every
  // explanation open.
  test.setTimeout(240_000);
  await signIn(page);

  await page.goto("/mpre/exams", NAV);
  await expect(page.getByRole("heading", { level: 1, name: "Exams" })).toBeVisible();
  const row = page.locator(".exam-row").nth(PAPER - 1);
  // The way into the paper is worded for where this account stands: "sit it"
  // the first time, "sit again" once it has a score, "resume" if a previous
  // run of this file died mid-paper with time left, and "hand in or discard"
  // if it died long enough ago for the clock to run out. All four open the
  // paper's own page, and which one is on screen is the account's history,
  // not the site's shape.
  const into = row.locator(".exam-link", {
    hasText: /^(sit it|sit again|resume|hand in or discard)$/,
  });
  await expect(into).toHaveCount(1);
  await into.click();
  await expect(page).toHaveURL(new RegExp(`/mpre/exams/${PAPER}$`), NAV);

  // The paper's page is one of three screens (F3-10 in the October audit):
  // the start screen, the runner (a sitting still on the clock), or the
  // screen for a sitting whose time ran out. Opening it started nothing, so
  // this walk starts the clock itself — after discarding a run-out sitting
  // left by an earlier run, which is the reader's own way past that screen.
  const start = page.getByRole("button", { name: "Start the clock" });
  const discard = page.getByRole("button", { name: "Discard this sitting" });
  const runner = page.locator(".exam-pos");
  await expect(start.or(discard).or(runner)).toBeVisible(NAV);
  if (await discard.isVisible()) {
    await discard.click();
    await expect(start).toBeVisible(NAV);
  }
  if (await start.isVisible()) {
    // Viewing it wrote nothing, so there is no clock on screen yet.
    await expect(page.locator(".exam-cell")).toHaveCount(0);
    await start.click();
  }
  await expect(runner).toBeVisible(NAV);

  await expect(page).toHaveURL(new RegExp(`/mpre/exams/${PAPER}$`), NAV);

  // The head says which paper, where the reader is, and what is left on the
  // clock; the strip is one cell per question. The paper's name is the
  // page's own h1 now (P15 in the pre-beta audit), a sibling of `.exam-pos`
  // rather than the first words in it.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    `Practice exam ${PAPER}`,
  );
  // `clock()` (see `src/components/exams/keys.ts`) drops the hour once under
  // sixty minutes remain — `3:51`, not `0:03:51` — and this is the shared
  // test account, whose open sitting of this paper can be an old one nearly
  // out of time rather than a fresh 100 minutes. Both shapes are a paper
  // still being timed, so both are accepted.
  await expect(page.locator(".exam-pos")).toContainText(
    new RegExp(`\\d+ of 60 · \\d+:\\d\\d(:\\d\\d)? left`),
  );
  await expect(page.locator(".exam-cell")).toHaveCount(60);
  // A paper being sat gives nothing away: no marking and no explanations.
  await expect(page.locator(".qp-row-correct")).toHaveCount(0);
  await expect(page.getByText("is right")).toHaveCount(0);

  // Three answered, walking forward with Next — from wherever the runner has
  // put the reader, not from cell 1. A resumed sitting opens at the question
  // it was left on, and marking "the first three cells" would then click the
  // choices of one question and watch the strip cell of another.
  const head = await page.locator(".exam-pos").innerText();
  const at = /(\d+) of 60/.exec(head);
  expect(at, `no position in the exam head: ${head}`).toBeTruthy();
  const from = Number(at![1]) - 1;
  for (const [i, letter] of ["A", "B", "C"].entries()) {
    await markExam(page, letter, from + i);
    if (i < 2) {
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(page.locator(".exam-pos")).toContainText(
        `${from + i + 2} of 60`,
      );
    }
  }
  // At least three, for the same reason the dialog's count is read rather than
  // pinned: a resumed sitting arrives carrying answers of its own, and this
  // spec has just added three to them.
  await expect
    .poll(() => page.locator(".exam-cell-done").count())
    .toBeGreaterThanOrEqual(3);

  // Hand it in. The runner asks once, and the answer is yes. This is the one
  // Submit in the file; the count in the question is read rather than pinned,
  // because a resumed sitting can arrive carrying answers of its own.
  let asked = "";
  page.once("dialog", (dialog) => {
    asked = dialog.message();
    void dialog.accept();
  });
  await page.getByRole("button", { name: "Submit" }).click();

  await expect(page).toHaveURL(
    new RegExp(`/mpre/exams/${PAPER}/results$`),
    { timeout: 120_000 },
  );
  expect(asked).toMatch(/^Submit \d+ of 60 answered\?$/);
  const answered = Number(/^Submit (\d+) of 60/.exec(asked)![1]);
  expect(answered).toBeGreaterThanOrEqual(3);

  // Grading is done on the way in: the score is on the page, and it cannot be
  // more than the number that were answered.
  await expect(
    page.getByRole("heading", { level: 1, name: /of 60/ }),
  ).toBeVisible();
  expect(Number(await page.locator(".exres-n").innerText())).toBeLessThanOrEqual(
    answered,
  );
  await expect(page.locator(".exres-time")).toContainText(
    `${60 - answered} left blank`,
  );
  // Twelve subject rows, sixty questions, and every explanation open: the
  // results screen is the reading, not a score.
  await expect(page.locator(".exres-row")).toHaveCount(12);
  await expect(page.locator(".exres-q")).toHaveCount(60);
  await expect(page.locator(".qp-eh").first()).toContainText(/is right$/);
});

test("Progress adds it up", async ({ page }) => {
  test.slow();
  await signIn(page);
  await page.goto("/mpre/progress", NAV);
  await expect(page).toHaveURL(/\/mpre\/progress$/, NAV);

  // The heading is the number. On an account with nothing on file it is words
  // instead — the curve's intercept is not a measurement of anybody — and by
  // this point in the file there is plenty on file, so what is asserted is
  // that the page printed one of the two rather than a bare 0%.
  const heading = page.locator("h1.rdy-head");
  await expect(heading).toBeVisible();
  const said = await heading.innerText();
  const measured = /\d+%|Ready\./.test(said);
  const nothingYet = said.includes("Nothing to measure yet");
  expect(
    measured || nothingYet,
    `Progress should print a readiness number or say there is nothing to ` +
      `measure. Its heading said: ${said}`,
  ).toBe(true);
  // A number and a bar arrive together, or neither does.
  await expect(page.locator(".segbar")).toHaveCount(measured ? 1 : 0);

  // The five counts, the twelve subjects and the four conditions: the
  // journey's own work, read back.
  await expect(page.locator("a.prg-row")).toHaveCount(5);
  await expect(page.locator(".prg-srow")).toHaveCount(12);
  await expect(page.locator(".prg-cond")).toHaveCount(4);
  // The exam this file sat is behind that Exams count, so it is at least one.
  const exams = page.locator("a.prg-row").nth(2);
  await expect(exams).toContainText("Exams");
  const sat = Number(/(\d+) of 4/.exec(await exams.innerText())![1]);
  expect(sat).toBeGreaterThanOrEqual(1);

  // And the sidebar knows where the reader is standing.
  await expect(
    page.locator('nav[aria-label="Study"] a[href="/mpre/progress"]'),
  ).toHaveAttribute("aria-current", "page");
});
