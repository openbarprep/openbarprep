import { describe, it, expect, beforeEach } from "vitest";
import { getKeyPoints, getScreen, clearContentCache } from "@/lib/content/loaders";
import type { Screen } from "@/lib/content/sections";

beforeEach(() => clearContentCache());

const screen = (course: string, no: number, id: string): Screen =>
  getScreen(course, no, id)!.screen;

describe("getKeyPoints on chapter 7 §7.1", () => {
  const kp = getKeyPoints(screen("mpre", 7, "7.1"));

  it("takes the three plain-English points", () => {
    expect(kp.plain).toEqual([
      "the client gives informed consent,",
      "disclosure is impliedly authorized to carry out the representation, or",
      "a Rule 1.6(b) exception applies.",
    ]);
  });

  it("takes the mnemonic words and their five items out of the rule box", () => {
    expect(kp.mnemonic).toEqual({
      word: "Body, money, lawyer, judge, move",
      items: [
        "Body: reasonably certain death or substantial bodily harm, (b)(1)",
        "Money: the client's crime or fraud that uses the lawyer's services, to prevent it or to repair the substantial financial harm, (b)(2) and (3)",
        "Lawyer: the lawyer's own legal ethics advice, (b)(4), and the lawyer's self-defense, (b)(5)",
        "Judge: a court order or other law, (b)(6)",
        "Move: detecting and resolving conflicts when a lawyer changes firms or firms combine, (b)(7), added in 2012",
      ],
    });
  });
});

describe("getKeyPoints across the book", () => {
  it("reads a one-line mnemonic whose items are separated by ·", () => {
    const kp = getKeyPoints(screen("mpre", 10, "10.1.1"));
    expect(kp.mnemonic).toEqual({
      word: "FAST",
      items: [
        "Fair and reasonable terms, fully disclosed in writing",
        "Advised in writing to seek independent counsel",
        "Space: a reasonable opportunity to seek it",
        "Terms and the lawyer's role, consented to in a writing the client signs",
      ],
    });
  });

  it("has no plain points where the screen carries no list at all", () => {
    // 7.2.1's Plain English is a paragraph with no list under it, and a rule
    // box is not a list block: the rail shows the mnemonic alone.
    const kp = getKeyPoints(screen("mpre", 7, "7.2.1"));
    expect(kp.plain).toEqual([]);
  });

  it("strips the list markers wherever points are found", () => {
    for (const id of ["7.1", "7.3.1"]) {
      const kp = getKeyPoints(screen("mpre", 7, id));
      expect(kp.plain.every((p) => !/^\s*(-|\d+\.)\s/.test(p))).toBe(true);
    }
  });

  it("strips the mnemonic word and dash lead-in from the first item (ch.8 §8.1.1 CLAW)", () => {
    const kp = getKeyPoints(screen("mpre", 8, "8.1.1"));
    expect(kp.mnemonic?.word).toBe("CLAW");
    expect(kp.mnemonic?.items[0]).toBe("Competent and diligent work for each client reasonably believed possible");
    expect(kp.mnemonic?.items[0]).not.toMatch(/^CLAW/);
  });

  it("strips the dash after a mnemonic whose words sit in its label (ch.5 §5.2.2)", () => {
    const kp = getKeyPoints(screen("mpre", 5, "5.2.2"));
    expect(kp.mnemonic?.word).toBe("Warn, wait, hand over, pay back");
    expect(kp.mnemonic?.items[0]).toBe("Give reasonable notice");
    expect(kp.mnemonic?.items[0]).not.toMatch(/^[—–-]/);
  });
});

describe("getKeyPoints on hand-built screens", () => {
  const make = (blocks: Screen["blocks"]): Screen => ({
    id: "1.1",
    title: "t",
    kind: "section",
    blocks,
  });

  it("prefers the list after the Plain English paragraph", () => {
    const kp = getKeyPoints(
      make([
        { kind: "list", md: "- first list\n- not the one" },
        { kind: "prose", md: "**Plain English.** A lawyer must:" },
        { kind: "list", md: "1. do this,\n2. and **that**." },
      ]),
    );
    expect(kp.plain).toEqual(["do this,", "and **that**."]);
  });

  it("searches forward past an intervening prose block for the Plain English list", () => {
    const kp = getKeyPoints(
      make([
        { kind: "list", md: "- decoy item" },
        { kind: "prose", md: "**Plain English.** A lawyer must:" },
        { kind: "prose", md: "An example clarifying the paragraph above." },
        { kind: "list", md: "- do this,\n- and **that**." },
      ]),
    );
    expect(kp.plain).toEqual(["do this,", "and **that**."]);
  });

  it("falls back to the first list when no Plain English paragraph is there", () => {
    const kp = getKeyPoints(
      make([
        { kind: "prose", md: "Why this rule exists." },
        { kind: "list", md: "- only list" },
      ]),
    );
    expect(kp.plain).toEqual(["only list"]);
  });

  it("has no points and no mnemonic when the screen carries neither", () => {
    const kp = getKeyPoints(make([{ kind: "prose", md: "Just prose." }]));
    expect(kp).toEqual({ plain: [], mnemonic: null });
  });

  it("reads a standalone mnemonic block before a rule box", () => {
    const kp = getKeyPoints(
      make([
        { kind: "mnemonic", md: "**Mnemonic: ABC** — Ask · Before · Consenting." },
        { kind: "rule", md: "- **Mnemonic — ZZZ:** not this one\n  - Zed" },
      ]),
    );
    expect(kp.mnemonic).toEqual({
      word: "ABC",
      items: ["Ask", "Before", "Consenting"],
    });
  });

  it("ignores the top-level bullets of a nested mnemonic's own list", () => {
    const kp = getKeyPoints(
      make([
        {
          kind: "rule",
          md: "- **Scope:** something\n- **Mnemonic — AB:** two letters:\n  - **A**lpha\n  - **B**ravo\n- **After:** trailing bullet",
        },
      ]),
    );
    expect(kp.mnemonic).toEqual({ word: "AB", items: ["Alpha", "Bravo"] });
  });
});
