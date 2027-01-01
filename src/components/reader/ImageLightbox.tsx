"use client";

/**
 * A chapter diagram, tappable to open at full size (P2 in the pre-beta
 * audit).
 *
 * The book's drawings are SVGs about 600 units wide, and inline on a phone
 * they either shrink small enough that a label reads at five pixels or they
 * do not fit the column at all — chapter 6's diagram was the worst of it.
 * Tapping the inline image opens the same file in a full-screen overlay, up
 * to the width of the viewport, with the browser's own pinch zoom left
 * switched on rather than fought (no `touch-action` here stops it, and
 * nothing in the page sets a restrictive viewport meta).
 *
 * Dependency-free: a fixed overlay in the same tree, no portal, no library.
 * Escape and a tap on the backdrop both close it. The overlay holds exactly
 * one control — the close button — so trapping focus on it is enough: it
 * takes focus the moment the overlay opens, Tab and Shift+Tab both land back
 * on it while the overlay is open, and focus returns to the diagram's own
 * button once it closes — and only then. `open` is also false on the first
 * render, so without the `wasOpen` check the page jumped down to the diagram
 * the moment it loaded (F2-01 in the October audit).
 *
 * On a phone the overlay shows the drawing wider than the screen, in a pane
 * the reader drags around (old B4), and a short hint under the inline image
 * says it can be enlarged at all (reader.css).
 *
 * On anything wider (9 October) the drawing grows to fill about 90% of the
 * window's width or height, whichever it meets first. It used to stop at the
 * file's own size, 624px against 531px inline at 1280: hardly bigger. CSS
 * cannot scale an image up to "contain" without knowing its shape, so the
 * shape is read off the inline image when the overlay opens and handed to
 * reader.css as `--ar`. Until it is known the overlay sizes as it did.
 */

import { useEffect, useRef, useState, type CSSProperties } from "react";

export function ImageLightbox({ src, alt }: { src?: string; alt?: string }) {
  const [open, setOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  // The drawing's width over its height, read when the overlay opens.
  const [ratio, setRatio] = useState<number | null>(null);
  const openOverlay = () => {
    const img = openerRef.current?.querySelector("img");
    const w = img?.naturalWidth ?? 0;
    const h = img?.naturalHeight ?? 0;
    setRatio(w > 0 && h > 0 ? w / h : null);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        return;
      }
      // One control in the overlay, so every Tab lands back on it.
      if (e.key === "Tab") {
        e.preventDefault();
        closeRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      return;
    }
    if (wasOpen.current) openerRef.current?.focus();
  }, [open]);

  if (!src) return null;

  return (
    <>
      <button
        type="button"
        className="reader-img-btn"
        onClick={openOverlay}
        ref={openerRef}
      >
        {/* A chapter diagram is course content, not a Next.js image asset. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt ?? ""} />
        <span className="reader-img-hint reader-img-hint-touch">Tap to enlarge</span>
        <span className="reader-img-hint reader-img-hint-mouse">Click to enlarge</span>
      </button>
      {/* A span, not a div: react-markdown puts the image inside a <p>, and a
          div there is invalid HTML (React warned on every open). Its
          children are a button and an img, both allowed in a span. */}
      {open && (
        <span
          className="img-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={alt || "Diagram, full size"}
          onClick={() => setOpen(false)}
        >
          <button
            type="button"
            className="img-overlay-close"
            onClick={() => setOpen(false)}
            ref={closeRef}
          >
            Close
          </button>
          {/* Same file shown larger. Stopping the click here keeps a tap ON the
              drawing from closing the overlay; only the backdrop does. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={alt ?? ""}
            className="img-overlay-img"
            style={ratio ? ({ "--ar": ratio } as CSSProperties) : undefined}
            onClick={(e) => e.stopPropagation()}
          />
        </span>
      )}
    </>
  );
}
