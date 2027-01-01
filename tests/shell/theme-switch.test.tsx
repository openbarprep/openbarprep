// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { Header } from "@/components/shell/Header";
import { ShellProvider, useShell } from "@/components/shell/ShellState";
import { PublicThemeSwitch } from "@/components/shell/ThemeSwitch";

/**
 * The dark-mode switch (F2-06, F2-25) and the exam-date line beside it
 * (F2-05), from the October audit.
 *
 * The switch's name is the word on screen, "Dark", and nothing else: a
 * voice-control reader says what they see. Whether dark is on is
 * `aria-pressed`, not a change of word.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function header(theme: "light" | "dark", countdown: { label: string; days: number } | null = null) {
  return renderToStaticMarkup(
    <ShellProvider initialCollapsed={false} initialTheme={theme}>
      <Header
        course="mpre"
        courseName="The MPRE, Complete"
        countdown={countdown}
        userInitials="ER"
      />
    </ShellProvider>,
  );
}

describe("the course header's theme switch", () => {
  it("is named by its word alone, with no hidden label", () => {
    const html = header("light");
    expect(html).toMatch(/<button type="button" aria-pressed="false"[^>]*>Dark<\/button>/);
    expect(html).not.toContain("aria-label=\"Toggle theme\"");
    expect(html).not.toContain(">Light<");
  });

  it("is pressed when the dark page is on, and keeps its word", () => {
    const html = header("dark");
    expect(html).toMatch(/<button type="button" aria-pressed="true"[^>]*>Dark<\/button>/);
    // Pressed shows on screen as well as to a screen reader.
    expect(html).toContain("aria-pressed:underline");
  });
});

describe("the exam-date line", () => {
  it("is a link to Settings, in the header's grey", () => {
    const html = header("light");
    expect(html).toMatch(
      /<a class="hidden font-mono text-12 text-g600[^"]*" href="\/mpre\/settings">Set your exam date in Settings<\/a>/,
    );
    expect(html).not.toContain("text-g500");
  });

  it("gives way to the countdown once there is a date", () => {
    const html = header("light", { label: "MPRE", days: 60 });
    expect(html).not.toContain("Set your exam date");
  });
});

describe("the public switch", () => {
  let root: Root | null = null;
  let box: HTMLDivElement | null = null;
  const posted: string[] = [];

  function mount(initial?: "light" | "dark") {
    box = document.createElement("div");
    document.body.appendChild(box);
    root = createRoot(box);
    act(() => root!.render(<PublicThemeSwitch initial={initial} className="pubtheme" />));
    return box.querySelector("button")!;
  }

  afterEach(() => {
    act(() => root?.unmount());
    box?.remove();
    root = null;
    box = null;
    posted.length = 0;
    delete document.documentElement.dataset.theme;
    document.cookie = "obr-theme=; path=/; max-age=0";
    vi.unstubAllGlobals();
  });

  function stubFetch() {
    vi.stubGlobal("fetch", (_url: string, init: { body: string }) => {
      posted.push(init.body);
      return Promise.resolve(new Response(null, { status: 204 }));
    });
  }

  it("follows the theme already painted on the page", () => {
    document.documentElement.dataset.theme = "dark";
    const button = mount();
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.textContent).toBe("Dark");
  });

  it("paints the saved theme where the pre-paint script never ran (the 404)", () => {
    document.cookie = "obr-theme=dark; path=/";
    const button = mount();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(button.getAttribute("aria-pressed")).toBe("true");
  });

  it("switches the page and keeps the choice", () => {
    stubFetch();
    document.documentElement.dataset.theme = "light";
    const button = mount("light");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    act(() => button.click());
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(posted).toEqual([JSON.stringify({ key: "obr-theme", value: "dark" })]);
    act(() => button.click());
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });
});

/**
 * The study shell's theme (5 Nov lint-rules work): the server draws the
 * theme its cookie named, the pre-paint script may have painted another one
 * from the system setting before any cookie existed, and the shell trusts
 * what is actually painted on `<html>`.
 */
describe("the study shell's theme", () => {
  let root: Root | null = null;
  let box: HTMLDivElement | null = null;
  const posted: string[] = [];

  /** The smallest reader of the shell: the switch's pressed state. */
  function Probe() {
    const { theme, toggleTheme } = useShell();
    return (
      <button type="button" aria-pressed={theme === "dark"} onClick={toggleTheme}>
        Dark
      </button>
    );
  }

  function shell(initialTheme: "light" | "dark") {
    return (
      <ShellProvider initialCollapsed={false} initialTheme={initialTheme}>
        <Probe />
      </ShellProvider>
    );
  }

  afterEach(() => {
    act(() => root?.unmount());
    box?.remove();
    root = null;
    box = null;
    posted.length = 0;
    delete document.documentElement.dataset.theme;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("draws the cookie's theme on the server, then follows the theme painted on the page", () => {
    // No cookie yet: the server drew light; the pre-paint script painted dark.
    const html = renderToString(shell("light"));
    expect(html).toContain('aria-pressed="false"');
    document.documentElement.dataset.theme = "dark";
    box = document.createElement("div");
    box.innerHTML = html;
    document.body.appendChild(box);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    act(() => {
      root = hydrateRoot(box!, shell("light"));
    });
    expect(errors).not.toHaveBeenCalled();
    expect(box.querySelector("button")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the server's theme when the page has none painted", () => {
    box = document.createElement("div");
    document.body.appendChild(box);
    root = createRoot(box);
    act(() => root!.render(shell("dark")));
    expect(box.querySelector("button")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("switches the page and keeps the choice", () => {
    vi.stubGlobal("fetch", (_url: string, init: { body: string }) => {
      posted.push(init.body);
      return Promise.resolve(new Response(null, { status: 204 }));
    });
    document.documentElement.dataset.theme = "light";
    box = document.createElement("div");
    document.body.appendChild(box);
    root = createRoot(box);
    act(() => root!.render(shell("light")));
    const button = box.querySelector("button")!;
    expect(button.getAttribute("aria-pressed")).toBe("false");
    act(() => button.click());
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(posted).toEqual([JSON.stringify({ key: "obr-theme", value: "dark" })]);
    act(() => button.click());
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });
});
