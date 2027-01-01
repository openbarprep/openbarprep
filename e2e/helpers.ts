import { expect, type Page } from "@playwright/test";

/**
 * The three things every signed-in spec does before it can test anything:
 * sign in, wait out hydration, and find a round with room left in it.
 *
 * They were written twice, in `practice-account.spec.ts` and then again in
 * `journey.spec.ts`, and had already drifted before the second file was a day
 * old: two sign-in waits (thirty seconds and sixty) and two error messages for
 * the same exhausted account. A helper that says something different depending
 * on which spec called it is a helper that makes a failure harder to read, so
 * there is one of each here.
 *
 * Not a fixture. These are plain functions over the `page` a test already has,
 * which is what keeps them readable at the call site: `await signIn(page)` is
 * the line a reader of the spec wants, and nothing here needs to run before or
 * after a test to work.
 */

/**
 * Sign in as the one test account, and wait for a signed-in landing.
 *
 * Today sends a reader with no plan to Start, so either URL counts: which one
 * this account lands on depends on whether it currently has a plan, and that
 * is `plan-account.spec.ts`'s business rather than any caller's.
 *
 * Sixty seconds, which is the longer of the two waits these specs used to
 * carry. It is not padding. Three things happen in it and none are this
 * machine's: Supabase checks the password, then Today reads the reader's plan
 * and their answers out of a database in another building, and against a dev
 * server the first of those requests compiles the route as well. At the
 * default five seconds this line was the one that failed a full-suite run for
 * no reason of its own.
 */
export async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(process.env.E2E_EMAIL!);
  await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/mpre\/(today|start)/, { timeout: 60_000 });
}

/**
 * Press keys at the card until the card acts on them.
 *
 * Every one of these screens is server-rendered, so the card is on the page —
 * with its label, its rows and any marking already on file — before React has
 * taken it over, and a press that lands in that gap is dropped rather than
 * queued. `landed` is the thing the press does; the pressing stops the moment
 * it holds, so this asks no less of the player than a single press would. Each
 * press repeated here is a no-op once it has been acted on: picking the same
 * choice twice picks it once, and turning a turned card over does nothing.
 */
export async function pressUntil(
  page: Page,
  keys: string[],
  landed: () => Promise<unknown>,
  timeout = 20_000,
) {
  await expect(async () => {
    for (const key of keys) await page.keyboard.press(key);
    await landed();
  }).toPass({ timeout });
}

/**
 * The first bank round on the hub with at least `need` questions unanswered,
 * as `{ n, total }` — the round number to open and how many questions it
 * holds, since the ten rounds are not the same size (61, 50, 49, 54, 52, 51,
 * 57, 26, 100, 102).
 *
 * Reads the hub rather than a fixture because the hub is the only thing that
 * knows where this account stands. Answering is one-way — there is no
 * un-answer — so a round the suite has been through enough times is finished
 * for good, and a spec pinned to round 1 starts failing on every machine at
 * once the day round 1 fills up. (Since 23 Dec 2026 the account's answers are
 * cleared before the account tests start, `clear-test-account.setup.ts`; a
 * run still answers as it goes, so the hub is still what is read.)
 *
 * Each row prints `R<n>`, `<count> questions`, and — once there are answers —
 * either `N of <count>` or `done`. A round with no answers yet prints neither
 * (a signed-in reader who has not started one is told what a visitor is told),
 * so its count is its room. The matches are case-insensitive because the row's
 * number and its `done` are upper-cased by CSS, which `innerText` reports as
 * written on screen rather than as written in the markup.
 *
 * `need` is how many questions the caller is about to walk through, plus the
 * one it lands on at the end: 4 to answer three, 6 to hunt for a wrong answer.
 */
export async function roundWithRoom(
  page: Page,
  need: number,
): Promise<{ n: number; total: number }> {
  await page.goto("/mpre/practice");
  const rows = page.locator("section[aria-labelledby='prac-rounds'] a.prac-row");
  const count = await rows.count();
  if (count === 0)
    throw new Error(
      "the practice hub listed no bank rounds at all: check the markup in " +
        "src/app/(study)/[course]/practice/page.tsx before reading this as a " +
        "data problem",
    );

  const standing: string[] = [];
  for (let i = 0; i < count; i++) {
    const text = (await rows.nth(i).innerText()).replace(/\s+/g, " ").trim();
    const n = Number(/\bR(\d+)\b/i.exec(text)?.[1]);
    const total = Number(/\b(\d+) questions?\b/i.exec(text)?.[1]);
    if (!n || !total)
      throw new Error(`no round number or question count in this hub row: ${text}`);
    // `done` is the row's own word for "every question answered"; with neither
    // it, nor an `N of M`, this account has not started the round.
    const progress = /\b(\d+) of \d+\b/i.exec(text);
    const answered = /\bdone\b/i.test(text)
      ? total
      : progress
        ? Number(progress[1])
        : 0;
    standing.push(`R${n} ${answered}/${total}`);
    if (total - answered >= need) return { n, total };
  }

  throw new Error(
    `no bank round has ${need} unanswered questions left for the test account ` +
      `(${standing.join(", ")}).\n\n` +
      `This suite answers questions and never un-answers them. The account's ` +
      `saved answers are cleared before the account tests start ` +
      `(e2e/clear-test-account.setup.ts), so this should not happen: was the ` +
      `run started with --no-deps, or did that step not run?`,
  );
}

/**
 * Read the full notes from here on, as a reader who pressed "Full notes" does.
 * The chapter pages open on the short text; a spec whose case is a sentence or
 * a table's size in the full text says so with this line, before `goto`.
 */
export async function fullNotes(page: Page) {
  const url = process.env.E2E_BASE_URL ?? "http://localhost:3000";
  await page.context().addCookies([{ name: "obr-notes", value: "full", url }]);
}
