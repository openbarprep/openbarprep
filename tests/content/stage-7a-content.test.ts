/**
 * Stage 7 part 1's content: the two side-by-side tables, the two Rule 1.0
 * definition sections, the pointers to the tables, and the compare cards.
 * Read through the loaders (compiled content when it is there, sources when
 * it is not) so the check holds on both paths.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getChapter, getProductMd, getScreen } from "@/lib/content/loaders";
import { getCards } from "@/lib/content/practice";

const screen = (no: number, id: string) => {
  const found = getScreen("mpre", no, id);
  if (!found) throw new Error(`no screen ${id}`);
  return found.screen;
};

/** Rows and columns of the first table on a screen, from its markdown. */
function table(no: number, id: string) {
  const block = screen(no, id).blocks.find((b) => b.kind === "table");
  if (!block) throw new Error(`no table on ${id}`);
  const lines = block.md.split("\n").filter((l) => l.startsWith("|"));
  const cells = (l: string) => l.split("|").slice(1, -1).map((c) => c.trim());
  return { header: cells(lines[0]), rows: lines.slice(2).map(cells) };
}

describe("the may-or-must table (7.3.3)", () => {
  it("is the last section of chapter 7, before the close", () => {
    const ids = getChapter("mpre", 7)!.screens.map((s) => s.id);
    expect(ids.slice(-2)).toEqual(["7.3.3", "7.checklist"]);
    expect(screen(7, "7.3.3").title).toBe("May or must? Disclosing and acting, side by side");
  });

  it("has fourteen rows in at most five columns", () => {
    const t = table(7, "7.3.3");
    expect(t.header).toHaveLength(5);
    expect(t.rows).toHaveLength(14);
    for (const row of t.rows) expect(row).toHaveLength(5);
  });

  it("carries the checker's fixes", () => {
    const md = screen(7, "7.3.3").blocks.map((b) => b.md).join("\n");
    expect(md).toContain("controlling jurisdiction"); // 3.3(a)(2), the rule's words
    expect(md).toContain("decision-making limitations"); // Rule 1.14 as amended
    expect(md).toContain("material evidence"); // 3.3(a)(3)
    expect(md).toContain("new, credible and material evidence"); // 3.8(g)
    expect(md).not.toContain("Comment [8]"); // the unconfirmed 1.14 comment number is not cited
    expect(md).not.toContain("Comment [18]");
  });

  it("carries the second checker's fixes (fix round 1)", () => {
    const rows = table(7, "7.3.3").rows;
    const row = (rule: string) => rows.find((r) => r[0] === rule)!.join(" | ");
    // Rule 1.14: both texts. The new one may be tested from the March 2027 exam on.
    expect(row("1.14(b), (c)")).toContain("the client has decision-making limitations");
    expect(row("1.14(b), (c)")).toContain("diminished capacity");
    expect(row("1.14(b), (c)")).toContain("impliedly authorized under Rule 1.6(a)");
    expect(row("1.14(b), (c)")).toContain("March 2027");
    expect(row("3.3(a)(3), (b)")).toContain("intends to engage, is engaging or has engaged");
    expect(row("1.6(b)(1) to (7)")).toContain("substantial financial or property injury");
    expect(row("1.13(b)")).toContain("refuses to act");
    expect(row("1.13(b)")).toContain("in a matter related to the representation");
    expect(row("8.3(a), (b)")).toContain("the judge's fitness for office");
    expect(row("8.3(a), (b)")).toContain("appropriate professional authority");
    expect(row("CJC 2.15")).toContain("a substantial likelihood that another judge or a lawyer committed a violation");
  });

  it("carries the third checker's fixes (fix round 2)", () => {
    const rows = table(7, "7.3.3").rows;
    const row = (rule: string) => rows.find((r) => r[0] === rule)!.join(" | ");
    // Rule 1.6(b)(2): the crime or fraud itself must be reasonably certain to cause the injury.
    expect(row("1.6(b)(1) to (7)")).toContain(
      "prevent a client crime or fraud reasonably certain to cause substantial financial or property injury, or prevent, mitigate or rectify that injury, where the client used the lawyer's services",
    );
    // CJC 2.15(A) and (B): honesty, trustworthiness, or fitness.
    expect(row("CJC 2.15")).toContain("a substantial question as to honesty, trustworthiness, or fitness");
    // Card ch07-k31 says what the 8.3 row says: Rule 8.3(a)'s own words.
    const card = getCards("mpre").find((c) => c.id === "ch07-k31")!;
    expect(card.back).toContain("the appropriate professional authority (Rule 8.3(a))");
  });

  it("carries the fourth checker's fixes (fix round 3)", () => {
    // Card ch07-k31's front: Rule 8.3(a)'s "honesty, trustworthiness or fitness".
    const card = getCards("mpre").find((c) => c.id === "ch07-k31")!;
    expect(card.front).toContain("a substantial question as to honesty, trustworthiness or fitness");
    // Rule 1.13(b): "a violation of law that reasonably might be imputed to the organization".
    const row = table(7, "7.3.3").rows.find((r) => r[0] === "1.13(b)")!.join(" | ");
    expect(row).toContain("a violation of law that reasonably might be imputed to the organization");
    expect(row).not.toContain("a law imputable to it");
  });
});

