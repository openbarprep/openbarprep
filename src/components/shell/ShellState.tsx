"use client";

import { createContext, useContext, useState, useSyncExternalStore } from "react";

type Shell = { collapsed: boolean; toggleCollapsed: () => void; theme: "light" | "dark"; toggleTheme: () => void };

const Ctx = createContext<Shell | null>(null);

/** Nothing to listen to: only this shell changes the theme on study pages. */
function noChanges(): () => void {
  return () => {};
}

/** The theme actually painted on `<html>`, read in the browser only. */
function paintedTheme(): "light" | "dark" | null {
  const painted = document.documentElement.dataset.theme;
  return painted === "light" || painted === "dark" ? painted : null;
}

/** On the server, and while the page hydrates: the cookie's theme decides. */
function notPainted(): "light" | "dark" | null {
  return null;
}

function save(key: string, value: string) {
  void fetch("/api/prefs", { method: "POST", body: JSON.stringify({ key, value }) }).catch(() => {});
}

export function ShellProvider({
  initialCollapsed,
  initialTheme,
  children,
}: {
  initialCollapsed: boolean;
  initialTheme: "light" | "dark";
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  // The pre-paint script may have resolved the theme from the OS before any
  // cookie existed, so trust what is actually painted on <html>: the
  // cookie's theme in the server's markup and while the page hydrates, the
  // painted one straight after (React's `useSyncExternalStore`), and the
  // reader's own once they press the switch.
  const painted = useSyncExternalStore(noChanges, paintedTheme, notPainted);
  const [chosen, setChosen] = useState<"light" | "dark" | null>(null);
  const theme = chosen ?? painted ?? initialTheme;
  const toggleCollapsed = () => {
    const v = !collapsed;
    setCollapsed(v);
    save("obr-shell", v ? "collapsed" : "expanded");
  };
  const toggleTheme = () => {
    const v = theme === "dark" ? "light" : "dark";
    setChosen(v);
    document.documentElement.dataset.theme = v;
    save("obr-theme", v);
  };
  return <Ctx.Provider value={{ collapsed, toggleCollapsed, theme, toggleTheme }}>{children}</Ctx.Provider>;
}

export function useShell() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useShell outside ShellProvider");
  return c;
}
