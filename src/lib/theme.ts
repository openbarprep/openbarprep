/**
 * The reader's light or dark choice, in the two places it is applied.
 *
 * 1. `themeInitScript`, inlined in the root layout's `<head>`, runs before the
 *    first paint of every server-drawn page: the cookie if there is one, the
 *    system setting if not, written to `<html data-theme>`.
 * 2. `applyStoredTheme()` does the same thing from inside React, for the one
 *    kind of page that never runs that script: a 404 (and an error page). Next
 *    sends those as its bare error shell (`<html id="__next_error__">`) and
 *    draws the page in the browser afterwards, and a `<script>` that React
 *    puts into the page is never run. So a dark-mode reader who hit a bad
 *    link got a white page (F2-11 in the October audit).
 *
 * The two must agree. `tests/app/theme.test.ts` runs both against the same
 * cookies and system settings and compares what they wrote.
 */

export type Theme = "light" | "dark";

export const themeInitScript = `(function () {
  try {
    var match = document.cookie.match(/(?:^|; )obr-theme=([^;]*)/);
    var theme = match ? decodeURIComponent(match[1]) : null;
    if (theme !== "dark" && theme !== "light") {
      theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
      document.cookie = "obr-theme=" + theme + "; path=/; max-age=31536000; samesite=lax";
    }
    document.documentElement.dataset.theme = theme;
  } catch (e) {}
})();`;

/**
 * What `themeInitScript` does, for a page where it did not run. Leaves a
 * theme that is already painted alone, and answers the one now on `<html>`.
 */
export function applyStoredTheme(): Theme {
  const root = document.documentElement;
  const painted = root.dataset.theme;
  if (painted === "light" || painted === "dark") return painted;
  let theme: Theme = "light";
  try {
    const match = document.cookie.match(/(?:^|; )obr-theme=([^;]*)/);
    const saved = match ? decodeURIComponent(match[1]) : null;
    if (saved === "dark" || saved === "light") {
      theme = saved;
    } else {
      theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
      document.cookie = `obr-theme=${theme}; path=/; max-age=31536000; samesite=lax`;
    }
  } catch {
    // Blocked cookies or no matchMedia: the light page, as the script does.
  }
  root.dataset.theme = theme;
  return theme;
}

/** Paint the choice and keep it, the same way the study shell does. */
export function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  void fetch("/api/prefs", {
    method: "POST",
    body: JSON.stringify({ key: "obr-theme", value: theme }),
  }).catch(() => {});
}
