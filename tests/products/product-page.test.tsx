/**
 * The product screens, rendered to markup.
 *
 * Server components with no data access of their own — everything they print
 * comes out of `@/lib/content/products` — so they render straight to a string
 * here, the way the rail's test renders the rail.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ProductPage } from "@/components/products/ProductPage";
import { RuleIndex } from "@/components/products/RuleIndex";
import { Schedules } from "@/components/products/Schedules";
import {
  IndexOpening,
  OneSheetOpening,
  PlansOpening,
  SheetOpening,
} from "@/components/products/Openings";
import { clearContentCache } from "@/lib/content/loaders";
import { getProductDoc, leadRuleCount, ruleCount } from "@/lib/content/products";
import { getPlans } from "@/lib/content/plans";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The schedules page marks the signed-in reader's own day, so it reads a
// session. Nothing about the masthead depends on the answer, and a test of
// five headings should not need a database to render one of them.
vi.mock("@/app/(study)/[course]/enrollment-read", () => ({
  readPlanContext: async () => ({
    userId: null,
    enrollment: null,
    known: false,
    tz: "UTC",
    today: "2026-09-17",
  }),
}));

beforeEach(() => clearContentCache());

describe("ProductPage", () => {
  const html = renderToStaticMarkup(<ProductPage course="mpre" name="strategy" />);

  it("prints the label line at the schedules' time, and the file's own H1", () => {
    expect(html).toContain("exam strategy");
    expect(html).toContain("25 min");
    expect(html).toContain("<h1 class=\"sec-h1\">Exam strategy</h1>");
  });

  it("offers the PDF it is the text of, with its size", () => {
    expect(html).toContain('href="/files/mpre/07-EXAM-STRATEGY.pdf"');
    expect(html).toContain("Download the PDF");
    // Megabytes to one decimal, whatever the file currently weighs: the
    // rounding is the thing under test, not the size of today's export.
    expect(html).toMatch(/· \d+\.\d MB/);
  });

  it("gives every section an id and the rail a link to it", () => {
    expect(html).toContain('<section id="the-call-decoder"');
    expect(html).toContain('href="#the-call-decoder"');
    // The rail, and the disclosure that replaces it on a narrow screen: the
    // same list, printed twice, so each anchor appears twice.
    expect(html.split('href="#the-call-decoder"')).toHaveLength(3);
    expect(html).toContain("<summary>Contents</summary>");
  });

  /**
   * "Contents" was in the markup three times: the disclosure's summary, the
   * rail's own head, and an `aria-label` on the rail sitting on top of that
   * head. The first two are the same list at two breakpoints and only ever
   * one of them is displayed; the third was a second name for a box that
   * already had one, read out at the same moment as the head it duplicated.
   * So the rail is named BY its head, and the word is written twice.
   */
  it("names the rail by its own head rather than beside it", () => {
    expect(html).not.toContain('aria-label="Contents"');
    expect(html).toContain('aria-labelledby="prod-contents-head"');
    expect(html).toContain('id="prod-contents-head"');
    expect(html.match(/>Contents</g)).toHaveLength(2);
  });

  /**
   * The masthead slot. A product that passes one prints it in place of the
   * frame's H1 and above the PDF line; a product that passes none — the
   * strategy, the only essay of the five — keeps the 42px sentence headline.
   */
  it("prints the product's own masthead in place of the frame's H1", () => {
    const own = renderToStaticMarkup(
      <ProductPage
        course="mpre"
        name="review-sheet"
        opening={<h1 id="mine">Mine</h1>}
      />,
    );
    expect(own).toContain('<h1 id="mine">Mine</h1>');
    expect(own).not.toContain('class="sec-h1"');
    expect(own.indexOf('id="mine"')).toBeLessThan(own.indexOf("prod-pdf"));
    // And the strategy, which passes none.
    expect(html).toContain('<h1 class="sec-h1">Exam strategy</h1>');
  });

  /** The one-sheet's twelve subjects are bands on a sheet, not twelve essays. */
  it("marks the body for running heads only when asked", () => {
    expect(html).not.toContain("prod-running");
    const sheet = renderToStaticMarkup(
      <ProductPage course="mpre" name="one-sheet" running />,
    );
    expect(sheet).toContain("reader prod-body prod-running");
  });

  it("keeps the H3s inside a section below its H2", () => {
    expect(html).toContain("<h2>The five steps</h2>");
    expect(html).toContain("<h3>The five steps on one question</h3>");
  });

  /** The schedules are written at H1; on the page they print at H2. */
  it("shifts a body written at H1 so nothing else claims the title's rank", () => {
    const sched = renderToStaticMarkup(<ProductPage course="mpre" name="schedules" />);
    expect(sched).toContain("<h2>The 7-day plan</h2>");
    expect(sched).not.toContain("<h1>The 7-day plan</h1>");
  });

  /**
   * P15 in the pre-beta audit: this heading used to land at H3, because the
   * lead was shifted by the SAME amount the sections needed (1, since the
   * schedules write their sections at H1) — the page's own H1 straight to
   * an H3, no H2 in between. A lead heading is written at the level that is
   * already right for the page, one below its H1, so it takes no shift of
   * its own regardless of what the sections need.
   */
  it("gives a heading in the lead an id and the first line of the contents", () => {
    // "How to use these plans" sits above the first plan and is written a
    // level below them, so it is not a section — and without this it is a
    // heading eight screens of table long that nothing links to.
    const sched = renderToStaticMarkup(<ProductPage course="mpre" name="schedules" />);
    expect(sched).toContain('<section id="how-to-use-these-plans"');
    const rail = sched.slice(sched.indexOf("prod-fold"));
    expect(rail.indexOf('href="#how-to-use-these-plans"')).toBeLessThan(
      rail.indexOf('href="#the-7-day-plan"'),
    );
    // Written at H2 in the file, and printed at H2: one below the page's H1,
    // with nothing skipped between them.
    expect(sched).toContain("<h2>How to use these plans</h2>");
    expect(sched).not.toContain("<h3>How to use these plans</h3>");
  });

  it("leaves a file whose lead has no headings exactly as it was", () => {
    // The strategy's contents are its six H2s and nothing before them.
    expect(html.match(/class="rail-head"/g)).toHaveLength(1);
    expect(html.match(/href="#the-call-decoder"/g)).toHaveLength(2);
    const rail = html.slice(html.indexOf('class="prod-rail"'));
    expect(rail.match(/<li>/g)).toHaveLength(6);
  });
});

