import { test, expect, type Page } from "@playwright/test";
import { pressUntil } from "./helpers";

/**
 * Onboarding, with an account behind it: the two questions on `/mpre/start`,
 * and the reader on Today when they are answered.
 *
 * Runs only when E2E_EMAIL and E2E_PASSWORD are set, the way `auth.spec.ts`
 * does — the owner creates one test user by signing up once.
 *
 * That user is shared with the other account specs and is run against again
 * and again, so this file puts the plan back to self-paced through the
 * Settings form before it finishes. Self-paced is the state the rest of the
 * suite expects to find: it has a plan (so Today does not bounce a sign-in to
 * Start) and it has no dated day, so nothing else in the suite is reading a
 * day counter that this file moved. Nothing here empties a table or touches
 * the database by any route but the form a reader would use.
 */
test.skip(
  !process.env.E2E_EMAIL || !process.env.E2E_PASSWORD,
  "no test account configured",
);

async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(process.env.E2E_EMAIL!);
  await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Today sends a reader with no plan to Start, so either is a signed-in
  // landing: which one depends on what this account was left in.
  //
  // The wait is long on purpose. The password is checked by Supabase's auth
  // server, which is a network round trip we do not control and which has
  // been seen to take four or five seconds; the default five is exactly the
  // width of that, so the spec would fail on a slow afternoon and say nothing
  // about this site. What is under test here is the plan, not the latency.
  await expect(page).toHaveURL(/\/mpre\/(today|start)/, { timeout: 30_000 });
}

/** `YYYY-MM-DD`, `days` from now, which is what a date input takes. */
function inDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("en-CA");
}

/**
 * Pick a plan by clicking its row.
 *
 * The radio itself is drawn out of the page — the row is the control — so
 * this clicks the label, which is what a reader clicks. The row is
 * server-rendered and the mark on it is the client's, so the click is
 * repeated until the mark lands: a click that arrives before this page's
 * JavaScript has still really picked the plan, it just has not been drawn
 * yet, and clicking an already-picked row picks it again.
 */
