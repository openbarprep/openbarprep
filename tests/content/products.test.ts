/**
 * The five products that are now pages as well as PDFs.
 *
 * Everything here reads the real `courses/mpre/products/` files: the point of
 * the module is that the pages print what the PDFs print, so a fixture would
 * be testing the fixture.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { clearContentCache, getProductMd, PRODUCT_FILES } from "@/lib/content/loaders";
import {
  PAGE_PRODUCTS,
  PRODUCT_PDF,
  PRODUCT_TIME,
  getProductDoc,
  getProductToc,
  isPageProduct,
  leadRuleCount,
  planIdForHeading,
  productHref,
  productPdf,
  ruleCount,
  subjectBand,
  ruleLines,
  splitTable,
} from "@/lib/content/products";

beforeEach(() => clearContentCache());

describe("getProductMd on the page products", () => {
  /**
   * The letter and the how-to lose their H1 — they are printed under a
   * heading the page already wrote. These five keep theirs: the page takes
   * its title from it, and the contents are parsed out of the same text.
   */
  it("returns the file whole, H1 and all", () => {
    expect(getProductMd("mpre", "strategy").startsWith("# Exam strategy")).toBe(true);
    expect(getProductMd("mpre", "schedules").startsWith("# Study schedules")).toBe(true);
    expect(getProductMd("mpre", "one-sheet").startsWith("# The one-sheet")).toBe(true);
    expect(getProductMd("mpre", "rule-index").startsWith("# Rule index")).toBe(true);
    expect(
      getProductMd("mpre", "review-sheet").startsWith("# Review sheet"),
    ).toBe(true);
  });

  it("addresses the review sheet by prefix, with no title in the name", () => {
    // Its file is an export of chapter 27 named after that chapter's TITLE,
    // and a title is a sentence somebody edits. The entry is the prefix and
    // nothing else, so there is no sentence here to go stale.
    expect(PRODUCT_FILES["review-sheet"]).toBe("27-");
    expect(PRODUCT_FILES["review-sheet"]).not.toMatch(/\.md$/);
    // And it still resolves: the page has its heading, off the folder.
    expect(getProductMd("mpre", "review-sheet").startsWith("# Review sheet")).toBe(
      true,
    );
  });

  it("keeps the literal where the name is a name", () => {
    expect(PRODUCT_FILES["rule-index"]).toBe("29-rule-index.md");
    expect(getProductMd("mpre", "rule-index").startsWith("# Rule index")).toBe(true);
  });

  it("is empty for a course with no products", () => {
    expect(getProductMd("nope", "strategy")).toBe("");
  });
});

describe("getProductToc", () => {
  it("lists the strategy's six sections in order", () => {
    const toc = getProductToc("mpre", "strategy");
    expect(toc).toHaveLength(6);
    expect(toc[0]).toEqual({
      id: "the-exam-as-it-is-scored-and-paced",
      text: "The exam, as it is scored and paced",
    });
    expect(toc.map((t) => t.text)).toEqual([
      "The exam, as it is scored and paced",
      "The call decoder",
      "The five steps",
      "The eleven wrong answers",
      "Timing and triage",
      "The final two days",
    ]);
  });

  it("gives the rule index its two codes", () => {
    const toc = getProductToc("mpre", "rule-index");
    expect(toc).toHaveLength(2);
    expect(toc.map((t) => t.text)).toEqual([
      "Rules of Professional Conduct",
      "Code of Judicial Conduct",
    ]);
  });

  /**
   * The schedules write their sections as H1s, not H2s, so the level the
   * contents are cut at is the shallowest one the body uses — not the number
   * 2. The three plan tables have to be on the list or the rail is useless.
   *
   * "How to use these plans" is written above the first plan and a level
   * below them, which makes it lead matter rather than a section — and the
   * one heading on the page a reader most wants to reach. It leads the list.
   */
  it("cuts the schedules at their own level, the lead's heading first", () => {
    const toc = getProductToc("mpre", "schedules");
    expect(toc.map((t) => t.text)).toEqual([
      "How to use these plans",
      "The reading order",
      "The practice bank rounds",
      "The 7-day plan",
      "The 14-day plan",
      "The 1-month plan",
      "The final two days",
    ]);
    expect(toc[0].id).toBe("how-to-use-these-plans");
  });

  it("leaves the four files whose leads carry no heading at their sections", () => {
    // Which is the point of the line above: nothing else on the site grew a
    // contents entry for this.
    expect(getProductToc("mpre", "strategy")).toHaveLength(6);
    expect(getProductToc("mpre", "rule-index")).toHaveLength(2);
    expect(getProductToc("mpre", "one-sheet")).toHaveLength(13);
  });

  it("gives the review sheet one entry per chapter checklist", () => {
    const toc = getProductToc("mpre", "review-sheet");
    expect(toc).toHaveLength(24);
    expect(toc[0].text).toBe("Chapter 1 · Admission, discipline, and reporting");
    expect(toc[0].id).toBe("chapter-1-admission-discipline-and-reporting");
  });

  it("is empty for a course with no products", () => {
    expect(getProductToc("nope", "strategy")).toEqual([]);
  });
});

