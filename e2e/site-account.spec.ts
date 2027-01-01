import { test, expect, type Page } from "@playwright/test";
import { signIn as signInShared } from "./helpers";

/**
 * The phase's signed-in facts, in one walk: the display name, the initials it
 * puts in the header, the page that reads the account without writing to it
 * (the schedules), and the public frame, which until now offered "Sign in"
 * to a reader who was already signed in.
 *
 * One file and one test on purpose. Each of these is a sentence, not a
 * journey, and each of them needs a sign-in; three files would be three
 * sign-ins against the same shared account at the same moment, which is the
 * race `playwright.config.ts` runs the `account` project serially to avoid.
 *
 * Runs only when E2E_EMAIL and E2E_PASSWORD are set, like the other account
 * specs.
 *
 * What it writes: the display name, and nothing else. (It presses the delete
 * button once, with "keep" typed in place of "delete", so nothing can be
 * removed; and it opens the new-password page without submitting it.) The name is the
 * account's own and no other spec reads it, so it is left set rather than put
 * back — there is no state behind it for anything else to trip over. The
 * plan it does not write at all: it asserts the account is self-paced, which
 * is where `plan-account.spec.ts` leaves it and where the rest of the suite
 * expects it, and puts it back through the Settings form only if it arrives
 * to find it somewhere else.
 */
test.skip(
  !process.env.E2E_EMAIL || !process.env.E2E_PASSWORD,
  "no test account configured",
);

/**
 * The name this spec saves. Fixed, so the initials are fixed.
 *
 * The shared test account's display name is "E2E Reader" BY DESIGN: this spec
 * sets it and then asserts the header prints "ER" off it. Anyone who renames
 * that account by hand — in Settings, in the database — breaks this file, and
 * the fix is to put the name back rather than to change the constant.
 */
const NAME = "E2E Reader";
const INITIALS = "ER";

async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(process.env.E2E_EMAIL!);
  await page.getByLabel("Password").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Either landing is signed in: Today, or Start when there is no plan. The
  // long timeout is the auth server's round trip, not this site's.
  await expect(page).toHaveURL(/\/mpre\/(today|start)/, { timeout: 30_000 });
}

