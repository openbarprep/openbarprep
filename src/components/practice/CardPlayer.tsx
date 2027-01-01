"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Markdown } from "@/lib/content/markdown";
import { chapterNo } from "@/lib/content/questions";
import type { Card } from "@/lib/content/practice";
import { AccountPrompt, SignedOutPrompt } from "./AccountPrompt";

/**
 * What `reviewCardAction` answers. Declared here rather than imported so the
 * component never pulls the server action's module (and the database client
 * behind it) into the browser bundle: the page hands the action down as a
 * prop, the way the section screen hands `recordAttemptAction` to the
 * question player.
 */
export type RateResult = { ok: true; due: string } | { ok: false; needsAccount?: true };

export type RateFn = (input: {
  course: string;
  cardId: string;
  rating: number;
}) => Promise<RateResult>;

/**
 * How long a rated button holds its amber before the deck moves on.
 *
 * A rating is one keystroke and the next card is what the reader wants, so
 * the pause is as short as a press can be seen: long enough that the button
 * they pressed visibly goes down, short enough that nobody waits for it. A
 * mouse gets `:active` for free; a key press has nothing to show without it.
 *
 * 220ms rather than 150: at 150 the amber was gone before a browser driver
 * could look at it, and a press a test cannot see is close to a press a reader
 * cannot see either.
 */
const PRESS_MS = 220;

/**
 * The four ratings, in the order the keys 1 to 4 press them.
 *
 * Each carries the word the scheduler uses and the words a reader would use.
 * "Again" and "Good" are the engine's names for two very different things and
 * neither says what it means to somebody holding a card, so the plain half is
 * printed beside it rather than left to be learnt.
 *
 * Which means the plain half has to be plain. "Hard — hard" and "Easy — easy"
 * were two of the four telling the reader nothing twice, and a reader
 * deciding between four buttons reads the glosses, not the labels: what
 * separates Hard from Good is whether the answer came, and what separates
 * Easy from Good is whether it had to be fetched at all.
 */
export const RATING_ROWS = [
  { rating: 1, label: "Again", hint: "forgot it" },
  { rating: 2, label: "Hard", hint: "got there slowly" },
  { rating: 3, label: "Good", hint: "knew it" },
  { rating: 4, label: "Easy", hint: "no thinking needed" },
] as const;

/** Typing in a field is typing, not a keyboard shortcut. */
function inField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  return el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName);
}

/**
 * The back without the place it came from, when its last words are that
 * place: every card in the deck ends "(Chapter 1, section 1.1.2)", and the
 * pointer line under the back says the same thing (F2-21 in the October
 * audit). Only this card's own chapter and section are taken off, so a back
 * that names somewhere else keeps it. The card files keep the words: the
 * printed deck still needs them.
 */
export function backWithoutPlace(back: string, chapter: number, section: string): string {
  const place = `(Chapter ${chapter}, section ${section})`;
  const trimmed = back.trimEnd();
  for (const tail of [place, `${place}.`]) {
    if (trimmed.endsWith(tail)) return trimmed.slice(0, -tail.length).trimEnd();
  }
  return back;
}

/**
 * One card, front and (once asked for) back. Pure: no state, no handlers, so
 * both faces can be rendered and read straight out of static markup.
 *
 * The front is body type — it is a question a reader answers in their head,
 * not a label. The line above it says where they are and under which rule;
 * the line under the back says where in the book the card comes from, and is
 * mono like every other pointer on the site.
 */
