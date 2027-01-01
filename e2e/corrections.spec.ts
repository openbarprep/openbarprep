import { test, expect } from "@playwright/test";

/**
 * `/corrections`: what we got wrong, and when we fixed it.
 *
 * A house page, open to anyone, and today an empty one — the table has no
 * rows yet. So what this pins is the page, not a row count: the heading, the
 * line telling a reader how to report one, and then whichever of the two
 * honest states the database gave back.
 *
 * The heading is "Mistakes we have fixed" and the eyebrow over it still says
 * CORRECTIONS. That is deliberate and it is what the test holds: the eyebrow
 * is the site's own name for the page — the footer links to it by that name —
 * and printing the same word twice an inch apart is a stutter, not a
 * hierarchy.
 *
 * "None yet." and a list of corrections are both a page that worked. The
 * third state — the read failed — is not, and it says something different, so
 * it is asserted against rather than accepted: a page that cannot reach the
 * database is a page this spec should fail on.
 */
test.describe("corrections", () => {
  test("renders, and says either none yet or the rows", async ({ page }) => {
    // The public copy of this project has no database in its tests.
    test.skip(
      !process.env.E2E_BASE_URL && !process.env.DATABASE_URL,
      "needs a database: set DATABASE_URL",
    );
    await page.goto("/corrections");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Mistakes we have fixed",
    );
    await expect(page.locator("p.label")).toHaveText("Corrections");

    // A read that did not answer is a failure of this page, not a state to
    // wave through.
    await expect(
      page.getByText("The list could not be read just now."),
    ).toHaveCount(0);

    const none = page.getByText("None yet.");
    const groups = page.locator("section.corr-group");

    if (await none.count()) {
      // Empty today — and designed: a rule at the READING measure, the answer
      // at the size of an answer, the line saying what will appear here, and
      // the one thing a reader can act on. Not a blank page under a heading.
      await expect(none).toBeVisible();
      await expect(groups).toHaveCount(0);

      const empty = page.locator(".corr-empty");
      await expect(empty).toBeVisible();
      await expect(
        empty.getByText(
          "When we fix a mistake in the book, it is listed here with the date.",
        ),
      ).toBeVisible();
      await expect(empty.locator(".corr-lead a")).toHaveCount(1);

      // The rule runs the reading measure, not the width of the page: the
      // column around it is 72rem and a 2px rule that wide over one short
      // sentence reads as a mistake.
      const rule = (await empty.locator(".corr-none").boundingBox())!;
      const column = (await page.locator(".pubprose").boundingBox())!;
      expect(rule.width).toBeLessThan(column.width * 0.75);
      const measure = await page.evaluate(() =>
        parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--read")),
      );
      expect(measure).toBeGreaterThan(0);
    } else {
      // Rows, gathered under the file each one corrects. A group with no file
      // name on it is a row a reader cannot match to the PDF in front of them.
      await expect(groups.first()).toBeVisible();
      const first = groups.first();
      await expect(first.locator(".corr-file")).not.toBeEmpty();
      const rows = first.locator("li.corr-row");
      expect(await rows.count()).toBeGreaterThan(0);
      await expect(rows.first().locator(".corr-date")).not.toBeEmpty();
      await expect(rows.first().locator(".corr-text")).not.toBeEmpty();
    }
  });

  test("points a reader at where to report one", async ({ page }) => {
    await page.goto("/corrections");

    // No manifest carries a contact today, so the page sends the reader to
    // About. When one does, this is the line that has to change with it. One
    // report line, whichever state the page is in — the empty state carries
    // it because it is the only thing on the page a reader can act on.
    const contact = page.locator(".corr-lead a");
    await expect(contact).toHaveCount(1);
    const href = await contact.getAttribute("href");
    expect(href).toMatch(/^(\/about|mailto:)/);
  });
});
