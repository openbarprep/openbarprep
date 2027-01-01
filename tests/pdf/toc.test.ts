/**
 * The contents rows find their headings in the HTML, so how a heading wraps
 * on paper cannot stop the build (it did, on chapter 20's "The trust account:
 * setup and the no-commingling wall", in the December layout trials).
 */

import { describe, it, expect } from "vitest";
import { anchorHeadings } from "../../scripts/pdf/toc";

describe("anchorHeadings", () => {
  it("finds a numbered heading by its words, hyphen and all, and links to it", () => {
    const title = "The trust account: setup and the no-commingling wall";
    const { parts, entries } = anchorHeadings(
      [`<h2><span class="h-no">20.1</span> ${title}</h2>`],
      [{ label: `20.1 ${title}`, headingText: title }],
    );
    expect(entries[0].anchor).toBe("toc-0");
    expect(parts[0]).toContain('<h2 id="toc-0">');
  });

  it("takes headings in reading order, so a repeated title goes to its own place", () => {
    const { parts, entries } = anchorHeadings(
      ["<h2>Scope</h2><h2>Other</h2><h2>Scope</h2>"],
      ["Scope", "Other", "Scope"].map((t) => ({ label: t, headingText: t })),
    );
    expect(entries.map((e) => e.anchor)).toEqual(["toc-0", "toc-1", "toc-2"]);
    expect(parts[0]).toBe('<h2 id="toc-0">Scope</h2><h2 id="toc-1">Other</h2><h2 id="toc-2">Scope</h2>');
  });

  it("stops on a row with no heading", () => {
    expect(() => anchorHeadings(["<h2>One</h2>"], [{ label: "Two", headingText: "Two" }])).toThrow(/no heading reads "Two"/);
  });
});
