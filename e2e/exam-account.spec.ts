import { test, expect, type Dialog, type Page } from "@playwright/test";

/**
 * A practice exam, end to end, with the account behind it.
 *
 * Runs only when E2E_EMAIL and E2E_PASSWORD are set, like the other account
 * specs, and it runs in the `account` project, which has one worker: these
 * files share a single test user and must not be inside each other's writes.
 *
 * Every run adds one sitting to that account. That is on purpose and it is
 * safe: sittings are append-only, a finished one keeps its score, and nothing
 * here deletes or resets anything. It is also why nothing below asserts a
 * particular number of sittings, or that a paper has not been sat before.
 *
 * And every run leaves the paper as it found it: no sitting open. Opening a
 * paper no longer starts one (F3-10 in the October audit), so the only open
 * sitting this file can leave is one it started and then died inside. The
 * first test clears the paper before it starts, and `afterAll` clears it
 * again, by handing in a sitting still on the clock or discarding one that
 * ran out — the two things a reader would do.
 *
 * Exam 4 rather than exam 1: the plans put exam 1 early, so if the owner ever
 * sits one by hand it is likeliest to be that one, and this spec would rather
 * not be the thing that reopens it. Any paper does the same job.
 */
test.skip(
  !process.env.E2E_EMAIL || !process.env.E2E_PASSWORD,
  "no test account configured",
);

/**
 * Serial, and the second test reads what the first wrote: the hub can only
 * print a score for a paper that has been handed in, and handing one in is
 * what the first test does. The practice spec deliberately keeps its tests
 * independent; these two are one journey, and saying so is better than a
 * second sitting just to give the hub something to print.
 */
test.describe.configure({ mode: "serial" });

const PAPER = 4;

async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(process.env.E2E_EMAIL!);
  await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Generous, because against a dev server this is the first request that
  // compiles Today, and the compile is slower than the sign-in.
  await expect(page).toHaveURL(/\/mpre\/(today|start)/, { timeout: 60_000 });
}

/**
 * How many answers a posted draft carries, or -1 if this is not a draft post.
 *
 * The draft goes out on a timer as well as on every move, so "wait for a
 * POST" can be satisfied by one that went out an answer ago — and a reload
 * that beats the real one then reads a paper with two answers on it and the
 * test blames the wrong thing. This is how the wait names the post it wants.
 */
function draftSize(body: string | null): number {
  if (!body) return -1;
  try {
    const arg = (JSON.parse(body) as { draft?: Record<string, string> }[])[0];
    return arg?.draft ? Object.keys(arg.draft).length : -1;
  } catch {
    return -1;
  }
}

/**
 * Mark the letter on the question on screen, and wait for the strip cell to
 * agree. The page is server-rendered, so the choice rows are on screen before
 * React has taken them over and a click that lands in that gap does nothing;
 * clicking until the mark holds asks no more of the runner than one click
 * would, because a second click on a marked row marks the same letter.
 */
async function mark(page: Page, letter: string, at: number) {
  const row = page.locator(".qp-choices button", { hasText: /\S/ }).nth(
    "ABCD".indexOf(letter),
  );
  await expect(async () => {
    await row.click();
    await expect(page.locator(".exam-cell").nth(at)).toHaveClass(
      /exam-cell-done/,
      { timeout: 1000 },
    );
  }).toPass({ timeout: 20_000 });
}

/**
 * Bring the paper to its start screen: nothing open on it.
 *
 * The paper's page shows one of three screens, and each has one way back to
 * the start: a sitting still on the clock is handed in (the runner asks once;
 * the answer is yes), and one whose time ran out is discarded. Either way the
 * paper ends with no sitting open, which is how a reader would leave it.
 */
async function clearPaper(page: Page) {
  await page.goto(`/mpre/exams/${PAPER}`);
  const start = page.getByRole("button", { name: "Start the clock" });
  const discard = page.getByRole("button", { name: "Discard this sitting" });
  const runner = page.locator(".exam-pos");
  await expect(start.or(discard).or(runner)).toBeVisible({ timeout: 60_000 });
  if (await discard.isVisible()) {
    await discard.click();
  } else if (await runner.isVisible()) {
    // Every confirm is a yes, for as long as this takes: a press that lands
    // before the page's script has loaded asks nothing, and the press that
    // follows it does. Press only a live "Submit" (`exact`, so not the
    // disabled "Submitting…"): a hand-in already on its way can take over 5 s
    // to reach the results (8 Oct, local build), and a press waiting on the
    // disabled button would outlive the page and never land.
    const yes = (dialog: Dialog) => void dialog.accept();
    page.on("dialog", yes);
    try {
      const submit = page.getByRole("button", { name: "Submit", exact: true });
      await expect(async () => {
        if (await submit.isVisible()) await submit.click({ timeout: 5_000 });
        await expect(page).toHaveURL(/\/results/, { timeout: 5_000 });
      }).toPass({ timeout: 60_000 });
    } finally {
      page.off("dialog", yes);
    }
    await page.goto(`/mpre/exams/${PAPER}`);
  }
  await expect(start).toBeVisible({ timeout: 60_000 });
}