describe("the fee-sharing table (5.1.4)", () => {
  it("follows the Rule 1.5(e) section, as the last section of the money talk", () => {
    const ch = getChapter("mpre", 5)!;
    const group = ch.groups.find((g) => g.screenIds.includes("5.1.4"))!;
    expect(group.screenIds).toEqual(["5.1.1", "5.1.2", "5.1.3", "5.1.4"]);
    expect(screen(5, "5.1.4").title).toBe(
      "Who may share a fee, and who may be paid for a referral, side by side",
    );
  });

  it("has twelve rows in four columns, and no referral money", () => {
    const t = table(5, "5.1.4");
    expect(t.header).toEqual(["Who gets the money", "Allowed?", "Conditions", "Source"]);
    expect(t.rows).toHaveLength(12);
    const swap = t.rows.find((r) => r[0].includes("reciprocal referral"))!;
    expect(swap[1]).toContain("No money changes hands");
    // The "never a percentage of a specific fee" line stays out: unconfirmed.
    expect(t.rows.find((r) => r[0] === "Nonlawyer employees")![2]).not.toContain("percentage");
    // Rule 1.5 Comment [8]'s own reach, not the old Model Code's separation-agreement wording.
    const left = t.rows.find((r) => r[0].startsWith("A lawyer who has left the firm"))!;
    expect(left[2]).toBe(
      "Rule 1.5(e) does not prohibit or regulate dividing fees received later for work done while the lawyers were in the same firm",
    );
    expect(left[3]).toBe("Rule 1.5(e) and its comment");
    expect(swap[2]).toContain("Comment [8]: except as provided in Rule 1.5(e),");
  });
});

describe("the Rule 1.0 definition sections", () => {
  it("quote the definitions exactly, each as the last section of its group", () => {
    const writing = screen(4, "4.2.5");
    expect(writing.title).toBe('What counts as a "writing," and what counts as "signed" (Rule 1.0(n), (b))');
    const w = writing.blocks.map((b) => b.md).join("\n");
    expect(w).toContain("denotes a tangible or electronic record of a communication or representation");
    expect(w).toContain("denotes informed consent that is given in writing by the person");
    expect(getChapter("mpre", 4)!.groups.find((g) => g.screenIds.includes("4.2.5"))!.screenIds.at(-1)).toBe("4.2.5");

    const knows = screen(1, "1.1.3");
    expect(knows.title).toContain("the ladder (Rule 1.0(f), (h), (i), (j))");
    const k = knows.blocks.map((b) => b.md).join("\n");
    expect(k).toContain("denotes actual knowledge of the fact in question");
    expect(k).toContain("the circumstances are such that the belief is reasonable");
    expect(k).toContain("would ascertain the matter in question");
    expect(k).toContain("denotes the conduct of a reasonably prudent and competent lawyer");
    expect(getChapter("mpre", 1)!.groups.find((g) => g.screenIds.includes("1.1.3"))!.screenIds.at(-1)).toBe("1.1.3");
  });
});

describe("the pointers", () => {
  it("send the reader to the tables in the book's cross-reference form", () => {
    expect(getProductMd("mpre", "strategy")).toContain("(Chapter 7, section 7.3.3)");
    const ch3 = screen(3, "3.1").blocks.map((b) => b.md).join("\n");
    expect(ch3).toContain("recipient by recipient (Chapter 5, section 5.1.4)");
    const ch21 = screen(21, "21.2.2").blocks.map((b) => b.md).join("\n");
    expect(ch21).toContain("(Chapter 5, section 5.1.4)");
  });
});

describe("the compare cards", () => {
  const cards = getCards("mpre");

  it("exist, point at the new sections, and end with the section they teach", () => {
    const seven = cards.filter((c) => c.section === "7.3.3");
    const five = cards.filter((c) => c.section === "5.1.4");
    expect(seven.map((c) => c.id)).toEqual(["ch07-k28", "ch07-k29", "ch07-k30", "ch07-k31", "ch07-k32", "ch07-k33"]);
    expect(five.map((c) => c.id)).toEqual(["ch05-k21", "ch05-k22", "ch05-k23", "ch05-k24", "ch05-k25"]);
    for (const c of seven) {
      expect(c.front.startsWith("May or must?")).toBe(true);
      expect(c.back.trim().endsWith("(Chapter 7, section 7.3.3)")).toBe(true);
    }
    for (const c of five) {
      expect(c.front.startsWith("Allowed or not?")).toBe(true);
      expect(c.back.trim().endsWith("(Chapter 5, section 5.1.4)")).toBe(true);
    }
  });

  it("teach Rule 1.14 in both texts, the new one first", () => {
    const k33 = cards.find((c) => c.id === "ch07-k33")!;
    expect(k33.front).toContain("decision-making limitations");
    expect(k33.back).toContain("diminished capacity");
  });

  it("make the deck 342 cards, which is the number every count prints", () => {
    expect(cards).toHaveLength(342);
    const facts = JSON.parse(readFileSync(join("courses/mpre/products", "FACTS.json"), "utf8"));
    const deck = JSON.stringify(facts);
    expect(deck).toContain("342 cards");
    expect(deck).not.toContain("331 cards");
  });
});
