/**
 * The shared rule-mention scanner and index builder (`rule-index.ts`),
 * which `scripts/make-rule-index.ts` and the section screens both use since
 * Stage 7 part 1. The last test is the one that matters most: it rebuilds
 * the index from the chapter files and compares it, byte for byte, with the
 * committed `29-rule-index.md`. That is what makes the site's links (read
 * from the file) the script's own answer, and what fails the moment a
 * chapter edit is committed without `npm run make-rule-index`.
 */

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { chapterToScreens } from "@/lib/content/sections";
import {
  buildRuleIndex,
  createScanner,
  linkSpans,
  namedSubsections,
  parseNumberList,
  parseSubsections,
  pickTarget,
  parseRuleIndex,
  renderRuleIndex,
  ruleLinkTargets,
  sectionHref,
  type RuleLinkContext,
} from "@/lib/content/rule-index";
import { smartQuotes } from "../../scripts/pdf/typography";

const COURSE = "courses/mpre";
const INDEX = readFileSync(join(COURSE, "products", "29-rule-index.md"), "utf8");

describe("parseNumberList", () => {
  const nums = (s: string) => parseNumberList(s, 0).numbers;

  it("reads one number, a list, an and-pair and a semicolon list", () => {
    expect(nums("1.7")).toEqual(["1.7"]);
    expect(nums("1.14, 1.18, 6.1, 6.2")).toEqual(["1.14", "1.18", "6.1", "6.2"]);
    expect(nums("5.5 and 5.3")).toEqual(["5.5", "5.3"]);
    expect(nums("1.2 cmt., 1.18, 6.2")).toEqual(["1.2", "1.18", "6.2"]);
  });

  it("ignores subsections and expands a range", () => {
    expect(nums("1.8(a)-(e) and (i)")).toEqual(["1.8"]);
    expect(nums("2.12-2.14, 2.16")).toEqual(["2.12", "2.13", "2.14", "2.16"]);
  });

  it("stops at the first thing that is not part of the list", () => {
    // `end` may sit just past a separator the parser tried and rejected
    // ("1.7 and " here): that is how the script has always claimed text,
    // and the spans, not `end`, are what the links are cut from.
    const { numbers, spans } = parseNumberList("1.7 and the client", 0);
    expect(numbers).toEqual(["1.7"]);
    expect(spans).toEqual([{ number: "1.7", start: 0, end: 3 }]);
  });

  it("gives every number in the text a span, subsections included", () => {
    const text = "1.8(a)-(e), 5.3";
    const { spans } = parseNumberList(text, 0);
    expect(spans.map((s) => text.slice(s.start, s.end))).toEqual(["1.8(a)-(e)", "5.3"]);
    // "and (i)" after a subsection range is where the parser stops, as the
    // script always has; the number is still read.
    expect(parseNumberList("1.8(a)-(e) and (i)", 0).numbers).toEqual(["1.8"]);
  });

  it("reads on through 'or', ', or' and ', and' only for the site's links (chain)", () => {
    const text = "1.8, 1.16, 3.3 or 4.1, and paragraph (c)";
    // the index script, as it always has: the list stops at "or"
    expect(parseNumberList(text, 0).numbers).toEqual(["1.8", "1.16", "3.3"]);
    // the site's links: "4.1" is read too, and nothing after it
    const { numbers, spans } = parseNumberList(text, 0, { chain: true });
    expect(numbers).toEqual(["1.8", "1.16", "3.3", "4.1"]);
    expect(spans.map((s) => text.slice(s.start, s.end))).toEqual(["1.8", "1.16", "3.3", "4.1"]);
    expect(parseNumberList("1.8, 3.3, or 4.1", 0, { chain: true }).numbers).toEqual(["1.8", "3.3", "4.1"]);
    expect(parseNumberList("1.8, 3.3, and 4.1", 0, { chain: true }).numbers).toEqual(["1.8", "3.3", "4.1"]);
    // "or" with no rule number after it still ends the list
    expect(parseNumberList("1.7 or the client", 0, { chain: true }).numbers).toEqual(["1.7"]);
  });

  it("gives a range its two written ends and no span to the number between", () => {
    const text = "2.12-2.14";
    const { numbers, spans } = parseNumberList(text, 0);
    expect(numbers).toEqual(["2.12", "2.13", "2.14"]);
    expect(spans.map((s) => [s.number, text.slice(s.start, s.end)])).toEqual([
      ["2.12", "2.12"],
      ["2.14", "2.14"],
    ]);
  });
});

