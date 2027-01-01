/**
 * The printed set's colours come from one place, and it is the site's own
 * black and amber (the owner's choice, "Amber marks", 24 Dec 2026).
 */

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { ACCENT, ACCENT_TINT, MARK, MARK_DEEP, PAPER, LICENCE_LINE, SITE_LINE } from "../../scripts/pdf/brand";
import { FREE_TO_SHARE, LICENCE_NAME, NOT_AFFILIATED } from "../../src/lib/licence";

const read = (p: string) => readFileSync(p, "utf8");
const PRINT_CSS = read("scripts/pdf/print.css");
const DIAGRAMS = "public/diagrams/mpre";

/** WCAG contrast between two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, bl] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Every rule of print.css: its selector and its declarations. */
const rules = [...PRINT_CSS.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  selector: m[1].trim(),
  body: m[2],
}));

describe("the printed set's colours", () => {
  it("are the site's tokens, in its light theme", () => {
    const light = /:root \{([\s\S]*?)\n\}/.exec(read("src/app/styles/tokens.css"))![1];
    const token = (name: string) => new RegExp(`--${name}:(#[0-9a-f]{6})`).exec(light)?.[1];
    expect(token("ink")).toBe(ACCENT.toLowerCase());
    expect(token("sig-tint")).toBe(ACCENT_TINT.toLowerCase());
    expect(token("sig")).toBe(MARK.toLowerCase());
    expect(token("sig-deep")).toBe(MARK_DEEP.toLowerCase());
  });

  it("leaves no ink blue in the PDFs' code, the logo or the diagrams", () => {
    const files = [
      ...readdirSync("scripts/pdf").filter((f) => /\.(ts|tsx|css)$/.test(f)).map((f) => path.join("scripts/pdf", f)),
      ...readdirSync("scripts/pdf/assets").filter((f) => f.endsWith(".svg")).map((f) => path.join("scripts/pdf/assets", f)),
      ...readdirSync(DIAGRAMS).map((f) => path.join(DIAGRAMS, f)),
    ];
    for (const f of files) expect(read(f), f).not.toMatch(/#12355b|#0c2440|#e8eef5/i);
  });

  it("draws the diagrams in black, grey and amber only", () => {
    const allowed = [ACCENT, MARK_DEEP, "#4d4d4d"].map((c) => c.toLowerCase());
    for (const f of readdirSync(DIAGRAMS)) {
      const used = new Set(
        [...read(path.join(DIAGRAMS, f)).matchAll(/(?:fill|stroke)="(#[0-9a-f]+)"/gi)].map((m) => m[1].toLowerCase()),
      );
      expect([...used].filter((c) => !allowed.includes(c)), f).toEqual([]);
      for (const c of used) expect(contrast(c, PAPER), `${f} ${c}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("small amber words can be read", () => {
  it("amber words clear 4.5 to 1 on white, and amber on the pale box does not, so none are set there", () => {
    expect(contrast(MARK_DEEP, PAPER)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(MARK_DEEP, ACCENT_TINT)).toBeLessThan(4.5);
    const amber = rules.filter((r) => /color:\s*var\(--mark/.test(r.body)).map((r) => r.selector);
    expect(amber.length).toBeGreaterThan(0);
    expect(amber.filter((s) => /\.(rule|mnem|rb-|label)/.test(s) && !/\.trap/.test(s))).toEqual([]);
  });

  it("the lighter amber sets only the two very large numerals and the trap's bar", () => {
    const light = rules.filter((r) => /var\(--mark\)/.test(r.body)).map((r) => r.selector);
    expect(light.sort()).toEqual([".cover .set-no", ".doc .ch-folio", ".doc .trap"]);
  });
});

describe("the licence lines", () => {
  it("reach the covers, the page footer and the site from src/lib/licence.ts alone", () => {
    expect(SITE_LINE).toContain(FREE_TO_SHARE);
    expect(LICENCE_LINE).toBe(`${LICENCE_NAME}, except quoted ABA text. ${NOT_AFFILIATED}`);
    const code = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? code(path.join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [path.join(dir, e.name)] : [],
      );
    const uncommented = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const own = [...code("src"), ...code("scripts")].filter(
      (f) => [FREE_TO_SHARE, LICENCE_NAME, NOT_AFFILIATED].some((line) => uncommented(f).includes(line)),
    );
    expect(own).toEqual([path.join("src", "lib", "licence.ts")]);
  });
});
