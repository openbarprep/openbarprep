import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Blocks, continuesSentence } from "@/components/reader/Blocks";
import { getScreen } from "@/lib/content/loaders";
import type { Block } from "@/lib/content/sections";

/**
 * F2-24 in the October audit: in 13.2.5 one sentence ("... if you know that
 * any person (not only your client): 1. intends to engage, 2. is engaging,
 * or 3. has engaged in criminal or fraudulent conduct ...") was three blocks
 * 32px apart. A block that carries on the sentence before it is now marked
 * `blk-tight` and sits 8px under it.
 */

const prose = (md: string): Block => ({ kind: "prose", md });
const list = (md: string): Block => ({ kind: "list", md });

describe("continuesSentence", () => {
  it("joins a list to a lead-in that ends in a colon", () => {
    expect(continuesSentence(prose("Among them:"), list("1. one;\n2. two"))).toBe(true);
    expect(continuesSentence(prose("A full stop."), list("1. one"))).toBe(false);
  });

  it("joins the lower-case end of a sentence to the list before it", () => {
    expect(continuesSentence(list("1. intends to engage,"), prose("in criminal conduct."))).toBe(true);
    expect(continuesSentence(list("1. one"), prose("And then a new sentence."))).toBe(false);
  });

  it("never joins anything to the first block, or a rule box", () => {
    expect(continuesSentence(undefined, list("1. one"))).toBe(false);
    expect(continuesSentence(prose("Lead:"), { kind: "rule", md: "x" })).toBe(false);
  });
});

describe("13.2.5, Plain English", () => {
  const screen = getScreen("mpre", 13, "13.2.5");
  const html = renderToStaticMarkup(<Blocks blocks={screen!.screen.blocks} margins />);

  it("keeps the sentence together: the list and its end are both tight", () => {
    const at = html.indexOf("intends to engage");
    const listBlock = html.lastIndexOf('<div class="blk', at);
    expect(html.slice(listBlock, listBlock + 30)).toContain('class="blk blk-tight"');
    const end = html.indexOf("in criminal or fraudulent conduct");
    const endBlock = html.lastIndexOf('<div class="blk', end);
    expect(html.slice(endBlock, endBlock + 30)).toContain('class="blk blk-tight"');
  });

  it("starts the next sentence as a block of its own", () => {
    const at = html.indexOf("And in a proper ex parte proceeding");
    const block = html.lastIndexOf('<div class="blk', at);
    expect(html.slice(block, block + 20)).toBe('<div class="blk"><p ');
  });

  it("leaves the PDF's markup alone (no margins, no blk)", () => {
    const plain = renderToStaticMarkup(<Blocks blocks={screen!.screen.blocks} />);
    expect(plain).not.toContain("blk-tight");
  });
});
