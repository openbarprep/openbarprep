/**
 * The browser half of the robot check's plumbing (Cloudflare Turnstile;
 * Stage 8 B, E5): the site key, the script loader and the theme, for
 * `src/app/(auth)/RobotCheck.tsx`. Client-only; nothing here is secret.
 */

export type WidgetTheme = "light" | "dark";

export type TurnstileApi = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string | undefined;
  reset: (id: string) => void;
  remove: (id: string) => void;
};

type TurnstileWindow = Window & {
  turnstile?: TurnstileApi;
  __obrTurnstileReady?: () => void;
};

/** Inlined by the build, like every NEXT_PUBLIC_ value. Empty means "no widget". */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

/** Cloudflare's address, exactly: their docs say the file must not be copied or proxied. */
export const TURNSTILE_SCRIPT =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__obrTurnstileReady";

let loading: Promise<TurnstileApi> | null = null;

/** The script's API if it is already on the page. */
export function loadedTurnstile(): TurnstileApi | undefined {
  return (window as TurnstileWindow).turnstile;
}

/**
 * The Turnstile script, added to the page the first time a widget needs it
 * and shared by every widget after that. A failed load (a blocker, no
 * network) is forgotten, so the next widget tries again.
 */
export function loadTurnstile(): Promise<TurnstileApi> {
  const w = window as TurnstileWindow;
  if (w.turnstile) return Promise.resolve(w.turnstile);
  if (loading) return loading;
  loading = new Promise<TurnstileApi>((resolve, reject) => {
    w.__obrTurnstileReady = () =>
      w.turnstile ? resolve(w.turnstile) : reject(new Error("turnstile api missing"));
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT;
    script.async = true;
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error("turnstile script did not load"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** The site's light/dark choice as painted on `<html data-theme>`. */
export function currentTheme(): WidgetTheme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}