describe("getProductDoc", () => {
  it("takes the title off the top and leaves the rest as sections", () => {
    const doc = getProductDoc("mpre", "strategy");
    expect(doc.title).toBe("Exam strategy");
    expect(doc.lead).toContain("Read this once in week one");
    expect(doc.lead).not.toContain("# Exam strategy");
    expect(doc.sections).toHaveLength(6);
    // The H3s inside a section stay inside it.
    expect(doc.sections[2].md).toContain("### The five steps on one question");
    expect(doc.sections[2].md).not.toContain("## The eleven wrong answers");
  });

  it("shifts a body written at H1 down so its sections print as H2", () => {
    expect(getProductDoc("mpre", "schedules").shift).toBe(1);
    expect(getProductDoc("mpre", "strategy").shift).toBe(0);
  });

  it("keeps the review sheet's bullets as the checklist items", () => {
    const doc = getProductDoc("mpre", "review-sheet");
    expect(doc.sections).toHaveLength(24);
    const one = doc.sections[0];
    expect(one.items).toHaveLength(7);
    expect(one.items[0]).toBe(
      "Concealment on the bar application is its own basis for denial, even if the concealed act would not itself have been disqualifying.",
    );
    // Every chapter has something to tick.
    expect(doc.sections.every((s) => s.items.length > 0)).toBe(true);
  });
});

describe("the product's own facts", () => {
  it("points a page at its own URL", () => {
    expect(productHref("mpre", "strategy")).toBe("/mpre/strategy");
    expect(productHref("mbe", "rule-index")).toBe("/mbe/rule-index");
  });

  it("knows which URLs are product pages", () => {
    expect(PAGE_PRODUCTS).toEqual([
      "strategy",
      "schedules",
      "exam-dates",
      "one-sheet",
      "review-sheet",
      "rule-index",
    ]);
    expect(isPageProduct("one-sheet")).toBe(true);
    expect(isPageProduct("chapters")).toBe(false);
  });

  it("names each product's PDF out of FACTS rather than a second list", () => {
    expect(PRODUCT_PDF).toEqual({
      "one-sheet": 6,
      strategy: 7,
      schedules: 8,
      "review-sheet": 9,
      "rule-index": 10,
    });
    // The href and the name are ours; the byte count is whatever the last
    // sync measured, so this pins that a number came back and not which one.
    // A rebuilt PDF must not fail a test about where its page points.
    expect(productPdf("mpre", "strategy")).toMatchObject({
      href: "/files/mpre/07-EXAM-STRATEGY.pdf",
      name: "exam strategy",
    });
    expect(typeof productPdf("mpre", "strategy")?.bytes).toBe("number");
    expect(productPdf("mpre", "rule-index")?.href).toBe(
      "/files/mpre/10-RULE-INDEX.pdf",
    );
  });

  it("times the label line the way the schedules time the product", () => {
    expect(PRODUCT_TIME).toEqual({
      strategy: "25 min",
      schedules: "lookup",
      "exam-dates": "lookup",
      "one-sheet": "20 min",
      "review-sheet": "10 min a half",
      "rule-index": "lookup",
    });
  });

  it("offers no PDF for the exam dates, which are a page only", () => {
    expect(productPdf("mpre", "exam-dates")).toBe(null);
  });

  it("is null for a course with no products", () => {
    expect(productPdf("nope", "strategy")).toBe(null);
  });
});

