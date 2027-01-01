/**
 * The flashcard hub: the whole deck, the daily queue, and the 24 chapters.
 *
 * The grammar is the chapter map's — a heading with the count beside it, then
 * hairline rows. Signed in there is one more line at the top, the cards that
 * are actually owed today; signed out that line is absent, because nothing is
 * scheduled for a reader whose ratings are not kept.
 *
 * `force-dynamic`: the due count is one reader's, and it changes every day
 * without the files changing at all.
 */

import Link from "next/link";
import { notFound } from "next/navigation";
import { AccountPrompt } from "@/components/practice/AccountPrompt";
import { listCourses } from "@/lib/content/course";
import { getChapterList } from "@/lib/content/loaders";
import { getCards } from "@/lib/content/practice";
import { getDb } from "@/lib/db";
import { dueCount, reviewedByChapter } from "@/lib/study/cards";
import { drizzleRepo } from "@/lib/study/repo";
import { readPlanContext } from "../../enrollment-read";
import { logError } from "@/lib/log";
import { describePage } from "@/lib/content/descriptions";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ course: string }> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) return { title: "Not found" };
  return {
    title: "Flashcards",
    description: describePage("meta.cards", { cards: getCards(course).length }),
  };
}

type Params = { course: string };

/**
 * How many cards are owed today, or null when there is no database to ask.
 *
 * `dueCount` counts the DUE tier alone — cards this reader has rated whose
 * day has come back round. Deliberately not `dueQueue("due").length`: that
 * queue is what the reader should *see* today and carries every card they
 * have never rated, so on a fresh account it would print "Due today: 342"
 * over a deck nobody has touched.
 */
async function owedToday(
  userId: string,
  course: string,
  today: string,
): Promise<number | null> {
  try {
    return await dueCount(drizzleRepo(getDb()), userId, course, today);
  } catch (e) {
    logError("page.cards.due", e);
    // No database reachable (a keyless deployment): the deck still browses.
    return null;
  }
}

/**
 * How much of each chapter this reader has already been through, or null when
 * there is no database to ask. One read for the whole screen.
 */
async function seenByChapter(
  userId: string,
  course: string,
  chapters: number[],
): Promise<Map<number, number> | null> {
  try {
    return await reviewedByChapter(drizzleRepo(getDb()), userId, course, chapters);
  } catch (e) {
    logError("page.cards.seen", e);
    return null;
  }
}

/**
 * The word that says what clicking a row does, with the arrow that appears
 * when the row is under the pointer. Grey enough to stay quiet, dark enough
 * to be read.
 */
function Go({ word }: { word: string }) {
  return (
    <span className="crow-go">
      {word}
      <span aria-hidden="true" className="crow-go-arw">
        →
      </span>
    </span>
  );
}

export default async function CardsHubPage({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();

  const deck = getCards(course);
  const chapters = getChapterList(course);
  const perChapter = new Map(
    chapters.map((c) => [c.no, getCards(course, c.no).length]),
  );
  // The reader's own calendar day, worked out in the zone they saved at
  // onboarding — the same day Today counts cards against. `new Date()` here
  // would be UTC, and a reader in Kolkata would be told nothing is owed for
  // the first five and a half hours of their day. A visitor with no session
  // has no zone to read, and `readPlanContext` gives them UTC.
  const { userId, today } = await readPlanContext(course);
  const due = userId ? await owedToday(userId, course, today) : null;
  const seen = userId
    ? await seenByChapter(userId, course, chapters.map((c) => c.no))
    : null;
  const href = (scope: string) => `/${course}/practice/cards/${scope}`;

  return (
    <div className="cardswrap">
      <div className="maphead">
        <h1>Flashcards</h1>
        <p className="mstat">
          {deck.length} {deck.length === 1 ? "card" : "cards"}
        </p>
      </div>

      {due !== null && (
        <>
          <p className="label cards-lab">Today</p>
          <ul className="cardslist">
            <li>
              <Link className="crow crow-due" href={href("due")}>
                <span className="crow-no">·</span>
                <span className="crow-title">Due today: {due}</span>
                <span className="crow-m">
                  {due === 0 ? "nothing owed" : "start the queue"}
                </span>
                <Go word="Review" />
              </Link>
            </li>
          </ul>
        </>
      )}

      <p className="label cards-lab">By chapter</p>
      <ul className="cardslist cardslist-ch">
        {chapters.map((c) => (
          <li key={c.no}>
            <Link className="crow" href={href(`ch-${c.no}`)}>
              {/* Two digits, as the chapter map numbers chapters (F2-20). */}
              <span className="crow-no">{String(c.no).padStart(2, "0")}</span>
              <span className="crow-title">{c.title}</span>
              <span className="crow-m">
                {perChapter.get(c.no) ?? 0} cards
                {seen && (
                  <>
                    <span className="qp-sep"> · </span>
                    {seen.get(c.no) ?? 0} reviewed
                  </>
                )}
              </span>
              <Go word="Open" />
            </Link>
          </li>
        ))}
      </ul>

      {/* "The deck" is what this thing is called on the practice hub, so it
          is what it is called here. */}
      <p className="label cards-lab">The deck</p>
      <ul className="cardslist">
        <li>
          <Link className="crow" href={href("all")}>
            <span className="crow-no">·</span>
            <span className="crow-title">The whole deck</span>
            <span className="crow-m">{deck.length} cards</span>
            <Go word="Open" />
          </Link>
        </li>
      </ul>

      {!userId && (
        <div className="cards-note">
          <p className="qp-note">
            Ratings are not saved until you have an account.
          </p>
          <AccountPrompt variant="cards" />
        </div>
      )}
    </div>
  );
}
