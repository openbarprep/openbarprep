import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Header } from "@/components/shell/Header";
import { ShellProvider } from "@/components/shell/ShellState";
import { loadManifest } from "@/lib/content/course";

/**
 * The title at the left of the header, on a phone and on a laptop.
 *
 * Below 1024 the side rail, which carries the site's name, is gone, and the
 * phone header used to say only "MPRE" (5 Nov 2026). So below 1024 the header
 * carries "Open Bar Prep", and from 1024, where the rail is back with the
 * site's name in it, the header names the course.
 *
 * WHAT IS UNDER TEST IS THAT IT IS A CLASS TOGGLE. Both names are in the one
 * markup and CSS chooses between them, so the server and the client render
 * the same bytes at every width and nothing swaps after paint. A width read
 * in JavaScript would pass a "does the name appear" test and still be wrong.
 * So these assertions are about the classes, which are the mechanism.
 */

const manifest = loadManifest("mpre");

function render(props: Partial<Parameters<typeof Header>[0]> = {}): string {
  return renderToStaticMarkup(
    <ShellProvider initialCollapsed={false} initialTheme="light">
      <Header
        course="mpre"
        courseName={manifest.name}
        countdown={{ label: "MPRE", days: 60 }}
        userInitials="ER"
        {...props}
      />
    </ShellProvider>,
  );
}

describe("the title in the header", () => {
  it("carries both names, and hides one of them by width alone", () => {
    const html = render();
    // Below 1024 (no side rail): the site's name.
    expect(html).toContain('<span class="lg:hidden">Open Bar Prep</span>');
    // From 1024 (the rail is back): the course's name.
    expect(html).toContain('<span class="hidden lg:inline">The MPRE, Complete</span>');
  });

  it("reads the course name it is given rather than spelling it here", () => {
    const html = render({ courseName: "The Uniform Bar, Complete" });
    expect(html).toContain(">The Uniform Bar, Complete<");
    expect(html).not.toContain("MPRE, Complete");
  });

  /**
   * No measurement, no effect, no "is this a phone" state: if either of these
   * ever appears in the header the title has stopped being a class toggle.
   */
  it("measures nothing to decide", () => {
    const src = Header.toString();
    expect(src).not.toMatch(/innerWidth|matchMedia|useEffect/);
  });

  /**
   * The countdown is the piece that would break the line, and it is the
   * piece pinned against breaking; the title truncates instead.
   */
  it("keeps the countdown and the theme control on one line", () => {
    const html = render();
    expect(html).toContain("whitespace-nowrap");
    expect(html).toContain("MPRE");
    expect(html).toContain("60");
    expect(html).toContain("min-w-0 truncate");
  });

  /**
   * At 640 and under the countdown shows only the days, so "Open Bar Prep"
   * fits at 375 signed in (7 Nov 2026). The course label is hidden from
   * sight only (`sr-only`), never with `hidden`: a screen reader still hears
   * "MPRE · 60 days".
   */
  it("shows only the days at 640 and under, and keeps the label for a screen reader", () => {
    const html = render();
    expect(html).toContain('<span class="max-[641px]:sr-only">MPRE · </span>60');
    expect(html).not.toMatch(/max-\[641px\]:hidden[^>]*>MPRE/);
  });

  it("prints the same pair for a signed-out reader", () => {
    const html = render({ userInitials: null, countdown: null });
    expect(html).toContain('<span class="lg:hidden">Open Bar Prep</span>');
    expect(html).toContain('<span class="hidden lg:inline">The MPRE, Complete</span>');
    expect(html).toContain("Sign in");
  });
});

/**
 * The account box is the way to Settings at every width (7 Nov 2026): the
 * phone's bottom bar dropped its Settings tab, because six labels in a 375px
 * row ran into each other.
 */
describe("the account box in the header", () => {
  it("is a link to Settings, named by the initials and the page", () => {
    const html = render();
    expect(html).toMatch(/<a [^>]*href="\/mpre\/settings"[^>]*>ER<\/a>/);
    expect(html).toContain('aria-label="Account ER, Settings"');
  });

  it("is not there for a signed-out reader, who gets Sign in", () => {
    const html = render({ userInitials: null });
    expect(html).not.toContain("Account ER");
    expect(html).toContain("Sign in");
  });
});
