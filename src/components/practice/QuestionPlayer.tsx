"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { InlineMarkdown, Markdown } from "@/lib/content/markdown";
import type { Question } from "@/lib/content/questions";
import { AccountPrompt, SignedOutPrompt } from "./AccountPrompt";
import { Explanation } from "./Explanation";
import { choiceLetters, isCorrect, keyAction } from "./answer";
import { KeyHint } from "@/components/ui/KeyHint";
import { DAILY_LIMIT_MESSAGE } from "@/lib/study/daily-cap";

/** What the reader chose on one question, and whether it was the answer. */
export type Answered = { chosen: string; correct: boolean };

/**
 * What a recording action reports back. `needsAccount` is the honest answer to
 * "the session went away": the answer is on screen, it is simply not kept.
 * `dailyLimit`: the account has saved 2,000 answers this UTC day (F5-14), so this one
 * was not kept either, and the card says why.
 */
export type AnswerResult = { ok: boolean } | { needsAccount: true } | { dailyLimit: true };

export type QuestionPlayerProps = {
  questions: Question[];
  /** Which surface this is. Every mode below shows the answer on Check. */
  mode: "inline" | "round" | "mixed";
  signedIn: boolean;
  /** Answers already on file, so a page reload does not hide what was learnt. */
  initialAnswers?: Record<string, Answered>;
  /** Recording. Absent for a visitor, and absent when nothing is saved. */
  onAnswer?: (
    question: Question,
    chosen: string,
    correct: boolean,
    sessionId?: string,
  ) => Promise<AnswerResult>;
  /** The run these answers file under, handed back to `onAnswer` untouched.
   * Absent inline: reading a section is not a run. */
  sessionId?: string;
  startAt?: number;
  labelPrefix?: string;
  /**
   * Whether the card prints where it is in the list.
   *
   * True at the end of a section, where the card is the only frame there is.
   * False inside a run: the run's head prints "4 of 61 · 3 correct" above the
   * card, and a fact printed twice on one screen is a fact the reader has to
   * check against itself. With it off the label is the rule cite alone, and
   * with no rule the label is not printed at all.
   */
  showPosition?: boolean;
  /** Printed where the position would be, for a card that stands alone: the
   * front page's says "Chapter 13", since "Question 1 of 1" says nothing. */
  place?: string;
  /** What follows the last answer in place of Done, for a card that is not a
   * list to finish: the front page's one question leads on to the rest. */
  after?: ReactNode;
  /** Where the card has got to, reported on every move. A run's head prints
   * the position, so it has to be told. */
  onMove?: (at: number) => void;
  /** Fired once, when Done is pressed on the last question. A run uses it to
   * put its end screen up; the end of a section leaves it off and the card
   * simply says how many were answered. */
  onDone?: () => void;
};

/** Where one answer stands with the server. */
type Save = "saving" | "saved" | "failed" | "needsAccount" | "dailyLimit";

/** Typing in a field is typing, not a keyboard shortcut. */
function inField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  return (
    el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName)
  );
}

/** Is the focus inside this card? The stricter of the two tests below, and
 * the one the arrow keys are held to. */
function hasFocus(el: HTMLElement | null): boolean {
  if (!el || typeof document === "undefined") return false;
  const active = document.activeElement;
  return !!active && el.contains(active);
}

/**
 * Is this card where the reader is — on screen, or holding the focus?
 *
 * Measured at the moment of the press rather than watched: an
 * `IntersectionObserver` reports one frame late, so a reader who scrolls to
 * the questions and immediately presses 1 would lose that press. One
 * `getBoundingClientRect` per keystroke is nothing at the rate a person
 * types. With no element to measure (server render, a test renderer) the card
 * counts as in play, which is the behaviour there was before this guard.
 */
function inPlay(el: HTMLElement | null): boolean {
  if (!el || typeof window === "undefined") return true;
  if (hasFocus(el)) return true;
  const r = el.getBoundingClientRect();
  const vh = window.innerHeight || document.documentElement.clientHeight || 0;
  return r.bottom > 0 && r.top < vh;
}

/**
 * One question at a time: the stem, four choices on hairline rows, Check, then
 * the marked rows and the four-way explanation.
 *
 * The answer key travels with the question here by design — inline questions,
 * rounds and mixed sets reveal on the spot, and only the phase-4 exam holds the
 * key on the server — so Check marks the card with no round trip, and recording
 * (when there is an account) happens behind that in `onAnswer`.
 *
 * The whole card works signed out. The server keeps nothing for a visitor, and
 * the one line under the card offers an account once they have answered.
 */
