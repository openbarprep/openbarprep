import { describe, it, expect } from "vitest";
import { slugify } from "@/lib/content/slug";

describe("slugify", () => {
  it("lowercases and joins words with hyphens", () => {
    expect(slugify("The exam, as it is scored and paced")).toBe(
      "the-exam-as-it-is-scored-and-paced",
    );
    expect(slugify("The 7-day plan")).toBe("the-7-day-plan");
  });

  it("turns a rule number into the id the rule index links to", () => {
    expect(slugify("Rule 1.6")).toBe("rule-1-6");
    expect(slugify("CJC Rule 2.11")).toBe("cjc-rule-2-11");
  });

  /** An apostrophe closes the word it sits in; every other mark opens one. */
  it("drops apostrophes and collapses the rest", () => {
    expect(slugify("Who's the client; running the matter")).toBe(
      "whos-the-client-running-the-matter",
    );
    expect(slugify("Conflicts of Interest · 12–18%")).toBe(
      "conflicts-of-interest-12-18",
    );
  });

  it("never starts, ends or doubles a hyphen, and is empty for nothing", () => {
    expect(slugify("  — Hello —  ")).toBe("hello");
    expect(slugify("···")).toBe("");
  });
});
