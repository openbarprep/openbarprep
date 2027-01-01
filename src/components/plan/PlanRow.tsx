import Link from "next/link";
import { DoneTick } from "./DoneTick";
import type { RowState } from "@/lib/study/plan-progress";
import type { tickRowAction, untickRowAction } from "@/app/(study)/[course]/actions";

/**
 * One row of the day: its number, what to do, how long it takes, and whether
 * it is done.
 *
 * A printed list, not a card deck. The whole ROW is the way in — the same
 * grammar the practice hub's rows use, down to the arrow that arrives on
 * hover — and the last cell is the only state on the row.
 *
 * One link does that, not a link per cell: the title's `::after` is stretched
 * over the whole row (`tt-stretch`), so a press anywhere on the row is a press
 * on the title. There is still exactly one tab stop and one thing a screen
 * reader is offered. The one control that must not be swallowed by that
 * overlay is the Done button, which is raised back above it (`tick-raise`) —
 * ticking a row and opening it are two different intentions, and the button is
 * the smaller target of the two.
 *
 * Which control that cell holds is the whole of the derived/ticked
 * distinction, on screen:
 *
 *   derived done → a set tick, and no button. There is nothing to press: the
 *                  work is on file, and a button beside it would suggest the
 *                  page were waiting for permission to believe its own rows.
 *   ticked       → the same set tick. It reads the same because it means the
 *                  same: this is done.
 *   not done     → an Open affordance beside the Done button (P3 in the
 *                  pre-beta audit): the row's own link made visible, so the
 *                  cell says what pressing the title does before a reader has
 *                  to hover to find out, with Done kept as the second thing
 *                  in the cell rather than the only one.
 *
 * Self-paced rows carry no day (`day` is 0), so there is nowhere to file a
 * tick and they go away by themselves when the work behind them is done. What
 * they get in that cell instead is their verb — `Start`, `Review`, `Fix` — so
 * a list of things to do reads as one.
 *
 * Both the self-paced verb and the dated row's Open link are the row's own
 * link a second time, and both are hidden from the keyboard and from a
 * screen reader for the same reason: the title is the control, and one row
 * must not be two tab stops with the same destination. The arrow that
 * arrives on hover stands down wherever one of them is already printed,
 * because a row does not need two ways of saying "this way".
 */
export function PlanRow({
  course,
  plan,
  state,
  index,
  action,
  undo,
}: {
  course: string;
  /** The plan id a tick is filed under. */
  plan: string;
  state: RowState;
  /** Its place in the printed list, from 1 — `01`, `02`. */
  index: number;
  action: typeof tickRowAction;
  /** Takes a tick back, for the "Undo" after Done (F3-13). */
  undo?: typeof untickRowAction;
}) {
  const { title, meta, href, done, day, row, verb } = state;
  const tickable = day > 0 && !done;
  const verbed = !done && !!verb && !!href;
  // A dated row's Open link is the same "this row also has a visible way
  // in" fact the self-paced verb carries, so the arrow stands down for it
  // too, the way `trow-verb` already does.
  const openable = tickable && !!href;

  return (
    <li
      className={[
        "trow",
        done ? "trow-done" : "",
        verbed || openable ? "trow-verb" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span className="tn" aria-hidden="true">
        {String(index).padStart(2, "0")}
      </span>
      <span className="tt">
        {href ? (
          <Link href={href} className="tt-go tt-stretch">
            {title}
            <span aria-hidden="true" className="tt-arw">
              →
            </span>
          </Link>
        ) : (
          title
        )}
      </span>
      <span className="tm">{meta}</span>
      {/* Nothing at all rather than an empty cell: on a phone the cell takes
          its own line, and an empty one is a blank line under every
          self-paced row. */}
      {done ? (
        <span className="ta">
          <span className="tick-set">
            <span aria-hidden="true">✓</span>
            <span className="sr-only">Done</span>
          </span>
        </span>
      ) : tickable ? (
        <span className="ta ta-tick">
          {openable && (
            <Link href={href} className="tick-verb" tabIndex={-1} aria-hidden="true">
              Open
            </Link>
          )}
          <span className="tick-raise">
            <DoneTick
              course={course}
              plan={plan}
              day={day}
              row={row}
              label={`Mark "${title}" done`}
              action={action}
              undo={undo}
            />
          </span>
        </span>
      ) : verbed ? (
        <span className="ta">
          <Link
            href={href}
            className="tick-verb"
            tabIndex={-1}
            aria-hidden="true"
          >
            {verb}
          </Link>
        </span>
      ) : null}
    </li>
  );
}
