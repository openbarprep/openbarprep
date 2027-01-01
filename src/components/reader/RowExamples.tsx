"use client";

/**
 * Tappable table rows (Stage 7 part 2): on a reading screen, a side-by-side
 * table followed by a ROW EXAMPLES list (`src/lib/content/row-examples.ts`)
 * lets the reader open each row's example under the row.
 *
 * Three pieces, sharing one state through a context:
 *  - `RowExampleTable` wraps the table: which row is open (one at a time),
 *    and whether the script has run yet.
 *  - `RowToggleCell` is a row's first cell. Once the script has run it holds
 *    a real button: Tab reaches it, Enter and Space press it, and it says
 *    whether its example is open (`aria-expanded`) and which row holds it
 *    (`aria-controls`).
 *  - `RowExampleRow` is the row, plus a panel row under it with the example
 *    and a link to the section that teaches the row's rule.
 *
 * Before the script runs (and so in the server's markup) nothing here is a
 * button: the table is the plain table, and the examples print below it as
 * the plain list the book wrote. A button that does nothing until a script
 * arrives is worse than no button. Once the script runs, the list goes and
 * the buttons come.
 *
 * Opening a row must not move the page. Opening the first row moves nothing
 * above the button anyway. Opening a second row closes the first, and if the
 * first was above it, everything below the first panel (the pressed button
 * included) would jump up by that panel's height. So the button's place on
 * the screen is measured before the change and again after it, before the
 * browser paints, and any difference is scrolled back: the table's own box
 * first (it scrolls down inside itself on a laptop), then the window. Focus
 * is left where the press put it, on the button.
 *
 * Then, on a laptop, if the opened example sits below the visible part of
 * the table's box, the box (never the page) scrolls just far enough to show
 * it (`revealPanel`, fix round 1).
 */

import {
  Children,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ScrollTable } from "@/components/ui/ScrollTable";

type RowState = {
  ready: boolean;
  open: number | null;
  cols: number;
  examples: ReactNode[];
  panelId: (row: number) => string;
  cardId: (row: number) => string;
  toggle: (row: number, button: HTMLElement) => void;
};

const RowContext = createContext<RowState | null>(null);

/** "/mpre/chapters/7/7.3.1" -> "7.3.1", the number the link names. */
export function sectionNumber(href: string): string {
  return href.split("/").filter(Boolean).pop() ?? "";
}

/**
 * Fix round 1 of Stage 7 part 2: on a laptop the table's box is at most 80%
 * of the screen tall, and a row of the five-column may-or-must table can be
 * 300 to 900px tall, so a row's example often opened below the bottom of the
 * box and the reader saw nothing happen. So once a row opens, the box (only
 * the box, never the page) scrolls down just far enough to show the example
 * and its link, and never so far that the top of the example slides under
 * the column headings held at the top of the box. If the example is already
 * in view, nothing moves. The pressed button may move up inside the box;
 * focus stays on it. Smooth, unless the reader has asked for less motion.
 * "In view" means inside the part of the box the reader can see: under the
 * column headings and under the site's top bar, and above both the box's
 * bottom (less its fade, below) and the window's bottom.
 * On a phone the panel row is not drawn (the example opens inside the card,
 * right under its title), so this does nothing there.
 * The table box hint (17 Oct 2026): while rows lie below, `ScrollTable`
 * draws a soft fade over the bottom of the box. The example is brought up
 * clear of it, so the fade never covers the example or its link; at the end
 * of the table the fade is gone and the box cannot scroll further anyway.
 * It works on any element inside the box: when a row closes, it is given
 * the pressed button, so that button too ends clear of the fade.
 * Check round 2 of the table box hint: the room kept clear for the fade
 * counts only while the fade shows (it stands aside while anything inside
 * the box shows a focus ring, as after a key press), and it never lifts the
 * pressed button (`pressed`, when a row opens) above the headings line. Where
 * the box cannot lift the example clear of the fade without doing that (a
 * tall row pressed low in the box), it lifts only as far as the button
 * allows and the fade stands aside instead, until the reader scrolls the
 * example clear of it or the row closes. Check round 3: the same whenever
 * an opened example would end under the fade, whether or not the box moves
 * and whether or not a focus ring hides the fade for now; the fade never
 * sits over an opened example. Returns what puts the fade back.
 */
