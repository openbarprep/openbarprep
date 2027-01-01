/**
 * One rule for buttons (December audit, report 07, item 7): the one main
 * action on a screen is filled ink, and everything else is an outline.
 *
 * Filled is one of a few classes, each checked against its style below, so
 * "how many are filled" can be read off a rendered page.
 */

import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", async (real) => ({
  ...(await real<typeof import("next/navigation")>()),
  usePathname: () => "/mpre/practice/rounds/1",
  useSearchParams: () => new URLSearchParams("error=link&kind=signup"),
}));
vi.mock("@/app/(auth)/actions", () => ({ signIn: vi.fn(), resendConfirmation: vi.fn(), resendReset: vi.fn(), requestReset: vi.fn() }));
vi.mock("@/app/(auth)/RobotCheck", () => ({ RobotCheck: () => null }));

const { Button } = await import("@/components/ui/Button");
const { DisplayNameForm } = await import("@/components/plan/DisplayNameForm");
const { RunEnd } = await import("@/components/practice/RunEnd");
const { NotFoundBody } = await import("@/components/public/NotFoundBody");
const { default: AccountDoor } = await import("@/app/(auth)/account/page");
const { default: CoursePage } = await import("@/app/(public)/[course]/page");
const { SignInForm } = await import("@/app/(auth)/sign-in/SignInForm");

/** The words on every filled button in a run of markup, in order. */
function filled(html: string): string[] {
  return [...html.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/g)]
    .filter(([, , attrs]) => {
      const cls = (/class="([^"]*)"/.exec(attrs)?.[1] ?? "").split(/\s+/);
      if (cls.includes("pubbtn")) return !cls.includes("pubbtn-quiet");
      return ["bg-ink", "run-out-lead", "qp-check", "cp-again"].some((c) => cls.includes(c));
    })
    .map(([, , , words]) => words.replace(/<[^>]+>/g, ""));
}

const end = (correct: number, signedIn: boolean) =>
  renderToStaticMarkup(
    <RunEnd
      name="Round 1"
      correct={correct}
      answered={10}
      total={10}
      signedIn={signedIn}
      backHref="/mpre/practice"
      missesHref="/mpre/practice/misses"
    />,
  );

describe("one filled button on a screen", () => {
  it("is what `Button` draws, and `quiet` is the outline", () => {
    expect(filled(renderToStaticMarkup(<Button>Go</Button>))).toEqual(["Go"]);
    expect(filled(renderToStaticMarkup(<Button variant="quiet">Go</Button>))).toEqual([]);
  });

  it("the course page: Start reading", async () => {
    const html = renderToStaticMarkup(await CoursePage({ params: Promise.resolve({ course: "mpre" }) }));
    expect(filled(html)).toEqual(["Start reading"]);
  });

  it("the page a visitor is sent to: Create a free account", async () => {
    const html = renderToStaticMarkup(await AccountDoor({ searchParams: Promise.resolve({ next: "/mpre/today" }) }));
    expect(filled(html)).toEqual(["Create a free account"]);
  });

  it("sign-in, even with the box that sends a new link", () => {
    expect(filled(renderToStaticMarkup(<SignInForm />))).toEqual(["Sign in"]);
  });

  it("the not-found page: the way home", () => {
    expect(filled(renderToStaticMarkup(<NotFoundBody course={{ id: "mpre", name: "The MPRE" }} />))).toHaveLength(1);
  });

  it("the end of a round: the drill, or the way back when nothing was missed", () => {
    for (const signedIn of [true, false]) {
      expect(filled(end(7, signedIn))).toEqual(["Drill the 3 you missed here"]);
      expect(filled(end(10, signedIn))).toEqual(["Back to practice"]);
    }
  });

  // Settings has two saves. The plan is the main one.
  it("Settings: Save name is an outline", () => {
    const html = renderToStaticMarkup(<DisplayNameForm name={null} action={async (s) => s} />);
    expect(html).toContain("Save name");
    expect(filled(html)).toEqual([]);
  });
});

describe("the styles behind those classes", () => {
  const css = (file: string) =>
    readFileSync(`src/app/styles/${file}.css`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const body = (file: string, sel: string) =>
    new RegExp(`(?:^|\\n)\\${sel} \\{([^}]*)\\}`).exec(css(file))?.[1] ?? "";

  it.each([
    ["public", ".pubbtn"],
    ["practice", ".run-out-lead"],
    ["practice", ".qp-check"],
    ["cards", ".cp-again"],
    ["map", ".chstart"],
    ["exams", ".exam-submit"],
  ])("%s.css fills %s with ink", (file, sel) => {
    expect(body(file, sel)).toContain("background: var(--ink);");
    expect(body(file, sel)).toContain("color: var(--paper);");
  });

  it.each([
    ["public", ".pubbtn-quiet"],
    ["practice", ".run-out-quiet"],
  ])("%s.css leaves %s an outline", (file, sel) => {
    expect(body(file, sel)).toContain("background: none;");
  });

  // The front page's filled button is Start reading, so its Check is not.
  it("Check on the front page is an outline once a choice is picked", () => {
    expect(css("public")).toContain(
      ".hometry .qp-check:not(:disabled) { background: none; color: var(--ink); }",
    );
  });

  it("the offer above a page is an outline: the page has its own main action", () => {
    expect(body("practice", ".vaoffer-add")).not.toContain("background");
  });
});