export function CardFace({
  course,
  card,
  at,
  total,
  shown,
}: {
  course: string;
  card: Card;
  at: number;
  total: number;
  shown: boolean;
}) {
  const no = chapterNo(card.chapter);
  return (
    <>
      {/* Where the reader is, and under which rule. NOT the chapter: the
          breadcrumb above the deck already says which chapter this run is,
          and the pointer under the back says it again for the card itself —
          three tellings of one fact on one screen. */}
      <p className="cp-lab">
        Card {at + 1} of {total}
        {card.rule && (
          <>
            <span className="qp-sep"> · </span>Rule {card.rule}
          </>
        )}
      </p>

      {/* Once the card is turned over the answer is the object on the screen
          and the prompt is context for it, so the prompt steps back a size
          and into grey and the back takes the weight. */}
      <div className={shown ? "cp-front cp-front-asked" : "cp-front"}>
        <Markdown md={card.front} />
      </div>

      {shown && (
        <div className="cp-back">
          <div className="cp-back-body">
            <Markdown md={no > 0 ? backWithoutPlace(card.back, no, card.section) : card.back} />
          </div>
          {/* Where the card comes from, said once, and a way there. */}
          <p className="cp-ptr">
            {no > 0 ? (
              <Link href={`/${course}/chapters/${no}/${card.section}`}>
                Chapter {no}
                <span className="qp-sep"> · </span>Section {card.section}
              </Link>
            ) : (
              <>
                {card.chapter}
                <span className="qp-sep"> · </span>Section {card.section}
              </>
            )}
          </p>
        </div>
      )}
    </>
  );
}

/** The quiet line's contents: where the last card landed, or why nothing
 * was saved. */
type CardNote =
  | { kind: "due"; due: string }
  | { kind: "failed" }
  | { kind: "needsAccount" }
  | null;

export type CardPlayerProps = {
  course: string;
  cards: Card[];
  signedIn: boolean;
  /** The action that saves a rating. Absent for a visitor. */
  onRate?: RateFn;
  /** Where "Back to flashcards" goes. */
  hubHref: string;
};

/**
 * The flashcard player: front, "Show the answer", back, four ratings.
 *
 * A rating is one keystroke and moves on, because that is the whole point of
 * a deck — so the amber a pressed button takes is the press itself, held
 * while the rating is in flight and drawn by `:active` under a mouse. Where
 * the card lands next is reported on the quiet line under the deck rather
 * than by holding the reader on a card they have already rated.
 *
 * Signed out the deck works the same way and saves nothing; the one line
 * under it says so after the first rating.
 */
/**
 * The attributes that say what was last pressed and on which card — test
 * instrumentation, and not part of what a reader is served.
 *
 * The amber a press draws lasts a fifth of a second, which is a state a
 * browser driver can miss, so the deck's own spec reads these instead. They
 * are of no use to anybody on the live site, and `NODE_ENV` is a constant at
 * build time, so in production the branch and the attributes both go.
 */
function ratingMarks(
  rating: { cardId: string; rating: number } | null,
): Record<string, string> {
  if (process.env.NODE_ENV === "production" || !rating) return {};
  return {
    "data-rated": String(rating.rating),
    "data-rated-card": rating.cardId,
  };
}

