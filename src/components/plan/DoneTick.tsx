"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

/** How long "Marked done. Undo" stays before the row is read again. */
export const UNDO_MS = 6_000;

type TickInput = { course: string; plan: string; day: number; row: number };

/**
 * How many rows on the page are still inside their Undo window (or showing
 * "Could not undo" for its few seconds). Shared by every row, because the
 * page is read again as a whole: a read while another row's Undo is still
 * up would replace that row with the done row from the server and take its
 * Undo away early. So the page is read again only when the LAST open window
 * closes. A row whose own window ends first settles to a plain tick and
 * waits; it never hides the newer row's Undo.
 */
let openWindows = 0;
type TickAnswer = { ok: true } | { ok: false; needsAccount?: true; reason?: string };

/**
 * The Done button on a plan row.
 *
 * A form rather than a bare button, so a press is a submit and the browser's
 * own semantics apply — but the action it runs is a closure over this
 * component's props, which means it needs this file to have loaded. It is not
 * progressively enhanced, and the rest of the page does not depend on it: a
 * reader without JavaScript can still read every row and follow every link,
 * they simply cannot tick the three or four rows a day that leave nothing
 * behind to derive.
 *
 * After a tick lands, the cell says "Marked done." with an Undo beside it for
 * a few seconds (F3-13 in the October audit: on a phone Done sits beside
 * Open, and a mis-tap used to mark a block finished for good). Undo takes the
 * tick back on the server and puts the button back. When the few seconds are
 * up the page is read again, and the row comes back done, from the server.
 * The read waits for that: refreshing at once would replace this component
 * with the done row before the reader had a chance to undo. With two rows
 * marked done close together, each keeps its own Undo for its own six
 * seconds, and the read waits for the last (see `openWindows`).
 *
 * The action's answer is read rather than dropped. A write that did not land
 * and a button that goes back to saying "Done" is the worst of both: the row
 * is unticked on the next read and the reader was told nothing. So a
 * `{ ok: false }` puts a line where the button was — and beside it the way
 * back, because the commonest reason a tick does not land is a moment of no
 * network, and telling a reader to reload the whole day to get their button
 * back is asking them to pay for our failure. An Undo that does not land says
 * so too, and the row stays done.
 */
export function DoneTick({
  course,
  plan,
  day,
  row,
  label,
  action,
  undo,
}: {
  course: string;
  plan: string;
  day: number;
  row: number;
  /** What the button is for, said in full for a screen reader. */
  label: string;
  action: (input: TickInput) => Promise<TickAnswer>;
  /** Takes the tick back. Without it there is no Undo, only the tick. */
  undo?: (input: TickInput) => Promise<TickAnswer>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [phase, setPhase] = useState<
    "idle" | "undoable" | "undoing" | "failed" | "undoFailed" | "settled"
  >("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Whether this row holds one of the page's open windows.
  const holding = useRef(false);

  const stopTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const hold = () => {
    if (holding.current) return;
    holding.current = true;
    openWindows++;
  };
  /** Close this row's window; the last one to close reads the page again. */
  const release = () => {
    if (!holding.current) return;
    holding.current = false;
    openWindows = Math.max(0, openWindows - 1);
    if (openWindows === 0) router.refresh();
  };
  // The router of the last draw, for the clean-up below, which must run when
  // the row leaves the page and at no other time.
  const refresh = useRef(router.refresh);
  useEffect(() => {
    refresh.current = router.refresh;
  }, [router]);
  // A row that leaves the page inside its window (the reader went on to
  // another page) takes its timer with it. The refresh drops the browser's
  // own copy of the page left behind, which still has the button: without it
  // the Back key showed a saved tick as not done.
  useEffect(
    () => () => {
      stopTimer();
      if (!holding.current) return;
      holding.current = false;
      openWindows = Math.max(0, openWindows - 1);
      if (openWindows === 0) refresh.current();
    },
    [],
  );

  // This row's window is over but another row's is still open: the tick is
  // on file, so it shows as done until the page is read again.
  if (phase === "settled")
    return (
      <span className="tick-set">
        <span aria-hidden="true">✓</span>
        <span className="sr-only">Done</span>
      </span>
    );

  if (phase === "failed")
    return (
      <div className="tick-failed" role="status">
        <p className="tick-failed-line">Could not save that tick.</p>
        <button
          type="button"
          className="tick-retry"
          onClick={() => setPhase("idle")}
        >
          Try again
          {/* An em dash read aloud is a pause of no stated length; a colon is
              the separator this name wants. */}
          <span className="sr-only">: {label}</span>
        </button>
      </div>
    );

  if (phase === "undoFailed")
    return (
      <div className="tick-failed" role="status">
        <p className="tick-failed-line">Could not undo. It stays done.</p>
      </div>
    );

  if (phase === "undoable" || phase === "undoing")
    return (
      <div className="tick-failed tick-undo" role="status">
        <p className="tick-failed-line">Marked done.</p>
        <button
          type="button"
          className="tick-retry"
          disabled={phase === "undoing"}
          onClick={async () => {
            if (!undo) return;
            stopTimer();
            setPhase("undoing");
            const res = await undo({ course, plan, day, row }).catch(() => ({
              ok: false as const,
            }));
            if (!res?.ok) {
              setPhase("undoFailed");
              // The tick is still on file, so the row is read again and comes
              // back done, the same as it would have without the Undo.
              timer.current = setTimeout(() => {
                timer.current = null;
                release();
              }, UNDO_MS);
              return;
            }
            setPhase("idle");
            release();
          }}
        >
          {phase === "undoing" ? "Undoing" : "Undo"}
          <span className="sr-only">: {label}</span>
        </button>
      </div>
    );

  return (
    <form
      action={() =>
        start(async () => {
          // A thrown action is the same news as a refused one: the tick is
          // not on the row and the reader has to be told.
          const res = await action({ course, plan, day, row }).catch(() => ({
            ok: false as const,
          }));
          if (!res?.ok) {
            setPhase("failed");
            return;
          }
          if (!undo) {
            router.refresh();
            return;
          }
          setPhase("undoable");
          stopTimer();
          hold();
          timer.current = setTimeout(() => {
            timer.current = null;
            setPhase("settled");
            release();
          }, UNDO_MS);
        })
      }
    >
      <button type="submit" className="tick-btn" disabled={pending}>
        <span aria-hidden="true">{pending ? "…" : "Done"}</span>
        <span className="sr-only">{pending ? "Saving" : label}</span>
      </button>
    </form>
  );
}