export function QuestionPlayer({
  questions,
  mode,
  signedIn,
  initialAnswers,
  onAnswer,
  sessionId,
  startAt = 0,
  labelPrefix = "Question",
  showPosition = true,
  place,
  after,
  onMove,
  onDone,
}: QuestionPlayerProps) {
  const [at, setAt] = useState(() =>
    Math.min(Math.max(startAt, 0), Math.max(questions.length - 1, 0)),
  );
  const [answers, setAnswers] = useState<Record<string, Answered>>(
    () => ({ ...(initialAnswers ?? {}) }),
  );
  const [picked, setPicked] = useState("");
  const [saves, setSaves] = useState<Record<string, Save>>({});
  const [done, setDone] = useState(false);
  // Enter fires on a focused button as a click as well; the ref keeps one
  // press from checking the same question twice.
  const checking = useRef(false);
  // The card itself, and its four choice rows. The first is what tells a
  // press whether this player is the one the reader is looking at; the second
  // is what lets an arrow move the focus with the pick, the way a radio group
  // does everywhere else.
  const root = useRef<HTMLDivElement | null>(null);
  const rows = useRef<Record<string, HTMLButtonElement | null>>({});
  // F2-10 in the October audit: Check (and the choice rows, which go
  // disabled) leave the page once the question is answered, and the focus on
  // them fell to the page body. A check made with the focus inside this card
  // sends it to the explanation instead, the next thing to read; the next
  // Tab reaches "Next question". A check made from elsewhere (a number key
  // pressed while reading) leaves the focus where it was.
  const explanation = useRef<HTMLDivElement | null>(null);
  const focusAfterCheck = useRef(false);

  const question = questions[at];
  const letters = useMemo(
    () => (question ? choiceLetters(question) : []),
    [question],
  );
  const answered = question ? answers[question.id] : undefined;
  const last = at >= questions.length - 1;

  const check = useCallback(
    (letter: string) => {
      if (!question || answers[question.id] || !letter) return;
      if (checking.current) return;
      checking.current = true;
      focusAfterCheck.current = hasFocus(root.current);
      const correct = isCorrect(question, letter);
      setAnswers((prev) => ({
        ...prev,
        [question.id]: { chosen: letter, correct },
      }));
      if (!onAnswer) return;
      setSaves((prev) => ({ ...prev, [question.id]: "saving" }));
      onAnswer(question, letter, correct, sessionId)
        .then((result) =>
          setSaves((prev) => ({
            ...prev,
            [question.id]:
              "needsAccount" in result
                ? "needsAccount"
                : "dailyLimit" in result
                  ? "dailyLimit"
                  : result.ok
                    ? "saved"
                    : "failed",
          })),
        )
        .catch(() =>
          setSaves((prev) => ({ ...prev, [question.id]: "failed" })),
        );
    },
    [answers, onAnswer, question, sessionId],
  );

  const next = useCallback(() => {
    if (last) {
      // With something else to follow there is no end to announce.
      if (after) return;
      setDone(true);
      onDone?.();
      return;
    }
    setPicked("");
    checking.current = false;
    setAt((i) => Math.min(i + 1, questions.length - 1));
  }, [after, last, onDone, questions.length]);

  useEffect(() => {
    onMove?.(at);
  }, [at, onMove]);

  useEffect(() => {
    if (!answered || !focusAfterCheck.current) return;
    focusAfterCheck.current = false;
    // `preventScroll`: a plain focus() scrolls the explanation into view and
    // pushes the marked choices off the top of the window, the one thing a
    // Check is for. The page stays put; the next Tab still goes on from here.
    explanation.current?.focus({ preventScroll: true });
  }, [answered]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (inField(event.target)) return;
      const el = event.target as HTMLElement | null;
      const action = keyAction({
        key: event.key,
        letters,
        answered: !!answered,
        picked,
        done,
        // Enter on a link is the reader following it, whatever is picked.
        onButton: el?.tagName === "BUTTON" || (el?.tagName === "A" && event.key === "Enter"),
        // A section can carry a player under its reading and a run another,
        // and a card the reader has scrolled past must not eat their number
        // keys. Focus counts as well as sight: a reader tabbing the rows of a
        // card the page has scrolled off is still working that card.
        inPlayer: inPlay(root.current),
        // The arrows are held to this one instead. A question card overlaps
        // the window for most of a long section, and ArrowUp/ArrowDown have to
        // go on scrolling the page until the reader puts the focus in the
        // choices.
        focused: hasFocus(root.current),
        // Except in a run, where the card is the screen and there is no
        // reading above it to scroll: there the arrows work on sight, like
        // the number keys.
        arrowsOnSight: mode !== "inline",
      });
      if (!action) return;
      event.preventDefault();
      if (action.kind === "pick") {
        setPicked(action.letter);
        // An arrow moves the focus with the pick, as a radio group does; a
        // number key does not steal it from wherever the reader was.
        if (event.key.startsWith("Arrow")) rows.current[action.letter]?.focus();
        return;
      }
      if (action.kind === "check") {
        check(picked);
        return;
      }
      next();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [answered, check, done, letters, mode, next, picked]);

  if (!question) return null;

  const chosen = answered?.chosen ?? "";
  const position =
    place ?? (showPosition ? `${labelPrefix} ${at + 1} of ${questions.length}` : "");
  const save = saves[question.id] ?? (answered && initialAnswers?.[question.id] ? "saved" : undefined);

  // The group's one tab stop: what the reader picked, what they chose if the
  // question is already answered, or the first row.
  const tabbable = (answered ? chosen : picked) || letters[0] || "";

  function rowClass(letter: string): string {
    if (!answered) return picked === letter ? "qp-row qp-row-picked" : "qp-row";
    if (letter === question.answer) return "qp-row qp-row-correct";
    if (letter === chosen) return "qp-row qp-row-chosen-wrong";
    return "qp-row qp-row-out";
  }

  function markFor(letter: string): string {
    if (!answered) return "";
    if (letter === question.answer) {
      return letter === chosen ? "Your answer · correct" : "Correct";
    }
    return letter === chosen ? "Your answer" : "";
  }

  return (
    <div className={`qp qp-${mode}`} data-mode={mode} ref={root}>
      {/* The margin label, the same one every block of the reading carries:
          what this is, and the id it is filed under, right-aligned in the
          104px gutter from 1180px up and gone below that, where there is no
          margin to put it in. It belongs to the inline card only — a run has
          no reading beside it to keep a gutter for. */}
      {mode === "inline" && (
        <p className="qp-gut">
          <b>Q {String(at + 1).padStart(2, "0")}</b>
          {question.id}
        </p>
      )}
      <div className="qp-col">
      {(position || question.primary_rule) && (
        <p className="qp-lab">
          {position}
          {question.primary_rule && (
            <>
              {position && <span className="qp-sep"> · </span>}
              Rule {question.primary_rule}
            </>
          )}
        </p>
      )}

      <div className="qp-stem">
        <Markdown md={question.stem} />
      </div>

      <KeyHint count={letters.length} />
      <div className="qp-choices" role="radiogroup" aria-label="Choices">
        {letters.map((letter) => (
          <button
            key={letter}
            type="button"
            role="radio"
            aria-checked={answered ? letter === chosen : picked === letter}
            // Roving tabindex: one stop for the whole group, the way a radio
            // group works. Tab reaches the picked row, or the first when
            // nothing is picked yet, and the arrows move from there.
            tabIndex={tabbable === letter ? 0 : -1}
            ref={(el) => {
              rows.current[letter] = el;
            }}
            disabled={!!answered}
            className={rowClass(letter)}
            onClick={() => setPicked(letter)}
          >
            <span className="qp-ltr">{letter}</span>
            <span className="qp-txt">
              <InlineMarkdown md={question.options[letter] ?? ""} />
            </span>
            <span className="qp-mk">
              {answered && letter === question.answer && (
                <span aria-hidden="true" className="qp-tick">
                  ✓{" "}
                </span>
              )}
              {markFor(letter)}
            </span>
          </button>
        ))}
      </div>

      {!answered && (
        <div className="qp-bar">
          <button
            type="button"
            className="qp-check"
            disabled={!picked}
            onClick={() => check(picked)}
          >
            Check
          </button>
          <span className="qp-hint">
            Press 1 to 4 to choose <span className="qp-sep">·</span> Enter to
            check
          </span>
        </div>
      )}

      {answered && (
        <>
          <Explanation question={question} chosen={chosen} focusRef={explanation} />
          {done ? (
            <p className="qp-hint qp-hint-done">
              {questions.length} of {questions.length} answered.
            </p>
          ) : last && after ? (
            <div className="qp-bar">{after}</div>
          ) : (
            <div className="qp-bar">
              <button type="button" className="qp-check" onClick={next}>
                {last ? "Done" : "Next question"}
              </button>
              {!last && (
                <span className="qp-hint">Press N for the next question</span>
              )}
            </div>
          )}
        </>
      )}

      {/* The marking, announced once. Only what changes on a check lives in
          here: a link inside a live region is read out as it appears and is
          then a control the reader has to go and find, so the offer of an
          account sits below it as ordinary page content. */}
      <div aria-live="polite" className="qp-live">
        <span className="sr-only">
          {answered
            ? `${answered.correct ? "Right" : "Wrong"}. The answer is ${question.answer}.`
            : ""}
        </span>
        {answered && signedIn && save === "saved" && (
          <p className="qp-note qp-note-quiet">Recorded</p>
        )}
        {answered && signedIn && save === "failed" && (
          <p className="qp-note qp-note-quiet">Could not save this answer.</p>
        )}
        {answered && signedIn && save === "dailyLimit" && (
          <p className="qp-note qp-note-quiet">{DAILY_LIMIT_MESSAGE}</p>
        )}
      </div>

      {answered && !signedIn && <AccountPrompt />}
      {/* Loaded signed in, and the server now says no one is (F3-17). */}
      {answered && signedIn && save === "needsAccount" && <SignedOutPrompt />}
      </div>
    </div>
  );
}
