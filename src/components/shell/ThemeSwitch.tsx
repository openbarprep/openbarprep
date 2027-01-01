"use client";

import { useLayoutEffect, useState } from "react";
import { applyStoredTheme, setTheme, type Theme } from "@/lib/theme";
import { t } from "@/lib/messages";

/**
 * The dark-mode switch: one word, "Dark", that is pressed while the dark page
 * is on (F2-06 in the October audit).
 *
 * It used to print the theme it would switch TO ("Dark", then "Light") under
 * the hidden name "Toggle theme". A voice-control reader who said "click
 * Dark" got nothing, because the name did not contain the word on screen, and
 * nobody using a screen reader was told which theme was on. Now the word on
 * screen is the whole name, it never changes, and `aria-pressed` says whether
 * dark is on. On screen, pressed is ink with an underline: the study header
 * says so in its classes, the public bar in `.pubtheme` (public.css).
 */
export function ThemeSwitch({
  dark,
  onToggle,
  className,
}: {
  dark: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={dark}
      className={className}
    >
      {t("header.dark")}
    </button>
  );
}

/**
 * The same switch where there is no study shell to hold the theme: the public
 * bar, the 404 and the error page (F2-25, F2-11). It keeps its own state.
 *
 * `initial` is what the server read off the cookie, so the first paint is
 * right; with none (the 404 and the error page draw no cookie) it starts
 * light and corrects itself before the browser paints. On those two pages it
 * is also what applies the reader's theme at all: see `applyStoredTheme`.
 */
export function PublicThemeSwitch({
  initial,
  className,
}: {
  initial?: Theme;
  className?: string;
}) {
  const [theme, setLocal] = useState<Theme>(initial ?? "light");
  // Before paint, so a dark reader never sees the light page first.
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- on a 404 this is what paints the stored theme on <html> at all (no pre-paint script ran there), and the switch must show it before the first paint; only a layout effect runs at that moment
    setLocal(applyStoredTheme());
  }, []);
  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setLocal(next);
    setTheme(next);
  };
  return <ThemeSwitch dark={theme === "dark"} onToggle={toggle} className={className} />;
}