describe("Schedules", () => {
  const doc = getProductDoc("mpre", "schedules");
  // The course's own plans, which is what a heading is now matched against.
  const plans = getPlans("mpre");

  it("marks the reader's plan and the day they are on", () => {
    const html = renderToStaticMarkup(<Schedules doc={doc} plans={plans} plan="14-day" day={3} />);
    expect(html).toContain("Your plan");
    expect(html).toContain("Day 3 of 14");
    expect(html).toContain('<span class="plan-slug">3</span>');
    expect(html.match(/plan-tag"/g)).toHaveLength(1);
    // The slug is on one row of one table, not on every table's day 3.
    expect(html.match(/plan-slug/g)).toHaveLength(1);
  });

  it("tags the plan but slugs no row before it has started", () => {
    const html = renderToStaticMarkup(<Schedules doc={doc} plans={plans} plan="7-day" day={null} />);
    expect(html).toContain("Your plan");
    expect(html).not.toContain("plan-slug");
    expect(html).not.toContain("Day ");
  });

  it("prints the three plans unmarked for a reader with no plan", () => {
    const html = renderToStaticMarkup(<Schedules doc={doc} plans={plans} plan={null} day={null} />);
    expect(html).not.toContain("Your plan");
    expect(html).not.toContain("plan-slug");
    // The tables are still all there.
    expect(html.match(/plan-table/g)).toHaveLength(3);
  });

  it("leaves a section that is not a plan as the file wrote it", () => {
    const html = renderToStaticMarkup(<Schedules doc={doc} plans={plans} plan="7-day" day={1} />);
    // The rounds table is a table, and it is not a plan table.
    expect(html).toContain("Read first");
    expect(html.match(/plan-table/g)).toHaveLength(3);
  });
});

describe("tables on product pages", () => {
  // The long-table box (max-height, held column headings) is for chapter
  // reading screens only: `.sec-read`, which the section page alone sets. A
  // product page also uses `.reader`, and there the box cut off day 7 of the
  // reader's own 7-day plan (fix round 2 of Stage 7 part 1).
  const css = readFileSync(join("src/app/styles", "reader.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));

  it("put the scroll-down box and the sticky heading on chapter screens only", () => {
    // A height limit, not `max-height: none`: the tappable-row tables (Stage
    // 7 part 2) lift the limit on a phone, under `.rowx` only.
    const boxed = rules.filter((r) => /max-height:(?!\s*none)|position:\s*sticky/.test(r.body) && /tbl|th\b/.test(r.sel));
    expect(boxed.map((r) => r.sel)).toEqual([".sec-read .tbl-scroll", ".sec-read .tbl-scroll thead th"]);
    const lifted = rules.filter((r) => /max-height:\s*none/.test(r.body) && /tbl/.test(r.sel));
    expect(lifted.map((r) => r.sel)).toEqual([".sec-read .rowx .tbl-scroll"]);
    // one rule under the heading, not a border with a shadow on top of it
    const sticky = boxed[1].body;
    expect(sticky).toMatch(/border-bottom:\s*0/);
    expect(sticky).not.toMatch(/padding/);
  });

  it("are printed outside any .sec-read column, and the section page sets it", () => {
    const doc = getProductDoc("mpre", "schedules");
    const html = renderToStaticMarkup(
      <ProductPage course="mpre" name="schedules">
        <Schedules doc={doc} plans={getPlans("mpre")} plan="7-day" day={null} />
      </ProductPage>,
    );
    expect(html.match(/plan-table/g)).toHaveLength(3);
    expect(html).toContain('class="tbl-scroll"');
    expect(html).not.toContain("sec-read");
    const strategy = renderToStaticMarkup(<ProductPage course="mpre" name="strategy" />);
    expect(strategy).toContain('class="tbl-scroll"');
    expect(strategy).not.toContain("sec-read");
    const section = readFileSync(join("src/app/(study)/[course]/chapters/[n]/[section]", "page.tsx"), "utf8");
    expect(section).toContain('<div className="reader sec-read">');
  });
});

describe("RuleIndex", () => {
  const html = renderToStaticMarkup(
    <RuleIndex doc={getProductDoc("mpre", "rule-index")} />,
  );

  it("gives every rule line an id", () => {
    expect(html).toContain('<li id="rule-1-6" class="ri-row">');
    expect(html).toContain('<li id="cjc-rule-2-11" class="ri-row">');
    expect(html.match(/<li id="(?:cjc-)?rule-/g)).toHaveLength(95);
  });

  /**
   * The register: the number in its own mono column, the file's own title and
   * chapters in the other, and the number printed once between them.
   */
  it("prints each rule as a number column and a text column", () => {
    expect(html).toContain(
      '<li id="rule-1-6" class="ri-row"><span class="ri-no">Rule 1.6</span>' +
        '<span class="ri-txt">Confidentiality of Information',
    );
    expect(html.match(/class="ri-no"/g)).toHaveLength(95);
    expect(html.match(/class="ri-txt"/g)).toHaveLength(95);
    // Once, not twice: the row says "Rule 1.6" and then its title.
    const row = html.slice(html.indexOf('id="rule-1-6"'));
    expect(row.slice(0, row.indexOf("</li>")).match(/Rule 1\.6/g)).toHaveLength(1);
  });

  /** The jump is the masthead's now — see `IndexOpening`, not this file. */
  it("leaves the jump to the masthead", () => {
    expect(html).not.toContain("ri-jump");
    expect(html).not.toContain("ri-nums");
  });

  /** The name of the code you are in, held at the top of the window. */
  it("prints each code's name as a running head", () => {
    expect(html).toContain('<h2 class="prod-run-head">Rules of Professional Conduct</h2>');
    expect(html).toContain('<h2 class="prod-run-head">Code of Judicial Conduct</h2>');
  });

  it("prints a section that is not a list of rules as the file wrote it", () => {
    // Everything on this page is an anchor per rule, and a rule is a bullet
    // opening with a bold number. A section written any other way used to
    // render as an empty `<ul>` — the heading, and then nothing.
    const doc = getProductDoc("mpre", "rule-index");
    const note = {
      ...doc,
      sections: [
        {
          id: "a-note",
          text: "A note",
          level: 2,
          md: "Not a rule line anywhere in here.\n\n- A plain bullet.",
          items: ["A plain bullet."],
        },
      ],
    };
    const only = renderToStaticMarkup(<RuleIndex doc={note} />);
    expect(only).toContain("Not a rule line anywhere in here.");
    expect(only).toContain("A plain bullet.");
    expect(only).not.toContain("ri-list");
  });

  it("prints the file's own words in the register", () => {
    expect(html).toContain("Confidentiality of Information");
  });
});

describe("the review sheet page", () => {
  async function render() {
    const { default: Page } = await import(
      "@/app/(study)/[course]/review-sheet/page"
    );
    return renderToStaticMarkup(
      await Page({ params: Promise.resolve({ course: "mpre" }) }),
    );
  }

  it("opens on the size of the job, counted off the file", async () => {
    const html = await render();
    const doc = getProductDoc("mpre", "review-sheet");
    const lines = doc.sections.reduce((n, s) => n + s.items.length, 0);
    const open = html.slice(0, html.indexOf("prod-pdf"));
    expect(open).toContain(`>${doc.sections.length}</span>`);
    expect(open).toContain("chapters");
    expect(open).toContain(`${lines} lines`);
    expect(open).toContain("open-sheet-fig");
  });

  /**
   * A checklist item is a phrase beside a box. The block renderer wraps a
   * phrase in a `<p>` — a paragraph's margins and a paragraph's line box next
   * to a 13px control — which is why the chapter close has always rendered
   * its items inline and why this page should not have been the odd one out.
   */
  it("renders its ticks inline, with no paragraph inside the label", async () => {
    const html = await render();
    expect(html).toContain('class="tick-text"');
    expect(html).not.toContain('class="tick-text"><p>');
    const ticks = html.slice(html.indexOf('class="ticks"'));
    expect(ticks.slice(0, ticks.indexOf("</ul>"))).not.toContain("<p>");
  });
});

describe("the downloads list", () => {
  it("offers the site page on the five rows that have one, and no others", async () => {
    const { default: DownloadsPage } = await import(
      "@/app/(public)/[course]/downloads/page"
    );
    const html = renderToStaticMarkup(
      await DownloadsPage({ params: Promise.resolve({ course: "mpre" }) }),
    );
    const read = html.match(/class="drow-read"><a class="tap" href="([^"]+)"/g) ?? [];
    expect(read).toHaveLength(5);
    expect(html).toContain('href="/mpre/rule-index">Read on the site');
    // The book and the question sets are downloads and nothing else.
    expect(html).not.toContain('href="/mpre/book"');
    // Every row still offers its PDF.
    expect(html.match(/href="\/files\/mpre\//g)).toHaveLength(10);
  });
});

/* ── the five mastheads ────────────────────────────────────────────────── */

/**
 * Each product opens on its own content, and the page's title leads it: a
 * number bigger than the title used to come first on three of them (December
 * audit, report 07, item 12).
 *
 * The five real page modules are rendered here — not the opening components
 * on their own — because what is under test is the wiring as well as the
 * markup: a page that stops passing its opening falls back to the frame's
 * `sec-h1` and would pass a test of the components alone.
 */
describe("the five products do not open the same way", () => {
  const PAGES = [
    { name: "strategy", h1: "sec-h1", fig: null },
    { name: "schedules", h1: "open-h1", fig: "open-plans-fig" },
    { name: "one-sheet", h1: "open-h1", fig: "open-one-fig" },
    { name: "review-sheet", h1: "open-h1", fig: "open-sheet-fig" },
    { name: "rule-index", h1: "open-index-h1", fig: "open-index-fig" },
  ] as const;

  async function render(name: string): Promise<string> {
    const { default: Page } = await import(`@/app/(study)/[course]/${name}/page`);
    return renderToStaticMarkup(
      await Page({ params: Promise.resolve({ course: "mpre" }) }),
    );
  }

  it("prints one H1 on each, before any figure", async () => {
    for (const page of PAGES) {
      const html = await render(page.name);
      const h1 = /<h1[^>]*class="([^"]*)"/.exec(html);
      expect(h1, `${page.name} prints an H1 with a class`).not.toBe(null);
      expect(h1![1]).toBe(page.h1);
      expect(html.match(/<h1/g)).toHaveLength(1);
      if (page.fig)
        expect(html.indexOf("<h1"), `${page.name}'s title leads`).toBeLessThan(html.indexOf(page.fig));
    }
  });

  /** The size of `font-size` in the first rule of products.css for a class. */
  it("sets the three titles at Chapters' size, and their figures smaller", () => {
    const css = readFileSync("src/app/styles/products.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const size = (sel: string) =>
      Number(new RegExp(`(?:^|\\n)\\${sel} \\{[^}]*?font-size: (\\d+)px`).exec(css)?.[1]);
    expect(size(".open-h1")).toBe(42);
    for (const fig of [".open-sheet-fig", ".open-plans-fig", ".open-one-fig"])
      expect(size(fig), fig).toBeLessThan(42);
  });

  it("opens four of the five on a figure, and no two on the same one", async () => {
    const figures: string[] = [];
    for (const page of PAGES) {
      const html = await render(page.name);
      const open = html.slice(0, html.indexOf("prod-pdf"));
      if (page.fig === null) {
        // The strategy is the essay and opens on its sentence, not a number.
        expect(open).not.toMatch(/class="open-/);
        continue;
      }
      expect(open, `${page.name} opens on its figure`).toContain(page.fig);
      figures.push(page.fig);
    }
    expect(new Set(figures).size).toBe(4);
  });

  /** Every figure is read off the file or off FACTS. None is typed. */
  it("prints figures that are counted, not written down", async () => {
    const sheet = await render("review-sheet");
    const doc = getProductDoc("mpre", "review-sheet");
    const lines = doc.sections.reduce((n, s) => n + s.items.length, 0);
    expect(sheet).toContain(`<span class="open-sheet-fig">${doc.sections.length}</span>`);
    expect(sheet).toContain(`${lines} lines`);

    const index = await render("rule-index");
    expect(index).toContain(`<p class="open-index-fig">${ruleCount(
      getProductDoc("mpre", "rule-index"),
    )}`);

    const one = await render("one-sheet");
    const oneDoc = getProductDoc("mpre", "one-sheet");
    expect(one).toContain(
      `<span class="open-one-fig">${leadRuleCount(oneDoc.lead)}</span>`,
    );
  });
});

/**
 * The contents rail, on the page with the longest entries.
 *
 * The review sheet's rail lists 24 chapter titles in a column about 250px
 * wide, and every one of them was clipped mid-word: the separator binding
 * wrapped the whole of "Chapter 1 · Getting in, getting policed, snitching"
 * in a `nowrap` span, so a forty-character title sat on one unbreakable line
 * in a box a third of its length. The one-sheet was fine only because its own
 * tails are "4–10%".
 *
 * A PAIR is glued with non-breaking spaces around the dot and nothing else,
 * so the separator still cannot touch a line edge and the title still wraps
 * at its own spaces. This is the test that keeps the two apart.
 */
describe("the contents rail wraps", () => {
  async function rail(name: string): Promise<string> {
    const { default: Page } = await import(`@/app/(study)/[course]/${name}/page`);
    const html = renderToStaticMarkup(
      await Page({ params: Promise.resolve({ course: "mpre" }) }),
    );
    return html.slice(html.indexOf('class="prod-rail"'));
  }

  it("holds no rail entry's full text on one line", async () => {
    for (const name of ["review-sheet", "one-sheet", "schedules", "strategy"]) {
      const html = await rail(name);
      // `.nodot` is the run binding; a rail entry is a pair and must not
      // carry it. Nor may an entry reach for `nowrap` any other way.
      expect(html, `${name}'s rail`).not.toContain("nodot");
      expect(html, `${name}'s rail`).not.toContain("white-space");
      expect(html, `${name}'s rail`).not.toContain("whitespace-nowrap");
    }
  });

  it("still prints the review sheet's 24 entries whole", async () => {
    const html = await rail("review-sheet");
    const doc = getProductDoc("mpre", "review-sheet");
    expect(html.match(/<li>/g)).toHaveLength(doc.sections.length);
    // The longest title, every word of it, and the separator glued at both
    // ends so it can open no line and end none.
    const longest = doc.sections
      .map((sec) => sec.text)
      .sort((a, b) => b.length - a.length)[0];
    const [head, ...rest] = longest.split(" \u00b7 ");
    expect(html).toContain(head);
    expect(html).toContain(rest.join(" \u00b7 "));
    expect(html).toMatch(
      new RegExp(`${head}\\u00a0<span[^>]*>\u00b7</span>\\u00a0`),
    );
  });

  /** The one-sheet's weights are the tail, and they still hold together. */
  it("keeps the one-sheet's weight with the subject it belongs to", async () => {
    const html = await rail("one-sheet");
    expect(html).toMatch(/Conflicts of Interest\u00a0<span[^>]*>\u00b7<\/span>\u00a012–18%/);
  });
});

describe("SheetOpening", () => {
  const html = renderToStaticMarkup(
    <SheetOpening title="Review sheet" chapters={24} lines={164} />,
  );

  it("leads on the title, with the quantity under it", () => {
    expect(html.indexOf("open-h1")).toBeLessThan(html.indexOf("open-sheet-fig"));
    expect(html).toContain(">24</span>");
    expect(html).toContain("164 lines");
    expect(html).toContain('<h1 class="open-h1">Review sheet</h1>');
  });

  /**
   * The separator is glued with a non-breaking space on EACH side — see
   * `DotRun.tsx` — so it can neither open a line nor end one, and nothing
   * around it is held on one line.
   */
  it("glues the separator to the word on either side of it", () => {
    expect(html).toMatch(/chapters <span[^>]*>·<\/span> 164 lines/);
    // And nothing in the pair is `nowrap`: a pair is not a run.
    const open = html.slice(html.indexOf("open-sheet"));
    expect(open).not.toContain("nodot");
  });
});

describe("IndexOpening", () => {
  const doc = getProductDoc("mpre", "rule-index");
  const html = renderToStaticMarkup(<IndexOpening title="Rule index" doc={doc} />);

  it("names the page beside its own count", () => {
    expect(html).toContain('<h1 class="open-index-h1">Rule index</h1>');
    expect(html).toContain(`<p class="open-index-fig">${ruleCount(doc)}`);
    expect(html).toContain("2 codes");
  });

  /**
   * The instrument, promoted. The run of a hundred numbers is the only reason
   * to open this page rather than the PDF, and it was under the title, the
   * PDF line and the contents.
   */
  it("puts the whole run of numbers in the masthead, above the PDF line", () => {
    expect(html).toContain('aria-label="Jump to a rule"');
    expect(html.match(/class="ri-jump-row"/g)).toHaveLength(2);
    expect(html).toContain('<a href="#rule-1-6">1.6</a>');
    expect(html).toContain('href="#cjc-rule-2-11"');
    // Still a line of numbers and not a cloud of chips: no list in it.
    const jump = html.slice(html.indexOf("ri-jump"));
    expect(jump).not.toContain("<ul");
    expect(jump).not.toContain("<ol");
  });

  /**
   * The dot travels with the number BEFORE it. One fewer dot than numbers per
   * code — 56 + 39 rules, 55 + 38 dots — and every dot sits INSIDE the span
   * that closes on it, so a wrapped line can never open with one.
   */
  it("binds each dot to the number it follows, and prints one fewer", () => {
    expect(html.match(/ri-jump-dot/g)).toHaveLength(93);
    expect(html).toContain(
      '<span class="nodot ri-jump-n"><a href="#rule-1-6">1.6</a>' +
        '<span class="ri-jump-dot" aria-hidden="true">·</span></span>',
    );
    // Never the other way round: no dot immediately opens an item.
    expect(html).not.toMatch(/ri-jump-n"><span class="ri-jump-dot"/);
  });

  it("prints no jump at all for a document with no rule lines", () => {
    const bare = { ...doc, sections: [] };
    const only = renderToStaticMarkup(<IndexOpening title="Rule index" doc={bare} />);
    expect(only).not.toContain("ri-jump");
    expect(only).toContain(">0<");
  });
});

describe("PlansOpening", () => {
  const columns = [
    { id: "7-day", name: "7-day plan", days: 7, hours: 51, href: "the-7-day-plan" },
    { id: "14-day", name: "14-day plan", days: 14, hours: 53, href: "the-14-day-plan" },
    { id: "1-month", name: "1-month plan", days: 30, hours: 56, href: "the-1-month-plan" },
  ];
  const html = renderToStaticMarkup(
    <PlansOpening title="Study schedules" columns={columns} />,
  );

  it("is three figures across three columns, each one a link to its table", () => {
    expect(html.match(/class="open-plans-col"/g)).toHaveLength(3);
    for (const [days, hours, href] of [
      [7, 51, "the-7-day-plan"],
      [14, 53, "the-14-day-plan"],
      [30, 56, "the-1-month-plan"],
    ] as const) {
      expect(html).toContain(`<span class="open-plans-fig">${days}</span>`);
      expect(html).toContain(`${hours} h`);
      expect(html).toContain(`href="#${href}"`);
    }
  });

  it("puts the title over the comparison, not under it", () => {
    expect(html.indexOf("open-h1")).toBeLessThan(html.indexOf("open-plans-cols"));
    expect(html).toContain('<h1 class="open-h1">Study schedules</h1>');
  });

  /** A page with no plan table to link to falls back to the frame's H1. */
  it("falls back to the plain title when there is nothing to compare", () => {
    expect(renderToStaticMarkup(<PlansOpening title="Study schedules" columns={[]} />)).toBe(
      '<h1 class="sec-h1">Study schedules</h1>',
    );
  });
});

describe("OneSheetOpening", () => {
  const band = { name: "Conflicts of Interest", low: 12, high: 18 };
  const html = renderToStaticMarkup(
    <OneSheetOpening title="The one-sheet" rules={28} band={band} />,
  );

  it("opens on its title, then the number the sheet claims for itself", () => {
    expect(html.indexOf("open-h1")).toBeLessThan(html.indexOf("open-one-fig"));
    expect(html).toContain('<span class="open-one-fig">28</span>');
    expect(html).toContain("rules that carry most of the marks on practice exams");
    expect(html).toContain('<h1 class="open-h1">The one-sheet</h1>');
  });

  /**
   * The one amber mark in any of the five openings, and it is a mark: a 1px
   * rule whose WIDTH is the heaviest subject's share of the exam, drawn from
   * the heading the file wrote.
   */
  it("draws the heaviest band to its own length, once", () => {
    expect(html).toContain('style="width:18%"');
    expect(html.match(/open-one-bar/g)).toHaveLength(1);
    expect(html).toContain("Conflicts of Interest");
    expect(html).toContain("12–18% of the exam");
  });

  it("falls back to the plain title when the lead claims no number", () => {
    expect(
      renderToStaticMarkup(
        <OneSheetOpening title="The one-sheet" rules={null} band={band} />,
      ),
    ).toBe('<h1 class="sec-h1">The one-sheet</h1>');
  });

  it("prints the figure with no bar when no heading carries a weight", () => {
    const none = renderToStaticMarkup(
      <OneSheetOpening title="The one-sheet" rules={28} band={null} />,
    );
    expect(none).toContain("open-one-fig");
    expect(none).not.toContain("open-one-bar");
  });
});
