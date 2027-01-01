import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ usePathname: () => "/mpre/chapters" }));

/** Every Link the shell draws, with the `prefetch` it was given. */
const seen: { href: string; prefetch: unknown }[] = [];
vi.mock("next/link", () => ({
  default: ({ href, prefetch, children }: { href: string; prefetch?: unknown; children: React.ReactNode }) => {
    seen.push({ href, prefetch });
    return <a href={href}>{children}</a>;
  },
}));

const { Sidebar, navPrefetch } = await import("@/components/shell/Sidebar");
const { Header } = await import("@/components/shell/Header");
const { ShellProvider } = await import("@/components/shell/ShellState");

/**
 * F4-10 in the October audit: a signed-out reader's browser no longer loads
 * Today, Progress and Settings in advance (each answers with a redirect to
 * sign-in), in the side rail or the phone tab bar. Signed in, Next's default
 * stays.
 */
function links(signedIn: boolean) {
  seen.length = 0;
  renderToStaticMarkup(
    <ShellProvider initialCollapsed={false} initialTheme="light">
      <Sidebar course="mpre" signedIn={signedIn} />
    </ShellProvider>,
  );
  return [...seen];
}

const ACCOUNT = ["/mpre/today", "/mpre/progress", "/mpre/settings"];

describe("advance loading of the nav links", () => {
  it("signed out: the three account pages are never loaded in advance, in the rail or the tab bar", () => {
    const all = links(false);
    for (const href of ACCOUNT) {
      const mine = all.filter((l) => l.href === href);
      // Once in the side rail, once in the phone tab bar; Settings only in
      // the rail since 7 Nov 2026 (the phone reaches it from the header's
      // account box, which a signed-out reader does not have).
      expect(mine).toHaveLength(href === "/mpre/settings" ? 1 : 2);
      expect(mine.every((l) => l.prefetch === false)).toBe(true);
    }
  });

  it("signed out: the pages a visitor can open keep Next's default", () => {
    const open = links(false).filter((l) => !ACCOUNT.includes(l.href));
    expect(open.some((l) => l.href === "/mpre/exams")).toBe(true);
    expect(open.every((l) => l.prefetch === undefined)).toBe(true);
  });

  it("signed in: every link keeps Next's default", () => {
    expect(links(true).every((l) => l.prefetch === undefined)).toBe(true);
  });

  it("the rule on its own", () => {
    expect(navPrefetch(false, "today")).toBe(false);
    expect(navPrefetch(false, "settings")).toBe(false);
    expect(navPrefetch(false, "progress")).toBe(false);
    expect(navPrefetch(false, "chapters")).toBeUndefined();
    expect(navPrefetch(false, "exams")).toBeUndefined();
    expect(navPrefetch(true, "today")).toBeUndefined();
  });
});

describe("the header's 'set your exam date' link to Settings", () => {
  function headerLinks(userInitials: string | null) {
    seen.length = 0;
    renderToStaticMarkup(
      <ShellProvider initialCollapsed={false} initialTheme="light">
        <Header
          course="mpre"
          courseName="The MPRE, Complete"
          countdown={null}
          userInitials={userInitials}
        />
      </ShellProvider>,
    );
    return seen.filter((l) => l.href === "/mpre/settings");
  }

  it("is not there for a signed-out reader, who has no Settings", () => {
    expect(headerLinks(null)).toHaveLength(0);
  });

  it("keeps Next's default for a signed-in reader", () => {
    // The exam-date line and the account box (the way to Settings from
    // 7 Nov 2026), both Next's default.
    const links = headerLinks("ER");
    expect(links).toHaveLength(2);
    expect(links.every((l) => l.prefetch === undefined)).toBe(true);
  });
});