export function CardPlayer({
  course,
  cards,
  signedIn,
  onRate,
  hubHref,
}: CardPlayerProps) {
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(false);
  const [rated, setRated] = useState(0);
  // Keyed to the card, not just the rating: the deck moves on the moment a
  // rating is given, and an unkeyed "pressed" would light the same button on
  // the NEXT card while the save is still in flight.
  const [pressed, setPressed] = useState<{ cardId: string; rating: number } | null>(
    null,
  );
  const [note, setNote] = useState<CardNote>(null);
  // The last rating this run has given, and the card it was given to. Unlike
  // `pressed` this is never cleared, so it outlives the amber the press drew:
  // it is what says WHICH of the four went in, after the moment has passed.
  const [rating, setRating] = useState<{ cardId: string; rating: number } | null>(
    null,
  );

  const total = cards.length;
  const card = cards[at];
  const last = at >= total - 1;

  // The pause between the press and the next card. Held in a ref so a second
  // rating cannot be given while the first is still on screen, and so it can
  // be cancelled if the reader leaves the deck mid-press.
  const moving = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (moving.current) clearTimeout(moving.current);
    },
    [],
  );

  const rate = useCallback(
    (rating: number) => {
      if (!card || done || moving.current) return;
      setPressed({ cardId: card.id, rating });
      setRating({ cardId: card.id, rating });
      setRated((n) => n + 1);
      if (onRate) {
        setNote(null);
        onRate({ course, cardId: card.id, rating })
          .then((result) => {
            if (result.ok) setNote({ kind: "due", due: result.due });
            else setNote({ kind: result.needsAccount ? "needsAccount" : "failed" });
          })
          .catch(() => setNote({ kind: "failed" }));
      }
      // The button stays down for a beat before the deck moves. Without it a
      // key press rates and advances inside one frame, and the reader never
      // sees which of the four they pressed.
      moving.current = setTimeout(() => {
        moving.current = null;
        setPressed(null);
        if (last) {
          setDone(true);
          return;
        }
        setShown(false);
        setAt((i) => Math.min(i + 1, total - 1));
      }, PRESS_MS);
    },
    [card, course, done, last, onRate, total],
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (inField(event.target)) return;
      const el = event.target as HTMLElement | null;
      const onButton = el?.tagName === "BUTTON";
      const key = event.key;
      if (key === " " || key === "Spacebar" || key === "s" || key === "S") {
        // A focused button already turns a space into its own click.
        if (onButton && key !== "s" && key !== "S") return;
        if (shown || done) return;
        event.preventDefault();
        setShown(true);
        return;
      }
      if (key >= "1" && key <= "4") {
        if (!shown || done) return;
        event.preventDefault();
        rate(Number(key));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [done, rate, shown]);

  if (!card) return null;

  if (done) {
    return (
      <div className="cp cp-done" {...ratingMarks(rating)}>
        <p className="cp-lab">
          Done<span className="qp-sep"> · </span>
          {total} {total === 1 ? "card" : "cards"}
        </p>
        <p className="cp-donehead">You have been through the whole queue.</p>
        <Link className="cp-again" href={hubHref}>
          Back to flashcards
        </Link>
        <Line note={note} signedIn={signedIn} rated={rated} />
      </div>
    );
  }

  return (
    <div
      className="cp"
      // What the reader last pressed, and on which card. The amber the press
      // draws lasts a fifth of a second; this says the same thing out loud and
      // does not expire, which is what the deck's own test reads. It is test
      // instrumentation, so it is not in what a reader is served: `NODE_ENV`
      // is inlined at build time, and the attributes go with the branch.
      {...ratingMarks(rating)}
    >
      <CardFace course={course} card={card} at={at} total={total} shown={shown} />

      {!shown ? (
        <div className="cp-bar">
          <button type="button" className="qp-check" onClick={() => setShown(true)}>
            Show the answer
          </button>
          <span className="qp-hint">Press Space</span>
        </div>
      ) : (
        <div
          className="cp-rates"
          role="group"
          aria-label="How well did you know it"
        >
          {RATING_ROWS.map(({ rating, label, hint }) => (
            <button
              key={rating}
              type="button"
              // The weight of the rating is the thickness of its left bar,
              // drawn off this attribute: Again is a 4px bar and Easy a
              // hairline, so the four read as a scale down the stack rather
              // than as four equal boxes to choose between.
              data-weight={rating}
              className={
                pressed && pressed.cardId === card.id && pressed.rating === rating
                  ? "cp-rate cp-rate-on"
                  : "cp-rate"
              }
              onClick={() => rate(rating)}
            >
              <span className="cp-key">{rating}</span>
              <span className="cp-word">{label}</span>
              <span className="cp-hint">{hint}</span>
            </button>
          ))}
        </div>
      )}

      <Line note={note} signedIn={signedIn} rated={rated} />
    </div>
  );
}

/** The quiet line under the deck: where the last card landed, or the one
 * thing a visitor is told.
 *
 * Only the receipt is announced. A link inside a live region is read out as it
 * appears and is then a control the reader has to go and find, so the offer of
 * an account sits BELOW the region as ordinary page content — the same fix the
 * question player carries. */
function Line({
  note,
  signedIn,
  rated,
}: {
  note: CardNote;
  signedIn: boolean;
  rated: number;
}) {
  const offer = !signedIn && rated > 0;
  // Loaded signed in, and the server now says no one is (F3-17).
  const signedOut = signedIn && note?.kind === "needsAccount";
  return (
    <>
      <div aria-live="polite" className="qp-live">
        {signedIn && note?.kind === "due" && (
          <p className="qp-note qp-note-quiet">Next review: {note.due}</p>
        )}
        {signedIn && note?.kind === "failed" && (
          <p className="qp-note qp-note-quiet">Could not save this rating.</p>
        )}
      </div>
      {offer && <AccountPrompt variant="cards" />}
      {signedOut && <SignedOutPrompt />}
    </>
  );
}
