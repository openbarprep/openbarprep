/**
 * Small links a thumb can hit (December audit, report 07, items 5 and 6).
 *
 * The words keep their size; `.tap` lays an invisible box 44px tall over
 * them on a small or touch screen. What the box measures in a real browser is
 * in `e2e/look-visitor.spec.ts`; this holds which links wear it.
 */

import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", async (real) => ({
  ...(await real<typeof import("next/navigation")>()),
  usePathname: () => "/mpre/chapters",
  useSearchParams: () => new URLSearchParams("next=/mpre/exams"),
}));
vi.mock("@/app/(auth)/actions", () => ({ signIn: vi.fn(), resendConfirmation: vi.fn() }));
vi.mock("@/app/(auth)/RobotCheck", () => ({ RobotCheck: () => null }));

const { PublicChrome } = await import("@/components/public/PublicChrome");
const { Header } = await import("@/components/shell/Header");
const { ShellProvider } = await import("@/components/shell/ShellState");
const { StudyFooter } = await import("@/components/shell/StudyFooter");
const { ProductPage } = await import("@/components/products/ProductPage");
const { SignInForm } = await import("@/app/(auth)/sign-in/SignInForm");

/** Each link and button: its words, and whether it wears `.tap`. */
function controls(html: string): { words: string; tap: boolean }[] {
  return [...html.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/g)].map(([, , attrs, inner]) => ({
    words: inner.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'"),
    tap: /class="(?:[^"]* )?tap(?: [^"]*)?"/.test(attrs),
  }));
}

const untapped = (html: string) => controls(html).filter((c) => !c.tap).map((c) => c.words);

describe("the 44px tap box", () => {
  it("is 44px tall, invisible, and on small and touch screens", () => {
    const css = readFileSync("src/app/styles/public.css", "utf8");
    const block = /@media \(max-width: 1023px\), \(pointer: coarse\) \{\s*\.tap \{[\s\S]*?\n\}/.exec(css)?.[0] ?? "";
    expect(block).toContain("height: 44px;");
    expect(block).toContain('content: "";');
    expect(block).not.toMatch(/background|border|color/);
  });

  it("is on every link of the public bar and footer, signed out and in", () => {
    const course = { id: "mpre", name: "The MPRE, Complete" };
    expect(untapped(renderToStaticMarkup(<PublicChrome course={course}>x</PublicChrome>))).toEqual([]);
    expect(untapped(renderToStaticMarkup(<PublicChrome course={course} initials="YJ">x</PublicChrome>))).toEqual([]);
  });

  it("is on the course header's Dark and Sign in, and on the course footer", () => {
    const html = renderToStaticMarkup(
      <ShellProvider initialCollapsed={false} initialTheme="light">
        <Header course="mpre" courseName="The MPRE" countdown={null} userInitials={null} />
      </ShellProvider>,
    );
    const by = new Map(controls(html).map((c) => [c.words, c.tap]));
    expect(by.get("Dark")).toBe(true);
    expect(by.get("Sign in")).toBe(true);
    expect(untapped(renderToStaticMarkup(<StudyFooter />))).toEqual([]);
  });

  it("is on Download the PDF", () => {
    const html = renderToStaticMarkup(<ProductPage course="mpre" name="strategy" />);
    expect(controls(html).find((c) => c.words === "Download the PDF")?.tap).toBe(true);
  });
});

describe("the two links under Sign in", () => {
  const html = renderToStaticMarkup(<SignInForm />);

  it("sit on two lines, each its own paragraph, with no dot between them", () => {
    expect(html).toMatch(/<p><a [^>]*>Forgot the password\?<\/a><\/p>/);
    expect(html).toMatch(/<p>No account\? <a [^>]*>Create one<\/a><\/p>/);
    expect(html).not.toContain("·");
  });

  it("still carry the page to come back to, and wear the tap box", () => {
    expect(html).toContain('href="/reset?next=%2Fmpre%2Fexams"');
    expect(html).toContain('href="/sign-up?next=%2Fmpre%2Fexams"');
    expect(untapped(html)).toEqual(["Sign in"]); // the button itself, 46px tall
  });
});