describe("ruleLines", () => {
  const doc = getProductDoc("mpre", "rule-index");

  it("gives every rule of a code an id and a number", () => {
    const lines = ruleLines(doc.sections[0].md);
    expect(lines).toHaveLength(56);
    expect(lines[0]).toEqual({
      id: "rule-1-0",
      label: "Rule 1.0",
      no: "1.0",
      // Stage 7 part 1 gave Rule 1.0 two sections of its own (the "knows"
      // ladder in chapter 1 and the writing/signed definitions in chapter 4),
      // so the bold pointer is now theirs and the old editorial pair
      // (4.2.3, 9.1) moves to the "also" list.
      rest: "Terminology — **1.1.3, 4.2.5**; also 1.1.2, 4.2.3, 4.2.4, 8.1.1, 8.3.1, 9.1, 21.1.2",
      md: "**Rule 1.0** Terminology — **1.1.3, 4.2.5**; also 1.1.2, 4.2.3, 4.2.4, 8.1.1, 8.3.1, 9.1, 21.1.2",
    });
    const sixteen = lines.find((l) => l.no === "1.6")!;
    expect(sixteen.id).toBe("rule-1-6");
  });

  /**
   * The register prints the number in one column and `rest` in the other, so
   * `rest` has to be the whole line MINUS the number and nothing else — the
   * screen has no way to notice a word that fell off the front of it.
   */
  it("cuts the line into the number and everything after it, losing nothing", () => {
    for (const line of ruleLines(doc.sections[0].md)) {
      expect(line.md).toBe(`**${line.label}** ${line.rest}`);
      expect(line.rest).not.toMatch(/^\*\*/);
    }
  });

  it("keeps the judicial code's own prefix in the id and drops it from the number", () => {
    const lines = ruleLines(doc.sections[1].md);
    expect(lines[0]).toMatchObject({ id: "cjc-rule-1-1", label: "CJC Rule 1.1", no: "1.1" });
    expect(lines.every((l) => l.id.startsWith("cjc-rule-"))).toBe(true);
    // No id is used twice across the two codes — they are page anchors.
    const all = [...ruleLines(doc.sections[0].md), ...lines].map((l) => l.id);
    expect(new Set(all).size).toBe(all.length);
  });

  it("ignores a line that does not open with a bold rule number", () => {
    expect(ruleLines("- plain bullet\n\nsome prose")).toEqual([]);
  });
});

describe("splitTable", () => {
  it("cuts a section into the prose before the table, the table, and the prose after", () => {
    const md = "Lead in.\n\n| Day | Read |\n|---|---|\n| 1 | Ch 1 |\n| 2 | — |\n\nTail.";
    const { before, table, after } = splitTable(md);
    expect(before.trim()).toBe("Lead in.");
    expect(after.trim()).toBe("Tail.");
    expect(table).toEqual({
      head: ["Day", "Read"],
      rows: [
        ["1", "Ch 1"],
        ["2", "—"],
      ],
    });
  });

  it("finds the five columns of a real plan table", () => {
    const seven = getProductDoc("mpre", "schedules").sections.find(
      (s) => s.text === "The 7-day plan",
    )!;
    const { table } = splitTable(seven.md);
    expect(table!.head).toEqual(["Day", "Read", "Questions", "Recall", "Time"]);
    expect(table!.rows).toHaveLength(7);
    expect(table!.rows[0][0]).toBe("1");
    expect(table!.rows[6][4]).toBe("376 min");
  });

  it("is a table of nothing when the section has none", () => {
    const { before, table } = splitTable("Just prose.");
    expect(table).toBe(null);
    expect(before).toBe("Just prose.");
  });
});

/**
 * The match is derived, not written down.
 *
 * It used to be `7-day|14-day|1-month` in a regular expression: the three
 * English headings of the course, inside the renderer. A plan renamed in the
 * course file would have shown its reader no "Your plan" tag on the schedules
 * page, with nothing failing to say so. So the second half of these cases uses
 * plan names that do not exist, which is the only way to prove the first half
 * is not a coincidence.
 */
