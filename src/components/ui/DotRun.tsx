import { Fragment, type ReactNode } from "react";

/**
 * Middot separators that never orphan.
 *
 * THE RULE, once, for the whole site: **a separator belongs to the item
 * before it, and a line never opens with one.**
 *
 * It has two spellings because a run of two behaves differently from a run of
 * a hundred:
 *
 * - `DotTail` is the pair — "24 chapters · 164 lines", a contents entry
 *   ending "· 4–10%", a rail entry reading "Chapter 1 · Admission,
 *   discipline, and reporting". The separator is glued to the word on EACH
 *   side of it with a non-breaking space, so a break can happen nowhere near
 *   it and it can neither open a line nor end one. Everything else in the pair still
 *   wraps at its own spaces, which matters: the tail is "4–10%" on one page
 *   and a forty-character chapter title on another, and a `nowrap` span
 *   around the whole tail turned a 251px rail column into 24 entries clipped
 *   mid-word.
 * - `DotRun` is the run that must wrap — the rule index's hundred numbers,
 *   the footer on a phone. There is no way to keep a hundred items on one
 *   line, so the dot stays with the item it follows: a wrapped line ENDS with
 *   "·", the way a continued list does, and never OPENS with one pointing
 *   back at nothing.
 *
 * Every dot printed here is `aria-hidden`. It is punctuation between links, a
 * screen reader already pauses between them, and read aloud it is noise.
 */

/** The character, in one place, so no caller types the wrong dot. */
const DOT = "·";
/** What glues the separator to the word on either side of it. */
const NBSP = " ";

/**
 * A head and the tail that hangs off it: `Services · 4–10%`, `Chapter 1 ·
 * Admission, discipline, and reporting`.
 *
 * `tail` may be a node, so a link or a figure can be the second half — and
 * may be any length, because nothing here holds it on one line.
 */
export function DotTail({
  head,
  tail,
  className,
  dotClass,
}: {
  head: ReactNode;
  tail: ReactNode;
  /** A class for the pair as a whole, when a sheet needs to reach it. */
  className?: string;
  /** The class the dot itself takes, so a sheet can colour it. */
  dotClass?: string;
}) {
  return (
    <span className={className}>
      {head}
      {NBSP}
      <span className={dotClass} aria-hidden>
        {DOT}
      </span>
      {NBSP}
      {tail}
    </span>
  );
}

/**
 * A run long enough to wrap: each item carries the dot that follows it, and
 * the last item carries none.
 *
 * `items` are rendered in order; `keyOf` names them, because the items are
 * usually links and a link is not a key.
 */
export function DotRun<T>({
  items,
  keyOf,
  render,
  itemClass = "nodot",
  dotClass,
}: {
  items: readonly T[];
  keyOf: (item: T, i: number) => string;
  render: (item: T, i: number) => ReactNode;
  /** The class on each unbreakable item-and-its-dot. */
  itemClass?: string;
  dotClass?: string;
}) {
  return (
    <>
      {items.map((item, i) => (
        <Fragment key={keyOf(item, i)}>
          <span className={itemClass}>
            {render(item, i)}
            {i < items.length - 1 && (
              <span className={dotClass} aria-hidden>
                {DOT}
              </span>
            )}
          </span>{" "}
        </Fragment>
      ))}
    </>
  );
}

/**
 * A line of text that already carries its own separator, printed so the
 * separator cannot start a line: `Communications About Legal Services ·
 * 4–10%`.
 *
 * The one-sheet's headings are written that way in the file — the subject,
 * a middot, the weight — and both the contents rail and the running head
 * print them in columns narrow enough to wrap. Split at the LAST separator,
 * because a subject name may contain one and the weight never does.
 *
 * Text with no separator in it comes back untouched, which is eleven of the
 * twelve headings on every other page.
 */
export function DotText({ text }: { text: string }) {
  const cut = text.lastIndexOf(` ${DOT} `);
  if (cut === -1) return <>{text}</>;
  return (
    <DotTail head={text.slice(0, cut)} tail={text.slice(cut + 3)} />
  );
}
