"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { t } from "@/lib/messages";
import { TURNSTILE_FIELD, type TurnstileAction } from "@/lib/turnstile-keys";
import {
  TURNSTILE_SITE_KEY as SITE_KEY,
  currentTheme,
  loadTurnstile,
  loadedTurnstile,
  type WidgetTheme,
} from "@/lib/turnstile-widget";

/**
 * The robot check (Cloudflare Turnstile; Stage 8 B, E5) inside the three
 * forms that make Supabase send an email: sign-up (and its "send the link
 * again"), the reset request, and the "send a new link" box. Not on sign-in.
 * The server action checks the token before it calls Supabase
 * (`src/lib/turnstile.ts`); this only shows the widget and posts the token.
 *
 * EXPLICIT rendering, not Turnstile's automatic kind. The automatic kind
 * looks for its placeholder once, when its script first loads; a reader who
 * moves from sign-in to sign-up inside the site gets a new placeholder the
 * script never looks at again. Here the widget is made when this mounts and
 * removed when it unmounts, on any page, however the reader arrived.
 *
 * The script loads only when one of these mounts, so no other page asks
 * Cloudflare for anything. It is loaded once and kept, and from Cloudflare's
 * own address (their docs: it must not be copied or proxied).
 *
 * The token goes in a hidden field of our own (`response-field: false`), so
 * React, not the script, owns what the form posts. A token works once, so
 * after every answer from the server (`resetKey` changes) the widget is
 * reset for a fresh one.
 *
 * Pressing the button before the check has finished: the press is stopped
 * here, in the browser, and the reader is told to wait, instead of a trip
 * to the server and back for the same sentence. Without JavaScript the form
 * still posts, with no token, and the server says the same thing.
 *
 * The theme follows the site's light/dark switch (`<html data-theme>`); a
 * change while the form is open draws the widget again in the new colours.
 *
 * With no site key in the build (a machine without the keys) nothing is
 * drawn and nothing is stopped; the server decides (it refuses in production).
 */

/** Calls `changed` whenever the site's switch changes `<html data-theme>`. */
function watchTheme(changed: () => void): () => void {
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => watch.disconnect();
}

/** The theme on `<html>` (read in the browser only). */
function browserTheme(): WidgetTheme | null {
  return currentTheme();
}

/** On the server, and while the page hydrates: no theme yet. */
function noTheme(): WidgetTheme | null {
  return null;
}

export function RobotCheck({
  action,
  resetKey,
}: {
  action: TurnstileAction;
  /** Changes on every answer from the server: time for a fresh token. */
  resetKey: unknown;
}) {
  // Types given as `as`, not `<...>`: the frame's text test reads JSX with a
  // regular expression and takes a type's angle brackets for a tag.
  const box = useRef(null as HTMLDivElement | null);
  const widget = useRef(undefined as string | undefined);
  const tokenRef = useRef("");
  const [token, setToken] = useState("");
  const [problem, setProblem] = useState(null as "wait" | "load" | null);

  const take = (value: string) => {
    tokenRef.current = value;
    setToken(value);
    if (value) setProblem(null);
  };

  // The theme now, and again whenever the switch changes it. None on the
  // server and while the page hydrates, so the widget is drawn only in the
  // browser, as before.
  const theme = useSyncExternalStore(watchTheme, browserTheme, noTheme);

  // Draw the widget (again, on a theme change); remove it on the way out.
  useEffect(() => {
    if (!SITE_KEY || !theme) return;
    let gone = false;
    let id: string | undefined;
    loadTurnstile()
      .then((api) => {
        if (gone || !box.current) return;
        id = api.render(box.current, {
          sitekey: SITE_KEY,
          action,
          theme,
          size: "flexible",
          "response-field": false,
          callback: (value: string) => take(value),
          "expired-callback": () => take(""),
          "timeout-callback": () => take(""),
          "error-callback": () => {
            take("");
            setProblem("load");
          },
        });
        widget.current = id;
      })
      .catch(() => {
        if (!gone) setProblem("load");
      });
    return () => {
      gone = true;
      take("");
      const api = loadedTurnstile();
      if (id && api) api.remove(id);
      widget.current = undefined;
    };
  }, [action, theme]);

  // A fresh token after each answer from the server (the old one is spent).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const api = loadedTurnstile();
    take("");
    if (widget.current && api) api.reset(widget.current);
  }, [resetKey]);

  // Stop a press that comes before the check has finished. A native listener
  // on the form runs before React's own, and React leaves a form action alone
  // when the submit event has already been stopped.
  useEffect(() => {
    if (!SITE_KEY) return;
    const form = box.current?.closest("form");
    if (!form) return;
    const guard = (e: SubmitEvent) => {
      if (tokenRef.current) return;
      e.preventDefault();
      setProblem((p) => (p === "load" ? p : "wait"));
    };
    form.addEventListener("submit", guard);
    return () => form.removeEventListener("submit", guard);
  }, []);

  if (!SITE_KEY) return null;
  return (
    <div className="flex flex-col gap-2">
      <div ref={box} className="robotcheck" data-testid="robot-check" />
      <input type="hidden" name={TURNSTILE_FIELD} value={token} />
      {problem && (
        <p role="alert" className="font-mono text-12 text-sig-deep">
          {t(problem === "load" ? "auth.robot.loadFailed" : "auth.robot.missing")}
        </p>
      )}
    </div>
  );
}
