import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ usePathname: () => "/mpre/chapters" }));

const { Sidebar } = await import("@/components/shell/Sidebar");
const { ShellProvider } = await import("@/components/shell/ShellState");

/**
 * The phone's bottom tab bar (F2-12 in the October audit): labels at 12px at
 * every width (they were 7px and 9px, then 11px), and the 7px "account" word
 * replaced by a lock that keeps the word for a screen reader. Five tabs from
 * 7 Nov 2026: Settings moved to the header's account box, because six labels
 * in a 375px row ran into each other.
 */

function bar(signedIn: boolean): string {
  const html = renderToStaticMarkup(
    <ShellProvider initialCollapsed={false} initialTheme="light">
      <Sidebar course="mpre" signedIn={signedIn} />
    </ShellProvider>,
  );
  return html.slice(html.indexOf('class="mnav"'));
}

describe("the phone tab bar", () => {
  it("marks the account tabs with a lock, and says the word to a screen reader", () => {
    const html = bar(false);
    // Today and Progress; Settings is no longer a tab.
    expect(html.match(/class="mnav-lock"/g)).toHaveLength(2);
    expect(html.match(/<span class="sr-only">account<\/span>/g)).toHaveLength(2);
    expect(html).not.toContain("mnav-tag");
  });

  it("has the five study tabs and no Settings tab", () => {
    for (const signedIn of [false, true]) {
      const all = bar(signedIn);
      const html = all.slice(0, all.indexOf("</nav>"));
      expect(html.match(/<a /g)).toHaveLength(5);
      expect(html).not.toContain('href="/mpre/settings"');
    }
  });

  // W12 in the December audit: the first thing in a visitor's bar was a lock.
  it("puts a visitor's open pages first, and leaves a reader's order alone", () => {
    const order = (signedIn: boolean) => {
      const all = bar(signedIn);
      return [...all.slice(0, all.indexOf("</nav>")).matchAll(/href="\/mpre\/(\w+)"/g)].map((m) => m[1]);
    };
    expect(order(false)).toEqual(["chapters", "practice", "exams", "today", "progress"]);
    expect(order(true)).toEqual(["today", "chapters", "practice", "exams", "progress"]);
  });

  it("has no lock for a reader who is signed in", () => {
    expect(bar(true)).not.toContain("mnav-lock");
  });

  it("sets labels at 12px, and nothing smaller at any width", () => {
    const css = readFileSync(path.resolve(__dirname, "../../src/app/styles/section.css"), "utf8");
    const mnav = css.slice(css.indexOf(".mnav a {"), css.indexOf(".read-end"));
    expect(mnav).toMatch(/\.mnav a \{[^}]*font-size: 12px/);
    expect(mnav).not.toMatch(/font-size: (7|8|9|10|11)px/);
  });

  // F2-23: a focused link scrolls clear of the bar, not under it.
  it("keeps keyboard focus clear of the bar", () => {
    const css = readFileSync(path.resolve(__dirname, "../../src/app/styles/section.css"), "utf8");
    expect(css).toMatch(
      /@media \(max-width: 1023px\) \{\s*html:has\(\.mnav\) \{ scroll-padding-bottom: calc\(56px \+ env\(safe-area-inset-bottom\)\); \}/,
    );
  });
});