describe("createScanner", () => {
  const scanner = () =>
    createScanner({ mrpc: ["1.6", "1.7", "3.8", "5.3", "5.5"], cjc: ["2.11", "2.15", "3.8"] });

  it("reads a bare number by the side it exists on", () => {
    const sc = scanner();
    expect(sc.scan("Rule 1.7 and Rule 2.11.", "8.1")).toEqual([
      { system: "MRPC", number: "1.7" },
      { system: "CJC", number: "2.11" },
    ]);
  });

  it("reads an explicit prefix and never claims the same text twice", () => {
    const sc = scanner();
    expect(sc.scan("CJC Rule 3.8(A) then MRPC 1.6", "24.1")).toEqual([
      { system: "CJC", number: "3.8" },
      { system: "MRPC", number: "1.6" },
    ]);
  });

  it("lets a bare overlap number inherit an earlier explicit CJC on the same screen", () => {
    const sc = scanner();
    sc.scan("CJC Rule 3.8(A) applies.", "24.2");
    expect(sc.scan("Rule 3.8(B) continues.", "24.2")).toEqual([{ system: "CJC", number: "3.8" }]);
    expect(sc.cjcNumbersOn("24.2")).toEqual(["3.8"]);
    // and not on another screen
    expect(sc.scan("Rule 3.8(B).", "15.1")).toEqual([{ system: "MRPC", number: "3.8" }]);
  });

  it("can be seeded with a screen's confirmed Code numbers", () => {
    const sc = createScanner({ mrpc: ["3.8"], cjc: ["3.8"] }, { screenId: "24.2", cjc: ["3.8"] });
    expect(sc.scan("Rule 3.8(B).", "24.2")).toEqual([{ system: "CJC", number: "3.8" }]);
  });

  it("logs a number that is in neither canonical list", () => {
    const sc = scanner();
    sc.scan("Rule 9.9 is made up.", "1.1");
    expect(sc.logs.unknown.map((u) => u.number)).toEqual(["9.9"]);
  });

  it("finds mentions with their positions", () => {
    const text = "See Rules 5.5 and 5.3 here.";
    const [m] = scanner().scanMentions(text, "3.1");
    expect(text.slice(m.start, m.prefixEnd)).toBe("Rules ");
    expect(text.slice(m.start, m.end)).toBe("Rules 5.5 and 5.3");
    expect(m.refs.map((r) => text.slice(r.span!.start, r.span!.end))).toEqual(["5.5", "5.3"]);
  });

  it("reads a rule box's opening label as a full teaching, and a quick review as none", () => {
    const sc = scanner();
    expect(
      sc.extractRuleBoxRefs({ kind: "rule", md: "", label: "Rules 5.5 and 5.3 — Delegation" }, "3.1"),
    ).toEqual([
      { system: "MRPC", number: "5.5" },
      { system: "MRPC", number: "5.3" },
    ]);
    expect(
      sc.extractRuleBoxRefs({ kind: "rule", md: "", label: "Quick review — Rule 3.7" }, "13.1"),
    ).toEqual([]);
  });
});

