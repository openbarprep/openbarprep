"use client";

/**
 * The mark on the contents rail: which line the reader is currently inside.
 *
 * A product page is one file, six to twenty-four sections long, and the rail
 * beside it lists all of them. Without this the rail is a table of contents
 * you read once; with it, it is a place on the page — and it is the same
 * grammar the practice runner uses for the row you chose, a `--sig` slug at
 * the left edge, which makes it the one amber mark on an otherwise grey
 * public page.
 *
 * What it does NOT do is take over navigation. It adds an attribute and takes
 * it away again: the rail's links are the browser's own anchors before this
 * component loads, during it, and after it. Clicking one, tabbing to one, or
 * arriving on the page with a `#hash` all work with the JavaScript switched
 * off, which is the point of rendering the rail on the server.
 *
 * `IntersectionObserver`, no library, one observer. A browser without it (or
 * a page whose rail did not render) gets nothing, silently, which is the rail
 * exactly as it was.
 *
 * Motion is a stylesheet's business, not this file's: the slug's fade is
 * behind `prefers-reduced-motion: no-preference` in `products.css`, so a
 * reader who has asked for stillness gets the mark and not the crossfade.
 */

import { useEffect } from "react";

/**
 * The band of the window a reader is reading in: below the shell's sticky
 * 64px header (plus the 24px the rail's own top uses), and down to the top
 * third. A section is "the one you are inside" when its box reaches into
 * that band — not when any part of it is on screen, which on a page of short
 * sections would be four of them at once.
 */
const BAND = "-88px 0px -66% 0px";

export function ContentsSpy() {
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const list = document.querySelector(".prod-rail .prod-toc");
    if (!list) return;

    // The rail's links, paired with what each one points at. A link whose
    // target is missing is skipped rather than guessed at.
    const pairs: [Element, HTMLAnchorElement][] = [];
    for (const a of list.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
      const id = decodeURIComponent(a.getAttribute("href")!.slice(1));
      const target = id ? document.getElementById(id) : null;
      if (target) pairs.push([target, a]);
    }
    if (!pairs.length) return;

    const link = new Map(pairs);
    const order = pairs.map(([target]) => target);
    const inside = new Set<Element>();
    let marked: HTMLAnchorElement | null = null;

    function clear() {
      if (!marked) return;
      marked.removeAttribute("aria-current");
      marked.parentElement?.removeAttribute("data-here");
      marked = null;
    }

    function mark() {
      // Nothing in the band happens between two sections and at the two ends
      // of the page. The honest answer there is the last section the reader
      // was in, not no section at all — a mark that blinks out every time a
      // heading crosses the line is worse than no mark.
      if (!inside.size) return;
      const here = order.find((el) => inside.has(el));
      const next = here ? (link.get(here) ?? null) : null;
      if (next === marked) return;
      clear();
      marked = next;
      if (!marked) return;
      marked.setAttribute("aria-current", "true");
      marked.parentElement?.setAttribute("data-here", "");
    }

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) inside.add(e.target);
          else inside.delete(e.target);
        }
        mark();
      },
      { rootMargin: BAND },
    );
    for (const target of order) io.observe(target);

    return () => {
      io.disconnect();
      clear();
    };
  }, []);

  return null;
}
