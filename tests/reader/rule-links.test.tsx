/**
 * Rule mentions as links on a reading screen (Stage 7 part 1): the markdown
 * renderer with a `ruleLinks` context, and the section page's own context.
 */

import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "@/lib/content/markdown";
import { Blocks } from "@/components/reader/Blocks";
import { getScreen } from "@/lib/content/loaders";
import { getRuleLinkTargets, screenRuleLinks } from "@/lib/content/rule-links";
import type { RuleLinkContext } from "@/lib/content/rule-index";

const targets = getRuleLinkTargets("mpre");
const ctx = (hereId: string, cjcOnScreen: string[] = []): RuleLinkContext => ({
  ...targets,
  hereId,
  cjcOnScreen,
});

const links = (html: string) =>
  [...html.matchAll(/<a href="([^"]+)"[^>]*>(.*?)<\/a>/g)].map((m) => [m[2], m[1]]);

describe("Markdown with ruleLinks", () => {
  it("links a mention to the section that teaches the rule, in the house link style", () => {
    const html = renderToStaticMarkup(<Markdown md="Under Rule 1.7(a), consent is needed." ruleLinks={ctx("7.1")} />);
    expect(links(html)).toEqual([["Rule 1.7(a)", "/mpre/chapters/8/8.1.1"]]);
    // the same class as every other in-text link: no new colour, no new style
    expect(html).toContain('class="underline decoration-g400 underline-offset-2 hover:decoration-ink"');
  });

  it("links each number of a several-rule mention on its own", () => {
    const html = renderToStaticMarkup(<Markdown md="See Rules 5.5 and 5.3." ruleLinks={ctx("7.1")} />);
    expect(links(html).map(([text]) => text)).toEqual(["5.5", "5.3"]);
    expect(html).toContain("See Rules <a");
  });

  it("does not link inside an existing link, a heading or code", () => {
    const md = [
      "## Rule 1.7 in a heading",
      "",
      "A [link naming Rule 1.7](/mpre/chapters/8) and `Rule 1.7` in code.",
    ].join("\n");
    const html = renderToStaticMarkup(<Markdown md={md} ruleLinks={ctx("7.1")} />);
    expect(links(html)).toEqual([["link naming Rule 1.7", "/mpre/chapters/8"]]);
  });

  it("leaves the rule this screen teaches as plain text", () => {
    const html = renderToStaticMarkup(<Markdown md="Rule 1.7 applies." ruleLinks={ctx("8.1.1")} />);
    expect(links(html)).toEqual([]);
    expect(html).toContain("Rule 1.7 applies.");
  });

  it("links inside a table cell", () => {
    const md = "| A | B |\n|---|---|\n| Rule 4.4(b) | n/a |";
    const html = renderToStaticMarkup(<Markdown md={md} ruleLinks={ctx("7.3.3")} />);
    expect(links(html)).toEqual([["Rule 4.4(b)", "/mpre/chapters/14/14.1.4"]]);
  });

  it("does not link inside a table's header row", () => {
    const md = "| Rule 1.6? | B |\n|---|---|\n| Rule 4.4(b) | n/a |";
    const html = renderToStaticMarkup(<Markdown md={md} ruleLinks={ctx("7.3.3")} />);
    expect(links(html)).toEqual([["Rule 4.4(b)", "/mpre/chapters/14/14.1.4"]]);
    expect(html).toContain("Rule 1.6?</th>");
  });

  it("renders no links at all without the context", () => {
    const html = renderToStaticMarkup(<Markdown md="Under Rule 1.7(a), consent is needed." />);
    expect(links(html)).toEqual([]);
  });
});

