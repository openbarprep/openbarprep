// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { applyStoredTheme, themeInitScript } from "@/lib/theme";

/**
 * The two copies of the theme rule agree (F2-11 in the October audit).
 *
 * `themeInitScript` runs before paint on every server-drawn page. The 404 and
 * the error page never run it (Next sends them as its bare error shell and a
 * script React inserts is never run), so `applyStoredTheme` does the same job
 * from inside React. Same cookie, same system setting: same theme, same
 * cookie written back.
 */

function clearCookies() {
  for (const part of document.cookie.split("; ")) {
    const name = part.split("=")[0];
    if (name) document.cookie = `${name}=; path=/; max-age=0`;
  }
}

function systemDark(dark: boolean) {
  vi.stubGlobal(
    "matchMedia",
    (q: string) => ({ matches: dark && q.includes("dark") }) as MediaQueryList,
  );
  window.matchMedia = globalThis.matchMedia;
}

function runScript() {
  // The string the root layout inlines, run the way the browser runs it.
  new Function(themeInitScript)();
}

const CASES: { name: string; cookie: string | null; dark: boolean }[] = [
  { name: "a saved dark", cookie: "dark", dark: false },
  { name: "a saved light", cookie: "light", dark: true },
  { name: "nothing saved, a dark system", cookie: null, dark: true },
  { name: "nothing saved, a light system", cookie: null, dark: false },
  { name: "a cookie that is neither", cookie: "purple", dark: true },
];

afterEach(() => {
  clearCookies();
  delete document.documentElement.dataset.theme;
  vi.unstubAllGlobals();
});

describe("the pre-paint script and applyStoredTheme", () => {
  it.each(CASES)("agree on $name", ({ cookie, dark }) => {
    const results: { theme: string | undefined; cookie: string }[] = [];
    for (const run of [runScript, applyStoredTheme]) {
      clearCookies();
      delete document.documentElement.dataset.theme;
      if (cookie) document.cookie = `obr-theme=${cookie}; path=/`;
      systemDark(dark);
      run();
      results.push({ theme: document.documentElement.dataset.theme, cookie: document.cookie });
    }
    expect(results[1]).toEqual(results[0]);
    expect(["light", "dark"]).toContain(results[0].theme);
  });

  it("leaves a theme already painted alone, and answers it", () => {
    document.documentElement.dataset.theme = "dark";
    document.cookie = "obr-theme=light; path=/";
    expect(applyStoredTheme()).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