test("the name, the initials, no checkout, and an unmarked schedule", async ({
  page,
}) => {
  // A sign-in, a form save and six page loads, most of them a round trip to
  // an auth server and a database that are not on this machine.
  test.setTimeout(150_000);
  await signIn(page);

  // ── the display name ────────────────────────────────────────────────────
  await page.goto("/mpre/settings");
  const form = page.locator('form[aria-label="Display name"]');
  await expect(form).toBeVisible({ timeout: 30_000 });

  // By role, not `getByLabel`: the form carries the same accessible name as
  // its field (it needs one — Settings has two buttons reading "Save"), so a
  // label lookup finds both.
  const field = page.getByRole("textbox", { name: "Display name" });
  await field.fill(NAME);
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Saved.")).toBeVisible({ timeout: 30_000 });

  // Saved means saved on the server, not drawn on the client: the page is
  // loaded again and the field comes back with it.
  await page.reload();
  await expect(
    page.getByRole("textbox", { name: "Display name" }),
  ).toHaveValue(NAME, { timeout: 30_000 });

  // ── the delete form asks for the password (F5-06) ───────────────────────
  // SAFE BY CONSTRUCTION: the word typed is "keep", never "delete", so this
  // can never remove the shared account, whatever the password check does.
  // The action checks the password box first, so the answer is its message.
  // Wrong and right passwords are covered without a network in
  // `tests/study/delete-account-action.test.ts`.
  const del = page.locator('form[aria-label="Delete account"]');
  await expect(del.locator("#password")).toHaveAttribute("type", "password");
  await del.locator("#confirm").fill("keep");
  await del.getByRole("button", { name: "Delete my account" }).click();
  await expect(del.getByText("Enter your password to confirm.")).toBeVisible({
    timeout: 30_000,
  });

  // ── the initials in the header ──────────────────────────────────────────
  // The box shows the account's initials and is the link to Settings (7 Nov
  // 2026: the phone menu lost its Settings tab). Its label says both, because
  // two letters read aloud are not a word.
  const box = page.getByRole("link", { name: `Account ${INITIALS}, Settings` });
  await expect(box).toBeVisible();
  await expect(box).toHaveText(INITIALS);
  await expect(box).toHaveAttribute("href", "/mpre/settings");

  // ── the old checkout address ────────────────────────────────────────────
  // The course is free and the checkout page is deleted, so its address is
  // the plain 404.
  expect((await page.goto("/mpre/checkout"))?.status()).toBe(404);

  // ── the schedules, for a reader with no dated plan ──────────────────────
  // Self-paced is the state the suite keeps this account in. It is a plan, so
  // the page knows there is one; it has no dated day, so there is no row to
  // mark and no table that is the reader's. If the account arrives on
  // something else, it goes back through the form a reader would use — and
  // then this assertion means what it says.
  await page.goto("/mpre/settings");
  const selfPaced = page.locator('input[name="plan"][value="self-paced"]');
  await expect(selfPaced).toHaveCount(1, { timeout: 30_000 });
  if (!(await selfPaced.isChecked())) {
    const row = page
      .locator("label.planrow")
      .filter({ hasText: "Self-paced" })
      .first();
    await expect(async () => {
      await row.click();
      await expect(row).toHaveClass(/planrow-on/, { timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    const plan = page.getByRole("form", { name: "Your exam and plan" });
    await plan.getByRole("button", { name: "Save" }).click();
    await expect(plan.getByText("Saved.")).toBeVisible({ timeout: 30_000 });
  }

  await page.goto("/mpre/schedules");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Study schedules",
    { timeout: 30_000 },
  );
  // Three tables, exactly as the PDF prints them, and no tag claiming one of
  // them is this reader's.
  await expect(page.locator("table.plan-table")).toHaveCount(3);
  await expect(page.locator(".plan-tag")).toHaveCount(0);
  await expect(page.locator(".plan-slug")).toHaveCount(0);
  // And the header on that page carries the same initials, which is the one
  // thing that says this walk was signed in the whole way through.
  await expect(
    page.getByRole("link", { name: `Account ${INITIALS}, Settings` }),
  ).toBeVisible();

  // ── the public frame, signed in ─────────────────────────────────────────
  // The house pages sit outside the study shell, and their bar used to offer
  // "Sign in" to everybody — including the reader who had just walked out of
  // the shell to check a correction. It resolves the session now.
  for (const path of ["/corrections", "/mpre/downloads"]) {
    await page.goto(path);
    const bar = page.locator("nav.pubnav");
    await expect(bar).toBeVisible({ timeout: 30_000 });
    // No offer to sign in to the account they are holding.
    await expect(bar.getByRole("link", { name: "Sign in" })).toHaveCount(0);
    // The way back into the course, and the account box.
    await expect(bar.getByRole("link", { name: "Today" })).toHaveAttribute(
      "href",
      "/mpre/today",
    );
    // The SAME two letters the study header prints, off the same saved name.
    // They used to be the first two letters of the address instead, so this
    // reader was "ER" inside the course and "E2" out here: one person, two
    // identities, on one site.
    const you = bar.locator("a.pubnav-you");
    await expect(you).toBeVisible();
    await expect(you).toHaveText(INITIALS);
    await expect(you).toHaveAttribute("aria-label", `Account ${INITIALS}`);
    await expect(you).toHaveAttribute("href", "/mpre/settings");
  }

  // Last, because it leaves the study shell.
  // ── the new-password page asks a signed-in reader for the old one ───────
  // This session came from a password sign-in, not a reset email, so the
  // page must ask for the current password (see recent-recovery.ts). Nothing
  // is typed or sent: the account's password is not touched.
  await page.goto("/reset/update");
  await expect(page.getByLabel("Current password")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name: "Send a reset link" })).toHaveAttribute(
    "href",
    "/reset",
  );
});

/**
 * The public 404, signed in (1 Nov 2026, Next.js 16, check round 1 finding 3).
 *
 * Next.js 16 draws `(public)/not-found.tsx` inside the public layout, so a
 * signed-in reader on a missing page now gets the account box, which means a
 * session read and a profile read before the page goes out. This checks that
 * the page still says 404 and still draws one frame: one Site bar, one
 * footer, and the account box in place of "Sign in". The signed-out case is
 * `a11y-polish.spec.ts` ("the 404 (F2-11)").
 *
 * A second test in this file, and a second sign-in: the `account` project
 * runs these one at a time, so it cannot race the walk above. What it
 * writes: nothing. It only opens one page.
 */
test("a signed-in reader on a missing page gets a 404 with one bar, one footer and the account box", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInShared(page);

  const res = await page.goto("/this-page-is-not-here");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "This page does not exist.",
    { timeout: 30_000 },
  );
  // One frame, not two (the double frame Next.js 16 first drew here).
  await expect(page.locator('nav[aria-label="Site"]')).toHaveCount(1);
  await expect(page.locator("footer.pubfoot")).toHaveCount(1);
  // Signed in: the account box, and no offer to sign in.
  const bar = page.getByRole("navigation", { name: "Site" });
  const you = bar.locator("a.pubnav-you");
  await expect(you).toBeVisible();
  await expect(you).toHaveAttribute("aria-label", /^Account \S+/);
  await expect(you).toHaveAttribute("href", "/mpre/settings");
  await expect(bar.getByRole("link", { name: "Sign in" })).toHaveCount(0);
});
