/**
 * The corrections screen, rendered to markup.
 *
 * The page itself is a query and this component; everything a reader sees is
 * here, so this renders it straight to a string the way the product screens
 * do — empty, with a row, and with the database not answering.
 *
 * Nothing in this file touches the real `app.corrections` table.
 */

import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Corrections } from "@/components/public/Corrections";
import type { Correction } from "@/lib/study/corrections";

const ROW: Correction = {
  id: "9f1b",
  file: "01-BOOK.pdf",
  location: "Chapter 6, section 6.2",
  text: "The rule cited was 1.16; it is 1.6.",
  publishedAt: "2026-09-16",
};

describe("the empty list", () => {
  const html = renderToStaticMarkup(<Corrections rows={[]} contact={null} />);

  it("says so plainly", () => {
    expect(html).toContain("None yet.");
  });

  /**
   * CORRECTIONS over "Corrections" was the same word twice an inch apart. The
   * eyebrow is the site's own name for the page — the footer links to it by
   * that name — so the H1 is what changed.
   */
  it("keeps the eyebrow and stops repeating it in the heading", () => {
    expect(html).toContain('class="label">Corrections</p>');
    expect(html).toContain("<h1 class=\"pubh1 pubh1-sm\">Mistakes we have fixed</h1>");
    expect(html).not.toContain("<h1 class=\"pubh1 pubh1-sm\">Corrections</h1>");
  });

  /**
   * The empty state is designed rather than left blank: the rule, the answer
   * at the size of an answer, the line that says what will appear here, and
   * the only thing a reader can act on. Three lines under a rule, in that
   * order.
   */
  it("is a designed empty state and not a blank page", () => {
    expect(html).toContain('class="corr-empty"');
    expect(html).toContain(
      "When we fix a mistake in the book, it is listed here with the date.",
    );
    expect(html.indexOf("None yet.")).toBeLessThan(html.indexOf("corr-when"));
    expect(html.indexOf("corr-when")).toBeLessThan(html.indexOf("corr-lead"));
  });

  it("sends a reader with something to report to the About page", () => {
    expect(html).toContain("Report one from the");
    expect(html).toContain('href="/about"');
    expect(html).not.toContain("mailto:");
  });
});

describe("one correction", () => {
  const html = renderToStaticMarkup(<Corrections rows={[ROW]} contact={null} />);

  it("prints the file it corrects as the group's label", () => {
    expect(html).toContain("01-BOOK.pdf");
    expect(html).toContain('class="corr-file"');
  });

  it("prints the day, the place and the correction on the row", () => {
    expect(html).toContain("16 September 2026");
    expect(html).toContain("Chapter 6, section 6.2");
    expect(html).toContain("The rule cited was 1.16; it is 1.6.");
  });

  it("has nothing left to say about an empty list", () => {
    expect(html).not.toContain("None yet.");
    expect(html).not.toContain("corr-empty");
    // The list's own line, and the report line still on it.
    expect(html).toContain("Newest first, gathered under the file each one corrects.");
    expect(html).toContain("Report one from the");
  });

  /**
   * Each separator sits inside the span that closes on it, so a row that
   * wraps can never open a line with a "·" pointing back at nothing.
   */
  it("binds each separator to the part before it", () => {
    expect(html).toContain('class="nodot corr-when-cell"');
    expect(html).not.toMatch(/<span class="corr-sep" aria-hidden="true">·<\/span><span class="corr-loc"/);
  });

  it("gathers two rows on the same file under one label", () => {
    const two = renderToStaticMarkup(
      <Corrections
        rows={[ROW, { ...ROW, id: "b", publishedAt: "2026-08-01", location: "Chapter 2" }]}
        contact={null}
      />,
    );
    expect(two.match(/corr-file/g)).toHaveLength(1);
    expect(two.match(/class="corr-row"/g)).toHaveLength(2);
    // Newest first, whichever order the rows arrived in.
    expect(two.indexOf("16 September 2026")).toBeLessThan(two.indexOf("1 August 2026"));
  });
});

describe("an address in the manifest", () => {
  it("offers it in place of the About page", () => {
    const html = renderToStaticMarkup(
      <Corrections rows={[]} contact="corrections@example.com" />,
    );
    expect(html).toContain("Report one:");
    expect(html).toContain('href="mailto:corrections@example.com"');
    expect(html).not.toContain("Report one from the");
  });
});

describe("the database not answering", () => {
  const html = renderToStaticMarkup(<Corrections rows={null} contact={null} />);

  it("says the list could not be read, rather than that there is nothing", () => {
    // "None yet." would be a claim we cannot make from a failed read.
    expect(html).not.toContain("None yet.");
    expect(html).toContain("could not be read just now");
  });

  /** The same designed frame, a different sentence in it. */
  it("takes the empty state's frame and the report line with it", () => {
    expect(html).toContain('class="corr-empty"');
    expect(html).toContain("Not readable.");
    expect(html).toContain("Report one from the");
  });
});

/**
 * The route's own switches, which are not a matter of taste.
 *
 * `/corrections` reads `app.corrections` and the README promises that a row
 * inserted now is on the site on the next load, with no deploy and no
 * rebuild. The `(public)` layout reads no cookies, so Next will happily
 * prerender this route at build time, and on Workers there is no incremental
 * cache behind a `revalidate` to ever replace that HTML: the page would have
 * frozen at whatever the BUILD machine's database said — including "could not
 * be read" if it said nothing at all. `force-dynamic` is what makes the
 * README true, and this is the test that notices if it goes away.
 */
describe("the corrections route", () => {
  it("is dynamic, and carries no revalidate to argue with", async () => {
    const route = await import("@/app/(public)/corrections/page");
    expect(route.dynamic).toBe("force-dynamic");
    expect("revalidate" in route).toBe(false);
  });
});
