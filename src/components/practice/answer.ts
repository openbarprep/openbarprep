/**
 * The three decisions a question card has to make, kept out of the component
 * so they can be read and tested on their own: which letters there are, whether
 * a letter is the answer, and the order the four explanations print in.
 *
 * Nothing here touches the database or the clock. The answer key travels with
 * the question in every mode this player serves (inline, round, mixed), so
 * marking happens where the reader is, with no round trip.
 */

import type { Question } from "@/lib/content/questions";

/**
 * The choice letters in the order the file wrote them, never sorted and never
 * shuffled: the answer-letter balance was done at source, and re-ordering here
 * would undo it.
 */
export function choiceLetters(question: Question): string[] {
  return Object.keys(question.options);
}

/** One letter against the key. An empty choice is not a right one. */
export function isCorrect(question: Question, chosen: string): boolean {
  return chosen !== "" && chosen === question.answer;
}

/**
 * The reading order of the four explanations: the answer first, because that
 * is what the reader came for, then the wrong letter they chose, because that
 * is the one they have to unlearn, then the other two in the file's order.
 * A `chosen` that is the answer, or not a choice at all, drops out.
 */
export function explanationOrder(question: Question, chosen: string): string[] {
  const answer = question.answer;
  const rest = choiceLetters(question).filter((l) => l !== answer);
  if (rest.includes(chosen)) {
    return [answer, chosen, ...rest.filter((l) => l !== chosen)];
  }
  return [answer, ...rest];
}

/* ── the keyboard ──────────────────────────────────────────────────────── */

/**
 * Everything one key press has to be read against. All of it is a fact the
 * component already holds, so the decision below is pure and testable and the
 * listener itself is four lines.
 */
export type KeyContext = {
  key: string;
  /** The choice letters in file order, so `2` is the second of them. */
  letters: string[];
  /** Whether this question has been checked already. */
  answered: boolean;
  /** The letter the reader has picked but not yet checked. */
  picked: string;
  /** The run is over; N has nowhere to go. */
  done: boolean;
  /** The press landed on a button, which is already turning it into a click. */
  onButton: boolean;
  /**
   * The card is on screen, or holds the focus. Two players can be on one page
   * (a section's questions above a chapter's, later a run inside a page), and
   * a card scrolled out of sight must not eat the reader's number keys.
   */
  inPlayer: boolean;
  /**
   * The focus is inside the card.
   *
   * Stricter than `inPlayer` on purpose, and the arrows need this one: a
   * question card that merely OVERLAPS the window still has to let ArrowUp and
   * ArrowDown scroll the page, because that is what those keys do everywhere
   * else on a reading screen. They only become the radio group's keys once the
   * reader has actually put the focus in the group.
   */
  focused: boolean;
  /**
   * Sight is enough for the arrows too.
   *
   * True in a run, where the card IS the screen: there is no reading above it
   * for ArrowUp and ArrowDown to scroll through, so holding them to the focus
   * only means a reader who worked the last question with the keyboard has to
   * find the group again with the mouse. False inline, where the reading is
   * the page and the arrows belong to it.
   */
  arrowsOnSight: boolean;
};

/** What a press means to the card, or `null` for "not ours, leave it". */
export type KeyAction =
  | { kind: "pick"; letter: string }
  | { kind: "check" }
  | { kind: "next" }
  | null;

/**
 * What one key press does to the card.
 *
 * Three gates, not one:
 *
 * - 1 to 4 and Enter belong to the card in front of the reader, so they are
 *   refused unless it is on screen or holds the focus.
 * - The arrows need the focus and nothing less WHERE THERE IS READING. A card
 *   that is merely on screen must still let ArrowUp and ArrowDown scroll the
 *   page — a reader halfway down a long section has a question card
 *   overlapping the window almost all the way, and hijacking their scroll
 *   keys there is a bug, not a shortcut. In a run there is no reading above
 *   the card, so `arrowsOnSight` lets them work the way the numbers do.
 * - N stays global: it only does anything once the question has been answered,
 *   by which point the card is the thing the reader is looking at, and a
 *   reader who has scrolled to the explanation should still be able to move on.
 */
export function keyAction(ctx: KeyContext): KeyAction {
  const {
    key,
    letters,
    answered,
    picked,
    done,
    onButton,
    inPlayer,
    focused,
    arrowsOnSight,
  } = ctx;

  if (key === "n" || key === "N") {
    if (onButton || !answered || done) return null;
    return { kind: "next" };
  }

  if (!inPlayer) return null;

  if (key >= "1" && key <= "4") {
    if (answered) return null;
    const letter = letters[Number(key) - 1];
    return letter ? { kind: "pick", letter } : null;
  }

  if (key === "ArrowDown" || key === "ArrowUp") {
    // Sight is not enough here unless the screen is the run — see the note
    // above. On a reading screen, unfocused, these two keys are the page's
    // scroll keys and stay the page's.
    if (!focused && !arrowsOnSight) return null;
    if (answered || !letters.length) return null;
    const step = key === "ArrowDown" ? 1 : -1;
    const from = letters.indexOf(picked);
    // No pick yet: Down opens at the first choice and Up at the last, so the
    // first arrow press always lands somewhere rather than doing nothing.
    const next =
      from === -1
        ? step === 1
          ? 0
          : letters.length - 1
        : (from + step + letters.length) % letters.length;
    return { kind: "pick", letter: letters[next] };
  }

  if (key === "Enter") {
    // A focused button is already handling this press.
    if (onButton || answered || !picked) return null;
    return { kind: "check" };
  }

  return null;
}
