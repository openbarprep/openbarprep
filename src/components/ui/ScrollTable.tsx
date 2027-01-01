"use client";

/**
 * A wide table, in its own horizontally scrollable box (P1 in the pre-beta
 * audit).
 *
 * Without this, a four or five column table either forces the whole page
 * wider on a phone or gets squeezed down until its words slice in two —
 * section 13.2.5 was the worst of it, and 8.3, 23.1.1 and the schedules page
 * had the same problem. The fix is the box scrolling sideways on its own,
 * with a 560px floor on the table on phones (in reader.css) so its columns
 * stay wide enough to read while the words in them still wrap.
 *
 * The "scroll for more" hint only earns its place once there really is more
 * to scroll to. A `ResizeObserver` is the only reliable way to know that — a
 * table's rendered width depends on its content and the reader's own font
 * size, neither of which CSS alone can compare against the box holding it.
 * Server-rendered markup has no hint at all, which is the correct state
 * before this component's effect has had a chance to run.
 *
 * A box that scrolls is a box a keyboard reader has to be able to scroll
 * (F2-09 in the October audit). So once it really is wider than the column,
 * it takes a tab stop, and a role and a name so a screen reader can say what
 * it is: "Table, scrolls sideways". A table that fits gets none of the three,
 * so it adds no stop that does nothing; that is also the server's markup, and
 * so the PDF builder's (it renders tables through here) is unchanged.
 *
 * Fix round 1 of Stage 7 part 1: in the reading column the box also has a
 * height limit (reader.css), so a long table (7.3.3 ran about 6,600px)
 * scrolls down inside it with its column headings held at the top. A box
 * that scrolls down is a box the keyboard must reach too, so the tab stop
 * now follows either direction; the name says which. The hint moved above
 * the table, where a phone reader sees it before scrolling past the first
 * row, and is worded for the device, like the diagrams' "Tap to enlarge".
 *
 * The table box hint (17 Oct 2026, 8.3.1): a box that scrolls DOWN said
 * nothing either. On a laptop 8.3.1's table ran about 8,600px in a 640px
 * box, so two rows showed, and macOS hides scroll bars, so the reader had no
 * sign there was more. Two signs now:
 *  - the hint line above the table also shows when the box scrolls down
 *    ("more rows"), and says both when it scrolls both ways;
 *  - a soft fade (`.tbl-fade`) over the bottom of the box while there are
 *    more rows below its visible bottom. It goes once the reader reaches the
 *    end and comes back on scrolling up. It is drawn outside the box, as the
 *    box's own sibling, so it does not scroll with the rows; it never takes
 *    a click (reader.css), never covers the held column headings (too short
 *    a box gets none), sits clear of the box's own scroll bars, and stands
 *    aside while anything inside the box shows a focus ring (reader.css).
 *    RowExamples keeps an opened example above it.
 * Both are client-only, like the sideways hint, so the server's markup (and
 * the PDFs') is unchanged.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";

/** How tall the bottom fade is, in px (RowExamples measures the drawn fade). */
export const FADE_PX = 48;

type Fade = { on: boolean; bottom: number; right: number; left: number };

export function ScrollTable({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  const [tall, setTall] = useState(false);
  const [fade, setFade] = useState<Fade | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      const w = el.scrollWidth > el.clientWidth + 1;
      const t = el.scrollHeight > el.clientHeight + 1;
      setWide(w);
      setTall(t);
      // The fade: only on a box that scrolls down, only while rows lie below
      // its visible bottom, and only when the box has room for it under the
      // held column headings.
      const head = el.querySelector("thead")?.getBoundingClientRect().height ?? 0;
      const roomy = el.clientHeight - head >= FADE_PX * 2;
      if (!t || !roomy) {
        setFade(null);
        return;
      }
      const more = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      // Clear of the box's border and of any scroll bar it draws.
      const bottom = Math.max(0, el.offsetHeight - el.clientHeight - el.clientTop);
      const right = Math.max(0, el.offsetWidth - el.clientWidth - el.clientLeft);
      const left = el.clientLeft;
      setFade((now) =>
        now && now.on === more && now.bottom === bottom && now.right === right && now.left === left
          ? now
          : { on: more, bottom, right, left },
      );
    };
    check();
    // The box's own size, and the table's (a row opening makes it taller).
    const ro = new ResizeObserver(check);
    ro.observe(el);
    for (const child of Array.from(el.children)) ro.observe(child);
    el.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, []);

  const scrolls = wide || tall;
  const label = wide && tall ? "Table, scrolls sideways and down" : wide ? "Table, scrolls sideways" : "Table, scrolls down";
  const hint =
    wide && tall
      ? { touch: "Swipe inside the table for more rows and columns", mouse: "Scroll inside the table for more rows and columns" }
      : wide
        ? { touch: "Swipe sideways for more columns", mouse: "Scroll sideways for more columns" }
        : tall
          ? { touch: "Swipe inside the table for more rows", mouse: "Scroll inside the table for more rows" }
          : null;

  return (
    <div className="tbl">
      {hint && (
        <p className="tbl-hint" aria-hidden="true">
          <span className="tbl-hint-touch">{hint.touch}</span>
          <span className="tbl-hint-mouse">{hint.mouse}</span>
        </p>
      )}
      <div
        className="tbl-scroll"
        ref={ref}
        tabIndex={scrolls ? 0 : undefined}
        role={scrolls ? "region" : undefined}
        aria-label={scrolls ? label : undefined}
      >
        {children}
      </div>
      {fade && (
        <div
          className={fade.on ? "tbl-fade tbl-fade-on" : "tbl-fade"}
          aria-hidden="true"
          style={{ height: FADE_PX, bottom: fade.bottom, right: fade.right, left: fade.left }}
        />
      )}
    </div>
  );
}