test.afterAll(async ({ browser }, testInfo) => {
  // Only to tidy up after a run that died between Start and Submit; a run
  // that went through has already left the paper with nothing open. A
  // context of its own, told the base URL by hand: `afterAll` has no `page`.
  test.setTimeout(120_000);
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
  });
  const page = await context.newPage();
  try {
    await signIn(page);
    await clearPaper(page);
  } finally {
    await context.close();
  }
});

test("opening a paper starts nothing; the button starts the clock", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signIn(page);
  await clearPaper(page);

  // The start screen: the paper, its size, and what the button commits the
  // reader to. No clock and no paper on it.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    `Practice exam ${PAPER}`,
  );
  await expect(page.locator(".exam-gate-facts")).toContainText(
    "60 questions · 120 minutes",
  );
  await expect(page.locator(".exam-gate-facts")).toContainText(
    "The clock starts when you press the button.",
  );
  await expect(page.locator(".exam-gate-facts")).toContainText(
    "It keeps running if you leave the page or close the tab.",
  );
  await expect(page.locator(".exam-pos")).toHaveCount(0);
  await expect(page.locator(".exam-cell")).toHaveCount(0);
  // The slim footer is on the start screen, and on no running exam (below).
  await expect(page.locator(".sfoot")).toBeVisible();

  // Looking twice is still looking: a reload is the start screen again, and
  // the list does not call the paper in progress.
  await page.reload();
  await expect(page.getByRole("button", { name: "Start the clock" })).toBeVisible();
  await page.goto("/mpre/exams");
  await expect(
    page.locator(".exam-row").nth(PAPER - 1).locator(".exam-state"),
  ).not.toContainText(/in progress|time ran out/);
});