describe("parseRuleIndex", () => {
  const parsed = parseRuleIndex(INDEX);

  it("reads every rule under its code, with the pointers on its line", () => {
    expect(parsed.rules.filter((r) => r.system === "MRPC")).toHaveLength(56);
    expect(parsed.rules.filter((r) => r.system === "CJC")).toHaveLength(39);
    expect(parsed.unparsed).toEqual([]);
    expect(parsed.h1).toBe("Rule index");
    expect(parsed.intro.startsWith("Every rule the book cites")).toBe(true);
  });

  it("separates the bold pointer from the other mentions", () => {
    expect(parsed.pointers.get("MRPC:1.0")).toEqual({
      full: ["1.1.3", "4.2.5"],
      also: ["1.1.2", "4.2.3", "4.2.4", "8.1.1", "8.3.1", "9.1", "21.1.2"],
    });
    expect(parsed.pointers.get("MRPC:5.4")).toEqual({ full: ["3.1"], also: ["5.1.4", "8.3.1", "21.2.2"] });
  });
});

describe("the committed index is what the chapters build", () => {
  it("rebuilds 29-rule-index.md byte for byte", () => {
    const dir = join(COURSE, "chapters");
    const chapters = readdirSync(dir)
      .filter((f) => /^\d\d-ch\d\d\.md$/.test(f))
      .sort()
      .map((f) => chapterToScreens(smartQuotes(readFileSync(join(dir, f), "utf8")), Number(/ch(\d\d)/.exec(f)![1])));
    expect(chapters).toHaveLength(24);
    const parsed = parseRuleIndex(INDEX);
    const build = buildRuleIndex(chapters, parsed.rules);
    const { md, misses } = renderRuleIndex(parsed, build);
    expect(misses).toEqual([]);
    expect(md).toBe(INDEX);
  });
});

describe("ruleLinkTargets and linkSpans", () => {
  const targets = ruleLinkTargets(INDEX, "mpre");

  it("keeps every bold section of each rule, in book order", () => {
    expect(targets.sections["MRPC:1.7"]).toEqual(["8.1.1", "8.1.2", "8.1.3"]);
    expect(targets.sections["MRPC:1.5"]).toEqual(["5.1.1", "5.1.2", "5.1.3"]);
    expect(targets.sections["MRPC:5.4"]).toEqual(["3.1"]);
    expect(targets.sections["CJC:2.11"][0]).toMatch(/^2[34]\./);
    expect(targets.mrpc).toContain("1.7");
    expect(targets.cjc).toContain("2.11");
    expect(sectionHref("mpre", "8.1.2")).toBe("/mpre/chapters/8/8.1.2");
  });

  const ctx = (hereId: string): RuleLinkContext => ({ ...targets, hereId, cjcOnScreen: [] });

  it("links a one-rule mention whole and a many-rule mention number by number", () => {
    const text = "Under Rule 1.7(a) and Rules 5.5 and 5.3, nothing changes.";
    const spans = linkSpans(text, ctx("7.1"));
    expect(spans.map((s) => [text.slice(s.start, s.end), s.href])).toEqual([
      ["Rule 1.7(a)", "/mpre/chapters/8/8.1.1"],
      ["5.5", sectionHref("mpre", targets.sections["MRPC:5.5"][0])],
      ["5.3", sectionHref("mpre", targets.sections["MRPC:5.3"][0])],
    ]);
  });

  it("covers every subsection paren the reader sees, and stops at a space", () => {
    const text = "Rule 3.3(a)(2) and Rule 1.6(b)(1) to (7) apply.";
    const spans = linkSpans(text, ctx("7.3.3"));
    expect(spans.map((s) => text.slice(s.start, s.end))).toEqual(["Rule 3.3(a)(2)", "Rule 1.6(b)(1)"]);
  });

  it("leaves a mention of the rule this screen teaches as plain text", () => {
    expect(linkSpans("Rule 1.7 applies.", ctx("8.1.1"))).toEqual([]);
    expect(linkSpans("Rule 1.7 applies.", ctx("7.1"))).toHaveLength(1);
  });

  it("links a bare Code number to the Code's section", () => {
    const [span] = linkSpans("See Rule 2.11.", ctx("7.1"));
    expect(span.ruleId).toBe("CJC:2.11");
    expect(span.href).toBe(sectionHref("mpre", targets.sections["CJC:2.11"][0]));
  });

  it("leaves a mention plain on every section that teaches the rule, not only the first", () => {
    // 5.1.3 is the third of Rule 1.5's three teaching sections.
    expect(linkSpans("Rule 1.5(e) applies, and so does Rule 1.5.", ctx("5.1.3"))).toEqual([]);
    expect(linkSpans("Rule 1.7(b) applies.", ctx("8.1.3"))).toEqual([]);
    expect(linkSpans("Rule 1.6(b)(1) applies.", ctx("7.2.2"))).toEqual([]);
    // A section that does not teach Rule 1.5 still links it.
    expect(linkSpans("Rule 1.5(e) applies.", ctx("5.1.4"))).toHaveLength(1);
  });

  it("links the last number of a list joined by 'or' (9.3.1, Comment [6] of Rule 1.13)", () => {
    const text =
      "this Rule does not limit or expand the lawyer's responsibility under Rules 1.8, 1.16, 3.3 or 4.1, and paragraph (c) supplements Rule 1.6(b)";
    const spans = linkSpans(text, ctx("9.3.1"));
    expect(spans.map((s) => text.slice(s.start, s.end))).toEqual(["1.8", "1.16", "3.3", "4.1", "Rule 1.6(b)"]);
    const four = spans.find((s) => text.slice(s.start, s.end) === "4.1")!;
    expect(four.ruleId).toBe("MRPC:4.1");
    expect(four.href).toBe("/mpre/chapters/16/16.1");
  });

  it("links all three numbers of a list that runs on past a double paren", () => {
    const text = "Rules 1.5(c), 1.8(a)(3), 1.8(g)";
    const spans = linkSpans(text, ctx("4.2.5"));
    expect(spans.map((s) => text.slice(s.start, s.end))).toEqual(["1.5(c)", "1.8(a)(3)", "1.8(g)"]);
  });
});

