"use client";

/**
 * The last-resort page: what Next shows when the root layout itself throws,
 * where `error.tsx` cannot help because it renders inside that layout
 * (audit finding F4, D7 in the October fix plan). Without it the reader gets
 * Next's bare default.
 *
 * It replaces the whole document, so it brings its own `<html>` and `<body>`,
 * and its styling is inline on purpose: if the layout is broken, the
 * stylesheet and fonts may be too. `color-scheme` lets the browser pick light
 * or dark text and background to match the reader's setting. A plain `<a>`,
 * not `Link`, for the way home: the client router may be what broke. No site
 * name, so the October rename has nothing to change here.
 */

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const button = {
    font: "inherit",
    padding: "10px 18px",
    border: "1px solid currentColor",
    borderRadius: 6,
    background: "transparent",
    color: "inherit",
    cursor: "pointer",
    textDecoration: "none",
  } as const;

  return (
    <html lang="en">
      <head>
        <title>Something went wrong</title>
      </head>
      <body
        style={{
          margin: 0,
          colorScheme: "light dark",
          fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif",
          lineHeight: 1.5,
        }}
      >
        <main
          id="main"
          style={{ maxWidth: 560, margin: "0 auto", padding: "96px 16px" }}
        >
          <p style={{ fontSize: 13, letterSpacing: "0.08em", textTransform: "uppercase" }}>
            Error
          </p>
          <h1 style={{ fontSize: 32, margin: "8px 0 24px" }}>Something went wrong.</h1>
          <p>Reload the page, or go back to the home page.</p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 24 }}>
            {/* Filled, the page's one main action, in the browser's own two
                colours: this page has none of the site's styles. */}
            <button
              type="button"
              style={{ ...button, background: "CanvasText", borderColor: "CanvasText", color: "Canvas" }}
              onClick={() => reset()}
            >
              Try again
            </button>
            {/* A full page load on purpose; see the note at the top. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" style={button}>
              Back to the home page
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