function revealPanel(panel: HTMLElement | null, pressed?: HTMLElement): (() => void) | undefined {
  if (!panel || panel.getClientRects().length === 0) return; // not drawn
  const box = panel.closest(".tbl-scroll");
  if (!(box instanceof HTMLElement) || box.scrollHeight <= box.clientHeight + 1) return;
  const frame = box.getBoundingClientRect();
  const head = box.querySelector("thead")?.getBoundingClientRect().height ?? 0;
  const top = Math.max(frame.top + box.clientTop + head, barBottom(frame.left + 8));
  const fade = box.parentElement?.querySelector<HTMLElement>(":scope > .tbl-fade");
  // the fade stands aside while a focus ring shows inside the box (reader.css)
  const veil = fade && !box.querySelector(":focus-visible") ? fade.getBoundingClientRect().height : 0;
  const end = Math.min(frame.top + box.clientTop + box.clientHeight, window.innerHeight);
  const bottom = Math.min(frame.top + box.clientTop + box.clientHeight - veil, window.innerHeight);
  const p = panel.getBoundingClientRect();
  const hidden = p.bottom - bottom; // how much of the example is below the visible part
  let by = 0; // how far the box lifts
  if (hidden > 1) {
    const full = Math.min(hidden, p.top - top); // keep its top under the headings
    by = full;
    if (pressed) {
      // without the fade's room: how far the box lifts with no fade at all
      const bare = Math.min(p.bottom - end, p.top - top);
      // how far the pressed button can go up before it reaches the headings
      const room = Math.floor(pressed.getBoundingClientRect().top - top);
      by = Math.max(bare, Math.min(full, room));
    }
  }
  const max = box.scrollHeight - box.clientHeight;
  const from = box.scrollTop;
  const to = by > 1 ? Math.min(from + Math.ceil(by), max) : from;
  if (by > 1) {
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    box.scrollTo({ top: to, behavior: still ? "auto" : "smooth" });
  }
  // An opened example that still ends under the fade once the box stops,
  // and not at the table's end (where the fade goes by itself): the fade
  // stands aside rather than lie over it. Tested whether or not the box
  // moved (check round 3 of the table box hint): a row closed and opened
  // again where it sits has its button at the headings line, so the box
  // cannot lift at all, and the fade lay over the example. And whether or
  // not a focus ring hides the fade just now: a row opened by key keeps no
  // room for the fade, and once the reader clicks elsewhere the ring goes
  // and the fade would come back over the example (check round 3, should-fix).
  if (pressed && fade && to < max - 1) {
    const f = fade.getBoundingClientRect();
    const lift = to - from; // where the example will sit once the box stops
    if (p.bottom - lift > f.top + 1 && p.top - lift < f.bottom) return standAside(fade, box, panel);
  }
}

/**
 * Hides the fade (it is only a sign that rows lie below) while an opened
 * example sits under it. It comes back once the reader scrolls the example
 * up clear of it, or when the returned function is called (the row closed or
 * another opened).
 */
function standAside(fade: HTMLElement, box: HTMLElement, panel: HTMLElement): () => void {
  fade.style.opacity = "0";
  const back = () => {
    fade.style.opacity = "";
    box.removeEventListener("scroll", watch);
  };
  const watch = () => {
    if (panel.getBoundingClientRect().bottom <= fade.getBoundingClientRect().top + 1) back();
  };
  box.addEventListener("scroll", watch, { passive: true });
  return back;
}

/**
 * The bottom edge of whatever is pinned over the top of the window at this
 * x (the site's top bar is sticky), or 0 if nothing is: the part of the box
 * under it cannot be seen.
 */
function barBottom(x: number): number {
  let el = document.elementFromPoint(x, 1);
  while (el && el !== document.body) {
    const pos = getComputedStyle(el).position;
    if (pos === "fixed" || pos === "sticky") return Math.max(el.getBoundingClientRect().bottom, 0);
    el = el.parentElement;
  }
  return 0;
}

/** Whether the script runs: nothing to listen to, it never changes back. */
function noChanges(): () => void {
  return () => {};
}

function scriptRuns(): boolean {
  return true;
}

/** The server's markup, and the browser's while it hydrates that markup. */
function notYet(): boolean {
  return false;
}