async function choosePlan(page: Page, name: string) {
  const row = page.locator("label.planrow").filter({ hasText: name }).first();
  await expect(async () => {
    await row.click();
    await expect(row).toHaveClass(/planrow-on/, { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
}

/**
 * The exam-date-and-plan form, by its own name.
 *
 * Settings carries two forms and both buttons read "Save" — the other one is
 * the display name's — so a button picked off the whole page is two buttons.
 * Each form carries an `aria-label`, and this is the one that holds the plan.
 * Its name is deliberately not "Exam date": an accessible name matches by
 * substring, and `getByLabel("Exam date")` below has to stay one field.
 */
function planForm(page: Page) {
  return page.getByRole("form", { name: "Your exam and plan" });
}

/** The Keyboard card's list of keys on Today. */
function todayKeys(page: Page) {
  return page.locator("section.tcard", { hasText: "Keyboard" }).locator("dl.tkeys");
}

/** The link of the first row of the day without a tick — S's target. */
function firstOpen(page: Page) {
  return page.locator("li.trow:not(.trow-done) a.tt-go").first();
}

/**
 * S, on a Today that has an open row, opens that row's own link.
 *
 * A chapter link may land on a section under it (the reader's place in it);
 * any other link has to be landed on exactly. Ten seconds a try: the address
 * bar changes only once the next page has arrived, and a second S pressed
 * before then starts that navigation over.
 */
async function startOpensFirstOpen(page: Page) {
  const href = await firstOpen(page).getAttribute("href");
  expect(href).toMatch(/^\/mpre\//);
  await expect(todayKeys(page)).toContainText("start the first block");
  const at = href!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const target = /^\/mpre\/chapters\/\d+$/.test(href!)
    ? new RegExp(`${at}(/.*)?$`)
    : new RegExp(`${at}$`);
  await page.locator("h1.greet").click();
  await pressUntil(
    page,
    ["s"],
    () => expect(page).toHaveURL(target, { timeout: 10_000 }),
    60_000,
  );
}

/**
 * S opens something, checked where there is always something to open.
 *
 * `pressStart` on day 1 of the 7-day plan can only check that S stays put on
 * the shared account, whose day-1 rows are all ticked — and an S that does
 * nothing at all passes that. Self-paced Today is never empty for a reader
 * who has not finished the book or cleared every miss: it lists the next
 * chapter, due cards and misses, each a row with a link. So once the plan is
 * back on self-paced, S has to open the first of them. If that page ever
 * has no open row, this fails rather than skips: the check it exists to make
 * would otherwise go missing without a word.
 */
async function startOpensOnSelfPaced(page: Page) {
  await page.goto("/mpre/today");
  await expect(page.locator("h1.greet")).not.toHaveText(/^Day \d+ of \d+\.$/, {
    timeout: 30_000,
  });
  await expect(page.locator("li.trow:not(.trow-done) a.tt-go")).not.toHaveCount(0);
  await startOpensFirstOpen(page);
}

/**
 * Press S on Today, and check it does what the page says it will.
 *
 * S opens the first row of the day that is not done (`page.tsx`, `first`),
 * and does nothing at all when every row is done — the Keyboard card then
 * says "nothing left today" instead of "start the first block". Which of the
 * two this account sees on day 1 of the 7-day plan is not this test's to
 * choose. Starting the plan again clears its ticks (24 Dec 2026), but a row
 * whose work is on file (chapters read, questions answered) is done all the
 * same. By 8 Oct 2026 all three day-1 rows were done on the
 * shared test account, S had nowhere to go, and a test that expected chapter
 * 1 failed on every machine at once while the site was doing as it said.
 *
 * So the target is read off the page, the way a reader reads it: the first
 * row without a tick, by its own link. A chapter row may land on a section
 * under the chapter (the reader's place in it), so a chapter link accepts
 * that; any other link has to be landed on exactly.
 *
 * When every row is done, the empty answer is checked rather than skipped
 * (and `startOpensOnSelfPaced`, after it, checks that S opens anything at all):
 * the card says there is nothing left, and S, pressed once the page's keys
 * are known to be listening, leaves the reader on Today. "Listening" is shown
 * by M, the other key on the same listener, opening the misses; Back then
 * returns to a Today whose JavaScript is already running, so the S after it
 * is a press the page received, not one dropped before it loaded.
 *
 * `pressUntil` for the first press either way: the listener is the page's own
 * JavaScript, and a press that lands before the bundle does is dropped rather
 * than queued. Pressing S twice pushes the same route, so it asks no less of
 * the page than one press. The click on the heading only takes the caret off
 * any form this page was reached from.
 */
async function pressStart(page: Page) {
  const keys = todayKeys(page);
  await page.locator("h1.greet").click();

  if (await firstOpen(page).count()) {
    await startOpensFirstOpen(page);
    return;
  }

  await expect(keys).toContainText("nothing left today");
  // Fifteen seconds a try, not two: the address bar only changes once the
  // misses page has arrived, which took 4.3 s against `next dev` here, and a
  // second M pressed before then starts that navigation over.
  await pressUntil(
    page,
    ["m"],
    () =>
      expect(page).toHaveURL(/\/mpre\/practice\/misses$/, { timeout: 15_000 }),
    60_000,
  );
  await page.goBack();
  await expect(page).toHaveURL(/\/mpre\/today$/);
  await expect(keys).toContainText("nothing left today");
  await page.locator("h1.greet").click();
  await page.keyboard.press("s");
  // Proving a thing did not happen takes a wait. Ten seconds is several
  // times what an S that does navigate takes on this page (about one second
  // against `next dev`).
  const left = await page
    .waitForURL((url) => !/\/mpre\/today$/.test(url.pathname), {
      timeout: 10_000,
    })
    .then(
      () => true,
      () => false,
    );
  expect(left, `S left Today for ${page.url()} with nothing left to do`).toBe(false);
}

/**
 * Put the account back on the self-paced plan, through the Settings form.
 *
 * The plan is the one thing these specs move that the rest of the suite reads,
 * so it goes back whether the test passed or not — and it goes back the way a
 * reader would put it back. Nothing here writes to the database by any other
 * route.
 *
 * Two things it deliberately does not do. It does not sign in: a test that
 * failed before signing in has changed no plan, and there is nothing to
 * restore. And it does not press Save when self-paced is already the answer —
 * a save is a write, and "starts it from today" is a real consequence to
 * spend on a form that would not change anything.
 */
async function restoreSelfPaced(page: Page) {
  await page.goto("/mpre/settings");
  if (!/\/mpre\/settings/.test(page.url())) return;
  const radio = page.locator('input[name="plan"][value="self-paced"]');
  await expect(radio).toHaveCount(1, { timeout: 30_000 });
  if (await radio.isChecked()) return;
  await choosePlan(page, "Self-paced");
  await planForm(page).getByRole("button", { name: "Save" }).click();
  await expect(planForm(page).getByText("Saved.")).toBeVisible({
    timeout: 30_000,
  });
}

test.afterEach(async ({ page }) => {
  await restoreSelfPaced(page);
});

test("the start form takes an exam date and a plan, and lands on Today", async ({
  page,
}) => {
  // One sign-in, two form saves and six page loads, each of them a round trip
  // to an auth server and a database that are not on this machine. The
  // default thirty seconds is the budget for a test, not for a journey.
  test.setTimeout(150_000);
  await signIn(page);
  await page.goto("/mpre/start");

  await expect(page.getByRole("heading", { name: "When is your exam?" })).toBeVisible();
  // The four plans, each with the line the book prices it at.
  const rows = page.locator("label.planrow");
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText("about 6 h 57 m a day · 49 hours");
  await expect(rows.nth(3)).toContainText(
    "no clock; Today shows the next chapter, due cards and misses",
  );

  const exam = inDays(60);
  await page.getByLabel("Exam date").fill(exam);
  await choosePlan(page, "7-day");
  await expect(page.locator('input[name="plan"][value="7-day"]')).toBeChecked();

  await page.getByRole("button", { name: "Start the plan" }).click();
  await expect(page).toHaveURL(/\/mpre\/today/, { timeout: 30_000 });

  // Part 2: the plan was chosen today, so Today is day 1 of it. The 7-day
  // plan's day 1 is three blocks — the reading, its chapter-end sets, and the
  // first read of the exam strategy — which is what the schedules print and
  // what the mono line above the list counts.
  await expect(page.locator("h1.greet")).toHaveText("Day 1 of 7.");
  await expect(page.locator("li.trow")).toHaveCount(3);
  await expect(page.locator(".tcount")).toHaveText("Today · 3 blocks");
  await expect(page.locator("li.trow").first()).toContainText("Read Ch 1–9");
  // The four cards down the right, and the header's countdown.
  await expect(page.locator("section.tcard")).toHaveCount(4);
  await expect(page.locator("header")).toContainText("MPRE");

  // S opens the first row that is not done — on a fresh account the reading,
  // at chapter 1 or the section of it the reader has reached — or, when this
  // account has every day-1 row ticked, does nothing and says so. See
  // `pressStart` for why the target is read off the page.
  //
  // The press is repeated until it lands. This page was reached by the Start
  // form's redirect, so against a deployed worker the bundle is still
  // arriving when the assertions above have finished. Measured on
  // 2026-09-17: one press ten seconds after the redirect navigates; one press
  // straight after it never does, even given thirty seconds to.
  await pressStart(page);

  // What was saved is what Settings comes back with.
  await page.goto("/mpre/settings");
  await expect(page.getByLabel("Exam date")).toHaveValue(exam);
  await expect(
    page.locator("label.planrow").filter({ hasText: "7-day" }).first(),
  ).toHaveClass(/planrow-on/);

  // Put the account back where the rest of the suite expects it, through the
  // same form a reader would use.
  await choosePlan(page, "Self-paced");
  await planForm(page).getByRole("button", { name: "Save" }).click();
  await expect(planForm(page).getByText("Saved.")).toBeVisible();
  await page.reload();
  await expect(
    page.locator("label.planrow").filter({ hasText: "Self-paced" }).first(),
  ).toHaveClass(/planrow-on/);

  // And on self-paced, where there is always a row to open, S opens it.
  await startOpensOnSelfPaced(page);
});

/**
 * The whole of a study day, in one walk: the plan is chosen, the day is read,
 * a row is opened, another is ticked, and the number on Progress is a number.
 *
 * It repeats a little of the test above on purpose — this one is the journey,
 * and a journey that starts halfway through is not one. What it adds is
 * everything after the first screen: the tick, and the page that counts it.
 *
 * Run again, it finds the row open again: every run ends on self-paced, so
 * choosing the 7-day plan starts it afresh and clears its ticks. The press
 * still only happens when there is a button there to press.
 */
test("the day is chosen, read, ticked, and counted on Progress", async ({
  page,
}) => {
  // Two form saves, a tick that waits on a write, and eight page loads, every
  // one of them a round trip to an auth server and a database elsewhere.
  test.setTimeout(240_000);
  await signIn(page);

  // The exam is sixty days out and the week is the plan. Settings starts the
  // plan from today, so the day below is day 1 of it.
  await page.goto("/mpre/settings");
  const exam = inDays(60);
  await page.getByLabel("Exam date").fill(exam);
  await choosePlan(page, "7-day");
  await planForm(page).getByRole("button", { name: "Save" }).click();
  await expect(planForm(page).getByText("Saved.")).toBeVisible({
    timeout: 30_000,
  });

  // Today is the first day of that week: three blocks, counted on the line
  // above them.
  await page.goto("/mpre/today");
  await expect(page.locator("h1.greet")).toHaveText("Day 1 of 7.", {
    timeout: 30_000,
  });
  const rows = page.locator("li.trow");
  await expect(rows).toHaveCount(3);
  await expect(page.locator(".tcount")).toContainText("Today · 3 blocks");

  // S opens the first row that is not done, or does nothing when every row is.
  // `pressStart` reads which answer is right off the page and checks it.
  await pressStart(page);

  // Back to the day, and tick the row that leaves nothing behind to derive:
  // the first read of the exam strategy, which is a PDF in another tab and
  // so is the reader's word or nothing.
  await page.goto("/mpre/today");
  const strategy = rows.nth(2);
  await expect(strategy).toContainText("Exam strategy, first read");

  // Press it if it is there to press. The button is server-rendered but its
  // action is a closure, so a press that lands before this page's JavaScript
  // does nothing at all — and a press that landed a moment ago leaves the
  // button disabled while the row is read again. Clicking until the tick
  // shows covers both, and asks no more of the runner than one click would.
  //
  // A press that lands shows "Marked done. Undo" for six seconds (F3-13)
  // before the row is read again, so each try waits past that window.
  await expect(async () => {
    const button = strategy.locator("button.tick-btn");
    if (await button.count()) await button.click({ timeout: 5_000 });
    await expect(strategy.locator(".tick-set")).toBeVisible({ timeout: 15_000 });
  }).toPass({ timeout: 90_000 });

  // Done is a set tick and no button — there is nothing left to ask.
  // The row shows its own tick first; the class comes with the page read again,
  // which on a busy server takes longer than the default five seconds.
  await expect(strategy).toHaveClass(/trow-done/, { timeout: 30_000 });
  await expect(strategy.locator(".tick-set")).toContainText("✓");
  await expect(strategy.locator("button")).toHaveCount(0);

  // And Progress prints a readiness, as a number. Which number is the
  // account's own business — the other specs move it — so what is pinned is
  // that there is one, and that it is a percentage.
  await page.goto("/mpre/progress");
  await expect(page.locator("h1.rdy-head")).toContainText(/\d+\s*%/, {
    timeout: 30_000,
  });
  const bar = page.locator('[role="progressbar"][aria-label="Readiness"]');
  const now = Number(await bar.getAttribute("aria-valuenow"));
  expect(now).toBeGreaterThanOrEqual(0);
  expect(now).toBeLessThanOrEqual(100);

  // Back to self-paced, which is where the rest of the suite expects to find
  // this account. `afterEach` would do it too; doing it here is the last step
  // of the journey being walked rather than cleaned up after.
  await page.goto("/mpre/settings");
  await choosePlan(page, "Self-paced");
  await planForm(page).getByRole("button", { name: "Save" }).click();
  await expect(planForm(page).getByText("Saved.")).toBeVisible({
    timeout: 30_000,
  });
  await page.reload();
  await expect(
    page.locator('input[name="plan"][value="self-paced"]'),
  ).toBeChecked();

  // And on self-paced, where there is always a row to open, S opens it.
  await startOpensOnSelfPaced(page);
});

/**
 * F3-12: once an exam date is typed, plans that end after it are greyed out
 * with a line saying why, and the longest one that fits is picked. Nothing
 * is saved here: the form is filled and left.
 */
test("plans that end after the exam are greyed out, and one that fits is picked", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.goto("/mpre/start");
  await expect(page.getByRole("heading", { name: "When is your exam?" })).toBeVisible();

  // This account is on self-paced, which fits any date and so would be left
  // alone. Pick the 1-month plan first: a pick that stops fitting is the one
  // the form moves to the longest plan that does.
  await choosePlan(page, "1-month");
  // The page's JavaScript does the greying; fill until it has.
  const fourteen = page.locator("label.planrow").filter({ hasText: "14-day" }).first();
  await expect(async () => {
    await page.getByLabel("Exam date").fill(inDays(10));
    await expect(fourteen).toHaveClass(/planrow-off/, { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await expect(fourteen).toContainText("The 14-day plan ends after your exam.");
  await expect(page.locator('input[name="plan"][value="14-day"]')).toBeDisabled();
  await expect(page.locator('input[name="plan"][value="1-month"]')).toBeDisabled();
  await expect(page.locator('input[name="plan"][value="7-day"]')).toBeChecked();

  // A later date frees them again; the 7-day pick still fits, so it stays.
  await page.getByLabel("Exam date").fill(inDays(60));
  await expect(fourteen).not.toHaveClass(/planrow-off/);
  await expect(page.locator('input[name="plan"][value="1-month"]')).toBeEnabled();
  await expect(page.locator('input[name="plan"][value="7-day"]')).toBeChecked();
});

/**
 * F3-13: "Done" can be taken back for a few seconds. The test ticks the first
 * row on the day that still has a Done button and undoes it at once, so the
 * account ends as it began: the row is not done, on screen and after a
 * reload. If every row of the day is already done (an account that has read
 * everything) there is nothing to press, and the test says so and skips.
 */
test("Done can be undone in the moments after the press", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page);

  await page.goto("/mpre/settings");
  await page.getByLabel("Exam date").fill(inDays(60));
  await choosePlan(page, "7-day");
  await planForm(page).getByRole("button", { name: "Save" }).click();
  await expect(planForm(page).getByText("Saved.")).toBeVisible({ timeout: 30_000 });

  await page.goto("/mpre/today");
  await expect(page.locator("h1.greet")).toHaveText("Day 1 of 7.", { timeout: 30_000 });
  // The row by its place in the day, which a reload does not change.
  const rows = page.locator("li.trow");
  await expect(rows).toHaveCount(3);
  let at = -1;
  for (let i = 0; i < 3 && at < 0; i++)
    if ((await rows.nth(i).locator("button.tick-btn").count()) > 0) at = i;
  test.skip(at < 0, "every row of day 1 is already done on this account");
  const target = rows.nth(at);

  // The button is the page's own JavaScript: press until the Undo shows.
  await expect(async () => {
    const button = target.locator("button.tick-btn");
    if (await button.count()) await button.click({ timeout: 5_000 });
    await expect(target.getByText("Marked done.")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  // It stays for its few seconds. It used to go as soon as the page the
  // server drew again arrived: at once on a fast line.
  await page.waitForTimeout(3_000);
  await target.getByRole("button", { name: /^Undo/ }).click({ timeout: 1_000 });

  // The button is back, and stays back once the page is read again.
  await expect(target.locator("button.tick-btn")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(rows.nth(at)).not.toHaveClass(/trow-done/);
  await expect(rows.nth(at).locator("button.tick-btn")).toBeVisible();
});

/**
 * The ceiling the timed load is held to, which is not one number.
 *
 * Six seconds was written against `next dev` on this machine (~2.5 s). The
 * deployed worker is a round trip to Cloudflare and back to a database behind
 * Hyperdrive, and the same navigation measured **7,010 ms** against it on
 * 2026-09-17 — so six seconds there fails a page that is working. The point of
 * this test is to catch a page that has started waiting on the database
 * serially, and twelve seconds still catches that.
 */
const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
// 6 s only for `next dev`; the local built site (`npm run preview`, port 8787) opens a new database connection per request, so it gets the deployed ceiling.
const CEILING_MS =
  /^https?:\/\/(localhost|127\.0\.0\.1)(:|$|\/)/.test(BASE_URL) && !/^https?:\/\/[^/]+:8787(\/|$)/.test(BASE_URL)
    ? 6_000
    : 12_000;

/**
 * Today comes back in a bounded time.
 *
 * Today is the page every signed-in reader lands on, and it is the one that
 * asks the database the most: the day's rows, and the summary behind the four
 * cards. This is the assertion that it stays one page load rather than
 * drifting into several seconds of round trips nobody is watching.
 *
 * Runs last, so the account is back on self-paced — the `afterEach` above put
 * it there — which is the state the rest of the suite expects and the one a
 * new reader is closest to. Nothing here writes anything.
 *
 * Two loads: the first is not timed. Against the dev server a page is
 * compiled the first time it is asked for, and that is a fact about `next
 * dev` rather than about this page. The second load is the one measured, and
 * the ceiling is deliberately loose — it catches a page that has started
 * waiting on the database serially, and is not a benchmark. Which ceiling
 * depends on what is being measured: see `CEILING_MS`.
 */
test("Today comes back inside the ceiling for where it is running", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await signIn(page);

  // Warm the route, and settle what is on it.
  await page.goto("/mpre/today");
  await expect(page.locator("h1.greet")).toBeVisible({ timeout: 60_000 });

  const started = Date.now();
  await page.goto("/mpre/today", { waitUntil: "load" });
  const elapsed = Date.now() - started;
  await expect(page.locator("h1.greet")).toBeVisible({ timeout: 30_000 });

  console.log(`Today navigation: ${elapsed} ms`);
  expect(elapsed).toBeLessThan(CEILING_MS);
});