test("a sitting is answered, survives a reload, asks before leaving, and is graded on the way in", async ({
  page,
}) => {
  // Sixty questions rendered three times over (the sitting, the reload, the
  // results with every explanation open) is a lot of page for one test.
  test.setTimeout(240_000);
  await signIn(page);
  await clearPaper(page);
  // A plain form: it works before the page's script has loaded, so one
  // press is the press.
  await page.getByRole("button", { name: "Start the clock" }).click();

  // The head says which paper, where the reader is, and what is on the
  // clock. The paper's name is the page's own h1 now (P15 in the pre-beta
  // audit), a sibling of `.exam-pos` rather than the first words in it. A
  // clock started a moment ago can still read 2:00:00.
  await expect(page).toHaveURL(new RegExp(`/mpre/exams/${PAPER}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    `Practice exam ${PAPER}`,
  );
  await expect(page.locator(".exam-pos")).toContainText(
    new RegExp(`1 of 60 · [12]:\\d\\d:\\d\\d left`),
    { timeout: 60_000 },
  );
  await expect(page.locator(".exam-cell")).toHaveCount(60);
  await expect(page.locator(".sfoot")).toBeHidden();
  // Nothing is marked and nothing is explained while the paper is being sat.
  await expect(page.locator(".qp-row-correct")).toHaveCount(0);
  await expect(page.getByText("is right")).toHaveCount(0);

  // Three answered, walking forward with the Next control.
  for (const [i, letter] of ["A", "B", "C"].entries()) {
    await mark(page, letter, i);
    if (i < 2) {
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await expect(page.locator(".exam-pos")).toContainText(`${i + 2} of 60`);
    }
  }
  await expect(page.locator(".exam-cell-done")).toHaveCount(3);

  // The draft goes up two seconds after the last change AND on every move, so
  // this waits for the post the move makes rather than for the clock — a
  // reload that beats the draft is a reload that loses the last answer, which
  // is the runner working as written and not something to sleep through.
  const saved = page.waitForResponse(
    (res) => res.status() === 200 && draftSize(res.request().postData()) >= 3,
    { timeout: 30_000 },
  );
  await page.locator(".exam-cell").first().click();
  await saved;

  // The whole point of the draft: a reload resumes the same sitting with the
  // same three choices on it.
  await page.reload();
  await expect(page.locator(".exam-cell-done")).toHaveCount(3, {
    timeout: 30_000,
  });
  await page.locator(".exam-cell").first().click();
  await expect(page.locator(".qp-row-picked .qp-ltr")).toHaveText("A");

  // Leaving asks first, because the clock does not stop. Stay keeps the
  // paper; Leave goes to the list, where the sitting reads in progress with
  // its minutes left, and resume brings the same paper back.
  await page.getByRole("button", { name: "Leave the exam" }).click();
  await expect(page.getByText("The clock keeps running. Leave anyway?")).toBeVisible();
  await page.getByRole("button", { name: "Stay" }).click();
  await expect(page.getByText("Leave anyway?")).toHaveCount(0);
  await expect(page.locator(".exam-cell-done")).toHaveCount(3);

  await page.getByRole("button", { name: "Leave the exam" }).click();
  await page.getByRole("link", { name: "Leave", exact: true }).click();
  await expect(page).toHaveURL(/\/mpre\/exams$/, { timeout: 60_000 });
  const row = page.locator(".exam-row").nth(PAPER - 1);
  await expect(row.locator(".exam-state")).toContainText(
    /in progress\s*·\s*\d+ min left\s*·\s*resume/,
  );
  await row.getByRole("link", { name: "resume" }).click();
  // As long as the other address checks: the paper is drawn on the server
  // first, and once in 20 local runs on 8 Oct that took over 5 seconds.
  await expect(page).toHaveURL(new RegExp(`/mpre/exams/${PAPER}$`), {
    timeout: 60_000,
  });
  await expect(page.locator(".exam-cell-done")).toHaveCount(3, {
    timeout: 30_000,
  });

  // Hand it in. The runner asks once; the answer is yes.
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toBe("Submit 3 of 60 answered?");
    void dialog.accept();
  });
  await page.getByRole("button", { name: "Submit" }).click();

  // Grading writes the attempts and closes the sitting, and the results page
  // is sixty questions with every explanation open — against a dev server the
  // first one of those is a compile, not a render.
  await expect(page).toHaveURL(new RegExp(`/mpre/exams/${PAPER}/results$`), {
    timeout: 60_000,
  });
  await expect(
    page.getByRole("heading", { level: 1, name: /of 60/ }),
  ).toBeVisible();
  // Three answered out of sixty, so the score cannot be more than three.
  const score = await page.locator(".exres-n").innerText();
  expect(Number(score)).toBeLessThanOrEqual(3);
  await expect(page.locator(".exres-time")).toContainText("57 left blank");
  // The twelve subject rows, and every question with its explanation open.
  await expect(page.locator(".exres-row")).toHaveCount(12);
  await expect(page.locator(".exres-q")).toHaveCount(60);
  await expect(page.locator(".qp-eh").first()).toContainText(/is right$/);
  // The amber edge is for a question ANSWERED and got wrong, and this sitting
  // answered three; the fifty-seven never reached take the grey band. The two
  // together are the paper.
  const amber = await page.locator(".exres-q-missed").count();
  const grey = await page.locator(".exres-q-blank").count();
  expect(grey).toBe(57);
  expect(amber).toBeLessThanOrEqual(3);

  // F3-11: the results REPLACED the paper in the history, so Back is the
  // list the paper was resumed from — not a graded paper with a live Submit
  // on it, and not a fresh sitting with a new clock.
  await page.goBack();
  await expect(page).toHaveURL(/\/mpre\/exams$/, { timeout: 60_000 });
  // The results came by a full page load, so Back loads the list as a whole
  // page from the server too (it took 4.4 to 13.9 s to arrive, local build,
  // 8 Oct; `goBack` waits for it).
  // Before that, Back was a move inside the app: the address changed at once
  // and the list took 3.3 to 6.1 s to appear, so the 5-second default failed
  // about one run in twenty. Wait for the list itself, as long as the address
  // gets. A list served from memory still fails below: it would never
  // refresh on its own.
  await expect(page.getByRole("heading", { level: 1, name: "Exams" })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator(".exam-pos")).toHaveCount(0);
  await expect(page.locator(".exam-cell")).toHaveCount(0);
  // And the list is current without a reload: the paper has its score and
  // nothing open on it (check round 1, finding 3: no stale "in progress").
  await expect(
    page.locator(".exam-row").nth(PAPER - 1).locator(".exam-state"),
  ).toContainText(/\d+ of 60/);
});

test("the hub prints the score, and offers the paper again", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.goto("/mpre/exams");
  await expect(page.getByRole("heading", { level: 1, name: "Exams" })).toBeVisible();
  await expect(page.locator(".exam-row")).toHaveCount(4);
  await expect(
    page.getByText("Sit your last exam two days before the test"),
  ).toBeVisible();

  const row = page.locator(".exam-row").nth(PAPER - 1);
  // The spec above sat this paper, so the row carries a score and a way back
  // into it. (`\d+ of 60`, and the link that reads it.)
  await expect(row.locator(".exam-state")).toContainText(/\d+ of 60/);
  await row.getByRole("link", { name: "results" }).click();
  // Sixty questions drawn on the server: once in 20 local runs on 8 Oct the
  // move took over 5 seconds, so as long as the other address checks.
  await expect(page).toHaveURL(new RegExp(`/mpre/exams/${PAPER}/results`), {
    timeout: 60_000,
  });
  await expect(page.locator(".exres-row")).toHaveCount(12);
});