describe("subsection targets", () => {
  const targets = ruleLinkTargets(INDEX, "mpre");
  it("reads the subsections written after a number", () => {
    const at = (s: string) => parseSubsections(s, s.indexOf(")") === -1 ? s.length : s.indexOf("("));
    expect(at("1.5(e)")).toEqual([["e"]]);
    expect(at("1.5")).toEqual([]);
    expect(at("1.5(a)–(c)")).toEqual([["a"], ["b"], ["c"]]);
    expect(at("1.6(b)(2)–(b)(3)")).toEqual([["b", "2"], ["b", "3"]]);
    expect(at("1.0(f), (h), (i), (j))")).toEqual([["f"], ["h"], ["i"], ["j"]]);
    expect(at("1.8(b), (c), (d), (e), and (i))")).toEqual([["b"], ["c"], ["d"], ["e"], ["i"]]);
    expect(at("2.11(C)")).toEqual([["c"]]);
    // a short path after a longer one is a sibling at its own level
    expect(at("1.6(b)(2) or (3)")).toEqual([["b", "2"], ["b", "3"]]);
    expect(at("1.6(b)(4)–(7)")).toEqual([["b", "4"], ["b", "5"], ["b", "6"], ["b", "7"]]);
    expect(at("3.3(a)(3), (b), (c)")).toEqual([["a", "3"], ["b"], ["c"]]);
    expect(parseSubsections("1.6 (the duty)", 3)).toEqual([]);
  });

  const dir = join(COURSE, "chapters");
  const chapters = readdirSync(dir)
    .filter((f) => /^\d\d-ch\d\d\.md$/.test(f))
    .sort()
    .map((f) => chapterToScreens(smartQuotes(readFileSync(join(dir, f), "utf8")), Number(/ch(\d\d)/.exec(f)![1])));
  const screenById = new Map(chapters.flatMap((c) => c.screens.map((s) => [s.id, s] as const)));
  const namedFor = (rule: string) =>
    Object.fromEntries(
      targets.sections[rule].map((id) => [id, namedSubsections(screenById.get(id)!, rule, targets)]),
    );

  it("finds the subsections each teaching section names in its heading or rule box", () => {
    const n = namedFor("MRPC:1.5");
    expect(n["5.1.1"]).toEqual(["a", "b"]);
    expect(n["5.1.2"]).toEqual(["c", "d"]);
    expect(n["5.1.3"]).toEqual(["e"]);
  });

  it("sends Rule 1.5(e) to 5.1.3, which names (e), and a bare Rule 1.5 to the first section", () => {
    const ctx: RuleLinkContext = {
      ...targets,
      hereId: "5.1.4",
      cjcOnScreen: [],
      named: { "MRPC:1.5": namedFor("MRPC:1.5") },
    };
    const text = "Rule 1.5(e) splits the fee; Rule 1.5 sets the floor; Rule 1.5(c) needs a writing.";
    expect(linkSpans(text, ctx).map((s) => [text.slice(s.start, s.end), s.href])).toEqual([
      ["Rule 1.5(e)", "/mpre/chapters/5/5.1.3"],
      ["Rule 1.5", "/mpre/chapters/5/5.1.1"],
      ["Rule 1.5(c)", "/mpre/chapters/5/5.1.2"],
    ]);
  });

  it("prefers the deepest match, then the narrower section, then book order", () => {
    const teaching = ["15.3.1", "19.1.2"];
    const named = { "15.3.1": ["a", "b", "c", "d", "e", "f"], "19.1.2": ["d"] };
    expect(pickTarget(teaching, named, [["d"]])).toBe("19.1.2");
    expect(pickTarget(teaching, named, [["a"]])).toBe("15.3.1");
    expect(pickTarget(teaching, named, [])).toBe("15.3.1");
    expect(pickTarget(["6.1.1", "7.2.1", "7.2.2"], { "7.2.1": ["b.1"], "7.2.2": ["b.2", "b.3"] }, [["b", "2"]])).toBe(
      "7.2.2",
    );
    // a mention broader than any name: the first section naming a part of it
    expect(pickTarget(["10.1.1", "12.3.1"], { "10.1.1": ["a"], "12.3.1": ["h.1"] }, [["h"]])).toBe("12.3.1");
    // nothing named: the first in book order
    expect(pickTarget(["6.1.1", "7.1"], { "6.1.1": [], "7.1": [] }, [["a"]])).toBe("6.1.1");
    // a mention of several subsections needs a section that names them all
    const eightFour = { "1.2.2": [], "22.3.3": ["e"], "22.3.4": ["f", "g"] };
    expect(pickTarget(["1.2.2", "22.3.3", "22.3.4"], eightFour, [["b"], ["d"], ["e"]])).toBe("1.2.2");
    expect(pickTarget(["1.2.2", "22.3.3", "22.3.4"], eightFour, [["f"], ["g"]])).toBe("22.3.4");
  });

  it("does not count the heading of a screen that is a quick review of the rule", () => {
    // 19.4.1's heading names "Rule 1.13(a)–(b), (f), (g)", but the screen is a
    // "Quick review" box that says the rule is taught fully in Chapter 9.
    const t13 = namedFor("MRPC:1.13");
    expect(t13["19.4.1"]).toEqual([]);
    expect(t13["19.4.2"]).toEqual(["c", "d", "e"]); // its own "Rule 1.13(c)" boxes still count
    const t38 = namedFor("MRPC:3.8");
    expect(t38["19.2.2"]).toEqual([]);
    expect(t38["15.3.1"]).toEqual(["a", "b", "c", "d", "e", "f"]);
  });

  it("sends Rule 1.13(b) to 9.3.1 and Rule 3.8(f) to 15.3.1, not to a quick review", () => {
    const ctx: RuleLinkContext = {
      ...targets,
      hereId: "7.3.3",
      cjcOnScreen: [],
      named: { "MRPC:1.13": namedFor("MRPC:1.13"), "MRPC:3.8": namedFor("MRPC:3.8") },
    };
    const text = "Rule 1.13(b) and Rule 1.13(f) and (g); Rule 3.8(f).";
    expect(linkSpans(text, ctx).map((s) => [text.slice(s.start, s.end), s.href])).toEqual([
      ["Rule 1.13(b)", "/mpre/chapters/9/9.3.1"],
      ["Rule 1.13(f) and (g)", "/mpre/chapters/9/9.3.1"],
      ["Rule 3.8(f)", "/mpre/chapters/15/15.3.1"],
    ]);
  });

  it("leaves a mention plain on a section that teaches it in its heading and rule box", () => {
    // 15.1.2 is not on Rule 3.8's bold list, but it teaches 3.8(f) itself.
    const ctx: RuleLinkContext = {
      ...targets,
      hereId: "15.1.2",
      cjcOnScreen: [],
      named: { "MRPC:3.8": namedFor("MRPC:3.8") },
      hereNames: { "MRPC:3.8": ["f"] },
    };
    expect(linkSpans("Rule 3.8(f) applies.", ctx)).toEqual([]);
    // a subsection the screen does not teach still links
    expect(linkSpans("Rule 3.8(d) applies.", ctx).map((s) => s.href)).toEqual(["/mpre/chapters/15/15.3.1"]);
  });

  it("links a Rule 1.0 letter only to a section that names that letter", () => {
    const ctx = (hereId: string): RuleLinkContext => ({
      ...targets,
      hereId,
      cjcOnScreen: [],
      named: { "MRPC:1.0": namedFor("MRPC:1.0") },
    });
    const hrefs = (text: string, here = "8.1.1") =>
      linkSpans(text, ctx(here)).map((s) => [text.slice(s.start, s.end), s.href]);
    expect(hrefs("Rule 1.0(f)")).toEqual([["Rule 1.0(f)", "/mpre/chapters/1/1.1.3"]]);
    expect(hrefs("Rule 1.0(n)")).toEqual([["Rule 1.0(n)", "/mpre/chapters/4/4.2.5"]]);
    expect(hrefs("Rule 1.0(b)")).toEqual([["Rule 1.0(b)", "/mpre/chapters/4/4.2.5"]]);
    // no section names (k), (e) or (d): plain, not the "knows" ladder
    expect(hrefs("Rule 1.0(k)", "9.1")).toEqual([]);
    expect(hrefs("Rule 1.0(e)", "4.2.4")).toEqual([]);
    expect(hrefs("Rule 1.0(d)", "4.2.3")).toEqual([]);
    // a bare Rule 1.0 stays plain: no section teaches the whole rule
    expect(hrefs("Rule 1.0")).toEqual([]);
    expect(hrefs("Rule 1.0, Comment [2]", "9.1")).toEqual([]);
    // strict picking, as a pure function
    expect(pickTarget(["1.1.3", "4.2.5"], { "1.1.3": ["f"], "4.2.5": ["n"] }, [["k"]], true)).toBeNull();
    expect(pickTarget(["1.1.3", "4.2.5"], undefined, [["k"]], true)).toBeNull();
    expect(pickTarget(["1.1.3", "4.2.5"], undefined, [], true)).toBeNull();
    expect(pickTarget(["1.1.3", "4.2.5"], { "1.1.3": ["f"], "4.2.5": ["n"] }, [], true)).toBeNull();
  });

  it("does not count a quick-review box, which points away from the rule", () => {
    // 10.2 carries "Quick review -- Rule 1.8(h) ... (taught fully in Chapter 12)".
    const n = namedFor("MRPC:1.8");
    expect(n["10.2"]).toEqual(["f", "g", "j"]);
    expect(n["12.3.1"]).toEqual(["h.1"]);
  });
});
