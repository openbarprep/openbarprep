/**
 * The two decisions the exam runner's keyboard makes, kept out of the
 * component so they can be read and tested on their own.
 *
 * An exam's keys are not the question player's. There, 1–4 pick and Enter
 * commits and the arrows walk the choices; here nothing is committed until
 * the paper is handed in, so 1–4 simply mark and the arrows are what a reader
 * moves through the paper with — the same thing N and P do, which is what a
 * reader who has been through a round already has in their fingers.
 */

/** What one press means to the paper, or `null` for "not ours, leave it". */
export type ExamKeyAction =
  /** Mark the nth choice of the question on screen. */
  | { kind: "pick"; index: number }
  /** Move the mark up or down the four choices, as a radio group does. */
  | { kind: "step"; step: 1 | -1 }
  /** Move to the next or previous question. */
  | { kind: "move"; step: 1 | -1 }
  | null;

/**
 * What one key press does. Pure: the component holds every fact it needs.
 *
 * `inChoices` is whether the focus is inside the four choice rows, and it is
 * the only thing Up and Down are conditional on. The choices are an ARIA
 * radio group, and a focused radio group owns its arrow keys, but a reader
 * who has not put the focus there is looking at a sixty-cell strip and a long
 * stem, where Up and Down are how a page is read. So they are the group's
 * keys inside the group and the page's keys everywhere else.
 *
 * Left and Right are the paper's at all times, group or no group: the group
 * is vertical (it says so with `aria-orientation`), so its own keys and the
 * paper's never want the same press.
 */
export function examKeyAction(key: string, inChoices = false): ExamKeyAction {
  if (key >= "1" && key <= "4") return { kind: "pick", index: Number(key) - 1 };
  if (key === "ArrowRight" || key === "n" || key === "N")
    return { kind: "move", step: 1 };
  if (key === "ArrowLeft" || key === "p" || key === "P")
    return { kind: "move", step: -1 };
  if (inChoices && key === "ArrowDown") return { kind: "step", step: 1 };
  if (inChoices && key === "ArrowUp") return { kind: "step", step: -1 };
  return null;
}

/**
 * Typing in a field is typing, not a shortcut. The same guard the question
 * player keeps, for the same reason: an exam screen carries no text fields
 * today, and the day it carries one, `n` must be the letter n.
 */
export function inField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  return el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName);
}

/**
 * `1:23:10`, `12:04`, `0:00` — what is left on the clock.
 *
 * Hours only once there is an hour to print, so the line does not sit at
 * `0:04:12` for the last four minutes of a paper. Never negative: a reader
 * whose laptop woke up late sees 0:00, which is the truth, and the runner
 * hands the paper in for them.
 */
export function clock(seconds: number): string {
  const left = Math.max(0, Math.floor(seconds));
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/**
 * The same, always with the hour on it: `0:01:44`, `1:40:00`.
 *
 * What the results line prints, because it prints two of these side by side —
 * the time taken and the time allowed — and two clocks of different shapes in
 * one sentence is a sentence to be re-read.
 */
export function clockLong(seconds: number): string {
  const left = Math.max(0, Math.floor(seconds));
  const h = Math.floor(left / 3600);
  const m = String(Math.floor((left % 3600) / 60)).padStart(2, "0");
  const s = String(left % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}
