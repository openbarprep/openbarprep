import { describe, it, expect } from "vitest";
import {
  choiceLetters,
  explanationOrder,
  isCorrect,
  keyAction,
} from "@/components/practice/answer";
import type { Question } from "@/lib/content/questions";

/** A question shaped like the files, with the key on C. */
const q: Question = {
  id: "t-01",
  chapter: "09-ch07.md",
  section: "7.1",
  primary_rule: "1.6(a)",
  stem: "Stem.",
  options: { A: "a", B: "b", C: "c", D: "d" },
  answer: "C",
  why_right: "because C",
  why_wrong: { A: "not A", B: "not B", D: "not D" },
};

describe("choiceLetters", () => {
  it("is the file's order, never sorted or shuffled", () => {
    const odd: Question = { ...q, options: { B: "b", D: "d", A: "a", C: "c" } };
    expect(choiceLetters(odd)).toEqual(["B", "D", "A", "C"]);
  });
});

describe("isCorrect", () => {
  it("is true only for the answer letter", () => {
    expect(isCorrect(q, "C")).toBe(true);
    expect(isCorrect(q, "A")).toBe(false);
    expect(isCorrect(q, "")).toBe(false);
  });
});

describe("explanationOrder", () => {
  it("puts the answer first, then the wrong letter the reader chose", () => {
    expect(explanationOrder(q, "D")).toEqual(["C", "D", "A", "B"]);
  });

  it("keeps file order behind the answer when the reader was right", () => {
    expect(explanationOrder(q, "C")).toEqual(["C", "A", "B", "D"]);
  });

  it("ignores a letter that is not one of the choices", () => {
    expect(explanationOrder(q, "Z")).toEqual(["C", "A", "B", "D"]);
  });
});

describe("keyAction", () => {
  const base = {
    letters: ["A", "B", "C", "D"],
    answered: false,
    picked: "",
    done: false,
    onButton: false,
    inPlayer: true,
    focused: true,
    // The inline card's gate: there is reading above it, so the arrows stay
    // the page's until the reader puts the focus in the choices.
    arrowsOnSight: false,
  };
  const press = (key: string, over: Partial<typeof base> = {}) =>
    keyAction({ key, ...base, ...over });

  it("picks the nth choice in the file's order", () => {
    expect(press("1")).toEqual({ kind: "pick", letter: "A" });
    expect(press("4")).toEqual({ kind: "pick", letter: "D" });
  });

  it("ignores a number with no choice behind it", () => {
    expect(press("3", { letters: ["A", "B"] })).toBeNull();
  });

  it("checks on Enter once something is picked, and not before", () => {
    expect(press("Enter")).toBeNull();
    expect(press("Enter", { picked: "B" })).toEqual({ kind: "check" });
  });

  it("leaves Enter alone when a button has the focus", () => {
    expect(press("Enter", { picked: "B", onButton: true })).toBeNull();
  });

  it("gives an answered question nothing to pick or check", () => {
    expect(press("2", { answered: true })).toBeNull();
    expect(press("Enter", { answered: true, picked: "B" })).toBeNull();
  });

  // The guard that keeps two players on one page out of each other's way.
  it("refuses the card's own keys when the card is neither seen nor focused", () => {
    expect(press("1", { inPlayer: false, focused: false })).toBeNull();
    expect(
      press("Enter", { picked: "B", inPlayer: false, focused: false }),
    ).toBeNull();
    expect(press("ArrowDown", { inPlayer: false, focused: false })).toBeNull();
  });

  // The arrows are the page's scroll keys until the reader puts the focus in
  // the choices. A card merely overlapping the window must not take them: a
  // long section keeps one on screen for most of the reading.
  it("leaves the arrows to the page when the card is seen but not focused", () => {
    expect(press("ArrowDown", { focused: false })).toBeNull();
    expect(press("ArrowUp", { focused: false })).toBeNull();
    expect(press("ArrowDown", { picked: "B", focused: false })).toBeNull();
  });

  // In a run the card is the screen: there is nothing above it to scroll
  // through, so the arrows work on sight like the numbers do.
  it("takes the arrows on sight in a run, where there is no reading to scroll", () => {
    expect(press("ArrowDown", { arrowsOnSight: true, focused: false })).toEqual({
      kind: "pick",
      letter: "A",
    });
    expect(
      press("ArrowUp", { arrowsOnSight: true, focused: false, picked: "B" }),
    ).toEqual({ kind: "pick", letter: "A" });
  });

  // Out of sight is still out of play, run or no run: two players on one page
  // must not both answer to the same press.
  it("still refuses the arrows when the card is neither seen nor focused", () => {
    expect(
      press("ArrowDown", {
        arrowsOnSight: true,
        inPlayer: false,
        focused: false,
      }),
    ).toBeNull();
  });

  // Sight is still enough for the keys that are unambiguously the card's.
  it("still takes the number keys and Enter on sight alone", () => {
    expect(press("1", { focused: false })).toEqual({
      kind: "pick",
      letter: "A",
    });
    expect(press("Enter", { picked: "B", focused: false })).toEqual({
      kind: "check",
    });
  });

  // N is the exception: it does nothing until the question is answered, and
  // by then the card is what the reader is looking at.
  it("moves on with N wherever the reader has scrolled to", () => {
    expect(
      press("n", { answered: true, inPlayer: false, focused: false }),
    ).toEqual({ kind: "next" });
    expect(
      press("N", { answered: true, inPlayer: false, focused: false }),
    ).toEqual({ kind: "next" });
  });

  it("gives N nothing to do before an answer, or once the run is over", () => {
    expect(press("n")).toBeNull();
    expect(press("n", { answered: true, done: true })).toBeNull();
    expect(press("n", { answered: true, onButton: true })).toBeNull();
  });

  it("walks the choices with the arrows, and wraps at both ends", () => {
    expect(press("ArrowDown", { picked: "A" })).toEqual({
      kind: "pick",
      letter: "B",
    });
    expect(press("ArrowUp", { picked: "B" })).toEqual({
      kind: "pick",
      letter: "A",
    });
    expect(press("ArrowDown", { picked: "D" })).toEqual({
      kind: "pick",
      letter: "A",
    });
    expect(press("ArrowUp", { picked: "A" })).toEqual({
      kind: "pick",
      letter: "D",
    });
  });

  it("opens at the near end when nothing is picked yet", () => {
    expect(press("ArrowDown")).toEqual({ kind: "pick", letter: "A" });
    expect(press("ArrowUp")).toEqual({ kind: "pick", letter: "D" });
  });

  it("ignores every other key", () => {
    expect(press("k")).toBeNull();
    expect(press("5")).toBeNull();
    expect(press(" ")).toBeNull();
  });
});