export function RowExampleTable({
  cols,
  examples,
  fallback,
  children,
}: {
  /** How many columns the table has: the panel cell spans all of them. */
  cols: number;
  /** Row i's example, already rendered. */
  examples: ReactNode[];
  /** The book's list as written, shown until the script runs. */
  fallback: ReactNode;
  /** The table's head and body. */
  children: ReactNode;
}) {
  // False in the server's markup and while the page hydrates, so the plain
  // table and list come first; true straight after (React's
  // `useSyncExternalStore`, with the server's answer for hydration).
  const ready = useSyncExternalStore(noChanges, scriptRuns, notYet);
  const [open, setOpen] = useState<number | null>(null);
  const base = useId();
  const anchor = useRef<{ button: HTMLElement; top: number } | null>(null);
  const aside = useRef<(() => void) | null>(null);

  // After a row opens or closes, before the paint: put the pressed button
  // back where the reader saw it (see the header comment), then, if a row
  // opened, bring its example into view inside the table's box. If a row
  // closed, do the same for the pressed button (table box hint, check round
  // 1): a reader who scrolled an open row's button down into the fade and
  // clicked it would otherwise leave it there, half hidden, since a mouse
  // press draws no focus ring and so the fade stays on. If the button is
  // already clear, nothing moves.
  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    if (!a) return;
    aside.current?.(); // a fade set aside for the last example comes back
    aside.current = null;
    let drift = a.button.getBoundingClientRect().top - a.top;
    if (Math.abs(drift) >= 1) {
      const box = a.button.closest(".tbl-scroll");
      if (box instanceof HTMLElement && box.scrollHeight > box.clientHeight) {
        box.scrollTop += drift;
        drift = a.button.getBoundingClientRect().top - a.top;
      }
      if (Math.abs(drift) >= 1) window.scrollBy(0, drift);
    }
    if (open !== null) aside.current = revealPanel(document.getElementById(`${base}-ex-${open}`), a.button) ?? null;
    else revealPanel(a.button);
  }, [open, base]);

  const toggle = useCallback((row: number, button: HTMLElement) => {
    anchor.current = { button, top: button.getBoundingClientRect().top };
    setOpen((now) => (now === row ? null : row));
  }, []);

  const state = useMemo<RowState>(
    () => ({
      ready,
      open,
      cols,
      examples,
      panelId: (row) => `${base}-ex-${row}`,
      cardId: (row) => `${base}-card-${row}`,
      toggle,
    }),
    [ready, open, cols, examples, base, toggle],
  );

  return (
    <RowContext.Provider value={state}>
      <div className={ready ? "rowx rowx-ready" : "rowx"}>
        <ScrollTable>
          <table>{children}</table>
        </ScrollTable>
        {!ready && <div className="rowx-fallback">{fallback}</div>}
      </div>
    </RowContext.Provider>
  );
}

export function RowToggleCell({
  row,
  children,
  ...rest
}: {
  row: number;
  children?: ReactNode;
  "data-label"?: string;
}) {
  const state = useContext(RowContext);
  if (!state?.ready) return <td {...rest}>{children}</td>;
  const isOpen = state.open === row;
  return (
    <td {...rest} className="rowx-head">
      <button
        type="button"
        className="rowx-btn"
        aria-expanded={isOpen}
        aria-controls={`${state.panelId(row)} ${state.cardId(row)}`}
        onClick={(e) => state.toggle(row, e.currentTarget)}
      >
        <span className="rowx-key">{children}</span>
        <span className="rowx-cue">
          Example
          <span className="rowx-chev" aria-hidden="true" />
        </span>
      </button>
    </td>
  );
}

/** The example and its link: the same words in the panel row and in a phone card. */
function ExampleBody({ example, target }: { example: ReactNode; target: string }) {
  return (
    <>
      <div className="rowx-ex">{example}</div>
      {target && (
        <p className="rowx-go">
          <a
            href={target}
            className="underline decoration-g400 underline-offset-2 hover:decoration-ink"
          >
            Read the section: {sectionNumber(target)}
          </a>
        </p>
      )}
    </>
  );
}

/**
 * A body row, and the example it opens. On a laptop the example is a panel
 * row under the row, spanning every column. On a phone the row is a card
 * whose cells stack, and a panel after the whole card could sit a screen
 * below the title the reader pressed; so the card carries its own copy, a
 * cell right after its title, and the phone layout shows that one instead
 * (reader.css). Each width draws only its own copy, the other is not drawn
 * at all (`display: none`), so a screen reader meets the example once; the
 * button's `aria-controls` names both. A closed row's two places are empty,
 * so the page holds no hidden copies of the examples or their links.
 */
export function RowExampleRow({
  row,
  target,
  children,
}: {
  row: number;
  /** The section that teaches the row's rule, or "" when there is none. */
  target: string;
  children?: ReactNode;
}) {
  const state = useContext(RowContext);
  const isOpen = !!state?.ready && state.open === row;
  if (!state?.ready) return <tr className="rowx-row">{children}</tr>;
  const cells = Children.toArray(children);
  const title = cells.findIndex((c) => isValidElement(c));
  const card = (
    <td key="rowx-card" className="rowx-card" id={state.cardId(row)} hidden={!isOpen}>
      {isOpen && <ExampleBody example={state.examples[row]} target={target} />}
    </td>
  );
  return (
    <>
      <tr className={isOpen ? "rowx-row rowx-open" : "rowx-row"}>
        {cells.slice(0, title + 1)}
        {card}
        {cells.slice(title + 1)}
      </tr>
      <tr className="rowx-panel" id={state.panelId(row)} hidden={!isOpen}>
        <td colSpan={state.cols}>
          {isOpen && <ExampleBody example={state.examples[row]} target={target} />}
        </td>
      </tr>
    </>
  );
}