describe("planIdForHeading", () => {
  const mpre = [
    { id: "7-day", name: "7-day plan" },
    { id: "14-day", name: "14-day plan" },
    { id: "1-month", name: "1-month plan" },
    { id: "self-paced", name: "Self-paced" },
  ];

  it("names the plan a table belongs to, and nothing else", () => {
    expect(planIdForHeading("The 7-day plan", mpre)).toBe("7-day");
    expect(planIdForHeading("The 14-day plan", mpre)).toBe("14-day");
    expect(planIdForHeading("The 1-month plan", mpre)).toBe("1-month");
    expect(planIdForHeading("The reading order", mpre)).toBe(null);
    expect(planIdForHeading("The final two days", mpre)).toBe(null);
  });

  it("matches made-up plan names just as well", () => {
    const other = [
      { id: "6-week", name: "6-week plan" },
      { id: "cram", name: "The weekend cram" },
    ];
    expect(planIdForHeading("The 6-week plan", other)).toBe("6-week");
    // The name already carries the article; the heading may repeat it or not.
    expect(planIdForHeading("The weekend cram", other)).toBe("cram");
    expect(planIdForHeading("Weekend cram", other)).toBe("cram");
    // And the real plans' headings mean nothing here.
    expect(planIdForHeading("The 7-day plan", other)).toBe(null);
  });

  it("matches the id as well as the name, and ignores case and spacing", () => {
    expect(planIdForHeading("  the   7-DAY PLAN  ", mpre)).toBe("7-day");
    expect(planIdForHeading("The 7-day", mpre)).toBe("7-day");
    expect(planIdForHeading("Self-paced", mpre)).toBe("self-paced");
  });

  it("names nothing at all when the course has no plans", () => {
    expect(planIdForHeading("The 7-day plan", [])).toBe(null);
    expect(planIdForHeading("", mpre)).toBe(null);
  });
});

/* ── what each product opens on ────────────────────────────────────────── */

describe("subjectBand", () => {
  it("reads the subject and its weight off a one-sheet heading", () => {
    expect(subjectBand("Conflicts of Interest · 12–18%")).toEqual({
      name: "Conflicts of Interest",
      low: 12,
      high: 18,
    });
    // The file writes an en dash; a hyphen is the same range.
    expect(subjectBand("Judicial Conduct · 2-8%")).toEqual({
      name: "Judicial Conduct",
      low: 2,
      high: 8,
    });
  });

  it("is nothing for a heading with no weight on it", () => {
    expect(subjectBand("The eight things to say back")).toBe(null);
    expect(subjectBand("Rules of Professional Conduct")).toBe(null);
  });

  /**
   * The one-sheet's masthead draws the FIRST section's band as a rule, on the
   * strength of the file being written in exam weight order. If it ever stops
   * being, the page draws the wrong subject as the heaviest one — so the
   * order is what is under test, not the arithmetic.
   */
  it("finds a band on the one-sheet's first section, and it is the heaviest", () => {
    const bands = getProductDoc("mpre", "one-sheet")
      .sections.map((s) => subjectBand(s.text))
      .filter((b): b is NonNullable<typeof b> => b !== null);
    expect(bands.length).toBeGreaterThan(8);
    const top = Math.max(...bands.map((b) => b.high));
    expect(bands[0].high).toBe(top);
  });
});

describe("leadRuleCount", () => {
  /**
   * The figure the one-sheet opens on. The file's own sentence is the source,
   * so this fails the day the sheet is rewritten to carry a different number
   * and nobody moves the page — which is the whole reason not to type it.
   */
  it("is 28, because that is what the one-sheet still says", () => {
    const doc = getProductDoc("mpre", "one-sheet");
    expect(doc.lead).toContain("the 28 rules that carry most of the marks on practice exams");
    expect(leadRuleCount(doc.lead)).toBe(28);
  });

  it("is nothing when the lead makes no such claim", () => {
    expect(leadRuleCount("Twelve subjects, in weight order.")).toBe(null);
    expect(leadRuleCount("")).toBe(null);
  });
});

describe("ruleCount", () => {
  it("counts every rule line across the index's codes", () => {
    const doc = getProductDoc("mpre", "rule-index");
    const bySection = doc.sections.reduce((n, s) => n + ruleLines(s.md).length, 0);
    expect(ruleCount(doc)).toBe(bySection);
    // The figure the page prints today. Counted, never typed: this is the
    // only place the number appears outside the file itself.
    expect(ruleCount(doc)).toBe(95);
  });

  it("is zero for a document with no rule lines in it", () => {
    expect(ruleCount({ ...getProductDoc("mpre", "strategy") })).toBe(0);
  });
});
