"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * The one line a visitor sees after their first answer. Reading and answering
 * need no account; this says what an account adds and nothing else, and it
 * comes back to the page the reader was on.
 *
 * It is true now (F3-08): a visitor's answers are kept in this browser, and
 * the first signed-in visit offers to add them to the new account.
 *
 * Flashcard ratings are not kept that way, so under the cards (`variant
 * "cards"`) the line promises only what an account does from the day it is
 * made: it saves the ratings from then on.
 */
const PROMPT = {
  answers: "Create a free account to keep your progress.",
  cards: "Create a free account to save your card ratings from now on.",
} as const;

export function AccountPrompt({
  variant = "answers",
}: {
  /** Which promise: questions (kept in the browser) or flashcards (not). */
  variant?: keyof typeof PROMPT;
} = {}) {
  const path = usePathname();
  const href = path ? `/sign-up?next=${encodeURIComponent(path)}` : "/sign-up";
  return (
    <p className="qp-note">
      <Link className="qp-note-link" href={href}>
        {PROMPT[variant]}
      </Link>
    </p>
  );
}

/**
 * The line a reader sees when the page was loaded signed in and the server
 * now says there is no one signed in: the session ran out, or they signed
 * out in another tab (F3-17 in the October audit). They have an account, so
 * offering to make one was wrong. Sign-in comes back to this page.
 */
export function SignedOutPrompt() {
  const path = usePathname();
  const href = path ? `/sign-in?next=${encodeURIComponent(path)}` : "/sign-in";
  return (
    <p className="qp-note">
      <Link className="qp-note-link" href={href}>
        You have been signed out. Sign in again to keep saving.
      </Link>
    </p>
  );
}
