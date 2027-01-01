/**
 * The header's Sign in link comes back to the page the reader is on NOW (W9
 * in the December audit). The layout that draws the header is kept while a
 * reader moves from page to page, so a link worked out there stayed the first
 * page opened. Here the header is drawn once and the address changes under it.
 */
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";

let path: string | null = "/mpre/chapters";
const listeners = new Set<() => void>();
const go = (to: string | null) => {
  path = to;
  listeners.forEach((tell) => tell());
};
vi.mock("next/navigation", () => ({
  usePathname: () =>
    useSyncExternalStore(
      (tell) => {
        listeners.add(tell);
        return () => listeners.delete(tell);
      },
      () => path,
    ),
}));

const { Header } = await import("@/components/shell/Header");
const { ShellProvider } = await import("@/components/shell/ShellState");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let box: HTMLDivElement;

function mount(userInitials: string | null) {
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
  act(() =>
    root!.render(
      <ShellProvider initialCollapsed={false} initialTheme="light">
        <Header course="mpre" courseName="The MPRE, Complete" countdown={null} userInitials={userInitials} />
      </ShellProvider>,
    ),
  );
}

afterEach(() => {
  act(() => root?.unmount());
  box.remove();
  path = "/mpre/chapters";
});

const signIn = () =>
  [...box.querySelectorAll("a")].find((a) => a.textContent === "Sign in")?.getAttribute("href");

describe("the header, signed out", () => {
  it("sends Sign in back to the page on screen, after moving about too", () => {
    mount(null);
    expect(signIn()).toBe("/sign-in?next=%2Fmpre%2Fchapters");
    act(() => go("/mpre/practice/rounds/1"));
    expect(signIn()).toBe("/sign-in?next=%2Fmpre%2Fpractice%2Frounds%2F1");
    act(() => go(null));
    expect(signIn()).toBe("/sign-in");
  });

  it("says nothing about an exam date, which only a reader can set", () => {
    mount(null);
    expect(box.textContent).not.toContain("exam date");
    expect(box.querySelector('a[href="/mpre/settings"]')).toBeNull();
  });

  it("still says it to a reader with no date", () => {
    mount("ER");
    expect(box.textContent).toContain("Set your exam date in Settings");
  });
});
