import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Rail, hasRailContent } from "@/components/reader/Rail";
import { getMnemonic, getRuleTitles, getScreen } from "@/lib/content/loaders";

function railFor(chapter: number, section: string) {
  const found = getScreen("mpre", chapter, section);
  if (!found) throw new Error(`no screen ${section}`);
  return { rules: getRuleTitles(found.screen), mnemonic: getMnemonic(found.screen) };
}

describe("hasRailContent", () => {
  it("is true for a screen with rule boxes", () => {
    expect(hasRailContent(railFor(7, "7.1"))).toBe(true);
  });

  it("is false for a screen with neither a rule box nor a mnemonic", () => {
    expect(hasRailContent(railFor(1, "1.1.1"))).toBe(false);
  });
});

describe("Rail", () => {
  it("holds the rules and the mnemonic, and no position line", () => {
    const html = renderToStaticMarkup(<Rail {...railFor(7, "7.1")} />);
    expect(html).toContain("Rules on this page");
    expect(html).not.toContain("rail-pin");
    expect(html).not.toContain("Section 1 of");
    expect(html).not.toContain("Next:");
  });

  it("prints a phrase smaller than a word, with numbers for marks", () => {
    const phrase = renderToStaticMarkup(<Rail {...railFor(5, "5.2.2")} />);
    expect(phrase).toContain('class="rail-mnem-word is-phrase">Warn, wait, hand over, pay back<');
    expect(phrase).toContain("<b>1</b>Give reasonable notice");
    const word = renderToStaticMarkup(<Rail {...railFor(8, "8.1.1")} />);
    expect(word).toContain('class="rail-mnem-word">CLAW<');
    expect(word).toContain("<b>C</b>Competent and diligent");
  });
});