describe("screenRuleLinks", () => {
  it("names the screen and its confirmed Code numbers", () => {
    const found = getScreen("mpre", 7, "7.3.3")!;
    const c = screenRuleLinks("mpre", found.screen);
    expect(c.hereId).toBe("7.3.3");
    expect(c.course).toBe("mpre");
    expect(c.sections["MRPC:3.3"][0]).toBe("7.3.1");
    // Rule 3.3 is mentioned here with subsections and taught in seven places.
    expect(c.named?.["MRPC:3.3"]?.["13.2.2"]).toEqual(["a.2"]);
  });

  it("turns the table's rule mentions into links, and the screen's own rule into none", () => {
    const found = getScreen("mpre", 7, "7.3.3")!;
    const html = renderToStaticMarkup(
      <Blocks blocks={found.screen.blocks} margins ruleLinks={screenRuleLinks("mpre", found.screen)} />,
    );
    const hrefs = links(html).map(([, href]) => href);
    expect(hrefs).toContain("/mpre/chapters/7/7.3.1"); // Rule 3.3
    expect(hrefs).toContain("/mpre/chapters/1/1.3.1"); // Rule 8.3
    expect(hrefs).toContain("/mpre/chapters/23/23.2.2"); // CJC Rule 2.15
    expect(hrefs).not.toContain("/mpre/chapters/7/7.3.3");
  });

  it("sends Rule 1.5(e) on 5.1.4 to the fee-splitting section, 5.1.3", () => {
    const found = getScreen("mpre", 5, "5.1.4")!;
    const html = renderToStaticMarkup(
      <Blocks blocks={found.screen.blocks} margins ruleLinks={screenRuleLinks("mpre", found.screen)} />,
    );
    const to = links(html).filter(([text]) => text.startsWith("Rule 1.5(e)")).map(([, href]) => href);
    expect(to.length).toBeGreaterThan(0);
    expect(new Set(to)).toEqual(new Set(["/mpre/chapters/5/5.1.3"]));
  });

  it("keeps a second teaching section free of links to its own rule (5.1.3, Rule 1.5(e))", () => {
    const found = getScreen("mpre", 5, "5.1.3")!;
    const html = renderToStaticMarkup(
      <Blocks blocks={found.screen.blocks} margins ruleLinks={screenRuleLinks("mpre", found.screen)} />,
    );
    expect(found.screen.blocks.map((b) => b.md).join("\n")).toContain("Rule 1.5(e)");
    expect(links(html).filter(([text]) => /^Rule 1\.5\b/.test(text))).toEqual([]);
  });

  const screenLinks = (chapter: number, id: string) => {
    const found = getScreen("mpre", chapter, id)!;
    return links(
      renderToStaticMarkup(
        <Blocks blocks={found.screen.blocks} margins ruleLinks={screenRuleLinks("mpre", found.screen)} />,
      ),
    );
  };

  it("sends Rule 1.13(b) on 7.3.3 to 9.3.1, not to the quick review in 19.4.1", () => {
    const to = screenLinks(7, "7.3.3").filter(([text]) => text.startsWith("Rule 1.13(b)"));
    expect(to.map(([, href]) => href)).toEqual(["/mpre/chapters/9/9.3.1"]);
  });

  it("sends Rule 3.8(f) on 13.2.5 to 15.3.1, and leaves it plain on 15.1.2, which teaches it", () => {
    const from1325 = screenLinks(13, "13.2.5").filter(([text]) => text.startsWith("Rule 3.8"));
    expect(from1325.length).toBeGreaterThan(0);
    expect(new Set(from1325.map(([, href]) => href))).toEqual(new Set(["/mpre/chapters/15/15.3.1"]));
    const found = getScreen("mpre", 15, "15.1.2")!;
    expect(found.screen.blocks.map((b) => b.md).join("\n")).toContain("Rule 3.8(f)");
    expect(screenLinks(15, "15.1.2").filter(([text]) => text.startsWith("Rule 3.8"))).toEqual([]);
  });

  it("links a Rule 1.0 letter only where a section names that letter", () => {
    const rule10 = (chapter: number, id: string) =>
      screenLinks(chapter, id).filter(([text]) => text.startsWith("Rule 1.0"));
    expect(rule10(1, "1.1.2")).toEqual([["Rule 1.0(f)", "/mpre/chapters/1/1.1.3"]]);
    expect(rule10(8, "8.1.1")).toEqual([["Rule 1.0(b)", "/mpre/chapters/4/4.2.5"]]);
    // the passage that defines the letter is not sent to the "knows" ladder
    expect(rule10(4, "4.2.3").filter(([text]) => text.startsWith("Rule 1.0("))).toEqual([]);
    expect(rule10(4, "4.2.4").filter(([text]) => text.startsWith("Rule 1.0("))).toEqual([]);
    expect(rule10(9, "9.1").filter(([text]) => text.startsWith("Rule 1.0("))).toEqual([]);
  });

  it("leaves a bare Rule 1.0 plain, Comment [n] included (9.1, 21.1.2)", () => {
    const md = (chapter: number, id: string) => getScreen("mpre", chapter, id)!.screen.blocks.map((b) => b.md).join("\n");
    expect(md(9, "9.1")).toContain("Rule 1.0, Comment [2]");
    expect(md(21, "21.1.2")).toMatch(/Rule 1\.0\b(?!\()/);
    expect(screenLinks(9, "9.1").filter(([text]) => text.startsWith("Rule 1.0"))).toEqual([]);
    expect(screenLinks(21, "21.1.2").filter(([text]) => text.startsWith("Rule 1.0"))).toEqual([]);
  });

  it("sends Rule 7.2(b) to 21.2.2, the referral-payment section, and leaves it plain on 21.2.2", () => {
    // 21.2.1 (advertising content) is first on Rule 7.2's bold list, but it
    // never teaches paragraph (b); 21.2.2's heading names "(Rule 7.2(b))"
    // (fix round 3 of Stage 7 part 1).
    for (const [chapter, id] of [[5, "5.1.4"], [5, "5.1.3"]] as const) {
      const to = screenLinks(chapter, id).filter(([text]) => text.startsWith("Rule 7.2(b)"));
      expect(to.length).toBeGreaterThan(0);
      expect(new Set(to.map(([, href]) => href))).toEqual(new Set(["/mpre/chapters/21/21.2.2"]));
    }
    expect(screenLinks(5, "5.1.4").map(([text]) => text)).toContain("Rule 7.2(b)(4)");
    const found = getScreen("mpre", 21, "21.2.2")!;
    expect(found.screen.title).toBe("What a lawyer may pay for referrals (Rule 7.2(b))");
    expect(found.screen.blocks.map((b) => b.md).join("\n")).toContain("Rule 7.2(b)");
    expect(screenLinks(21, "21.2.2").filter(([text]) => text.startsWith("Rule 7.2"))).toEqual([]);
  });

  it("links all four numbers of 'Rules 1.8, 1.16, 3.3 or 4.1' on 9.3.1, 4.1 to 16.1", () => {
    const found = getScreen("mpre", 9, "9.3.1")!;
    expect(found.screen.blocks.map((b) => b.md).join("\n")).toContain("Rules 1.8, 1.16, 3.3 or 4.1");
    const to = screenLinks(9, "9.3.1");
    expect(to).toContainEqual(["4.1", "/mpre/chapters/16/16.1"]);
    for (const n of ["1.8", "1.16", "3.3"]) expect(to.map(([text]) => text)).toContain(n);
  });

  it("keeps a rule box's teaching screen free of self-links", () => {
    const found = getScreen("mpre", 7, "7.1")!;
    const html = renderToStaticMarkup(
      <Blocks blocks={found.screen.blocks} margins ruleLinks={screenRuleLinks("mpre", found.screen)} />,
    );
    expect(links(html).map(([, href]) => href)).not.toContain("/mpre/chapters/7/7.1");
  });
});
