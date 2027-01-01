/**
 * One run of flashcards: the daily queue, a chapter, or the whole deck.
 *
 * The scope is the URL — `due`, `all`, or `ch-7` — and anything else is a
 * wrong URL, not an empty deck, so it 404s before a file is read. Signed in,
 * the order is `dueQueue`'s (owed, then never seen, then known; cards on a
 * rule the reader is getting wrong first inside each). Signed out there is
 * nothing scheduled and nothing missed, so the deck comes in file order.
 *
 * `force-dynamic`: the queue is one reader's and it turns over daily.
 */

import Link from "next/link";
import { notFound } from "next/navigation";
import { reviewCardAction } from "../../../actions";
import { CardPlayer } from "@/components/practice/CardPlayer";
import { listCourses } from "@/lib/content/course";
import { getChapterList } from "@/lib/content/loaders";
import { getCards, type Card } from "@/lib/content/practice";
import { getDb } from "@/lib/db";
import { dueQueue, missedRulesFor, type CardScope } from "@/lib/study/cards";
import { drizzleRepo } from "@/lib/study/repo";
import { readPlanContext } from "../../../enrollment-read";
import { logError } from "@/lib/log";
import { describePage } from "@/lib/content/descriptions";

export const dynamic = "force-dynamic";

type Params = { course: string; scope: string };

/**
 * The URL's scope word, or null.
 *
 * `ch-07` and `ch-7.0` are not second URLs for chapter 7: the number has to
 * be written the way the chapter list writes it, and it has to name a chapter
 * this course actually has.
 */
function parseScope(scope: string, chapters: number[]): CardScope | null {
  if (scope === "due" || scope === "all") return scope;
  const m = /^ch-(\d+)$/.exec(scope);
  if (!m) return null;
  const no = Number(m[1]);
  if (String(no) !== m[1] || !chapters.includes(no)) return null;
  return { chapter: no };
}

/** What the screen calls this run. */
function scopeTitle(scope: CardScope, title: string | undefined): string {
  if (scope === "due") return "Due today";
  if (scope === "all") return "The whole deck";
  return `Chapter ${scope.chapter}${title ? ` · ${title}` : ""}`;
}

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course, scope } = await params;
  if (!listCourses().includes(course)) return { title: "Not found" };
  const chapters = getChapterList(course);
  const parsed = parseScope(scope, chapters.map((c) => c.no));
  if (!parsed) return { title: "Not found" };
  const title =
    typeof parsed === "string"
      ? undefined
      : chapters.find((c) => c.no === parsed.chapter)?.title;
  const name = scopeTitle(parsed, title);
  return {
    title: `${name} · Flashcards`,
    description: describePage("meta.cardsScope", { name }),
  };
}

export default async function CardScopePage({ params }: { params: Promise<Params> }) {
  const { course, scope } = await params;
  if (!listCourses().includes(course)) notFound();

  const chapters = getChapterList(course);
  const parsed = parseScope(scope, chapters.map((c) => c.no));
  if (!parsed) notFound();

  // The reader's own calendar day, in the zone they saved at onboarding — the
  // same day Today counts cards against. `new Date()` here would be UTC, and
  // the queue would turn over at the wrong midnight for everyone not on it.
  const { userId, today } = await readPlanContext(course);
  const fileOrder = (): Card[] =>
    typeof parsed === "string" ? getCards(course) : getCards(course, parsed.chapter);

  let cards = fileOrder();
  if (userId) {
    try {
      const repo = drizzleRepo(getDb());
      const missed = await missedRulesFor(repo, userId, course);
      cards = await dueQueue(repo, userId, course, parsed, today, missed);
    } catch (e) {
      logError("page.cards.scope", e);
      // No database reachable: the deck still browses, in file order, and the
      // ratings simply do not land.
      cards = fileOrder();
    }
  }

  const chapterTitle =
    typeof parsed === "string"
      ? undefined
      : chapters.find((c) => c.no === parsed.chapter)?.title;
  const hubHref = `/${course}/practice/cards`;

  return (
    <div className="cpwrap">
      <div className="cphead">
        {/* The page's heading (F2-13 in the October audit): it had none, so
            a screen reader could not jump to the start of the deck. Same
            mono line as before. "Flashcards" is said, not shown: the tab
            title and "Back to flashcards" beside it already show it. */}
        <h1 className="label">
          <span className="sr-only">Flashcards: </span>
          {scopeTitle(parsed, chapterTitle)}
        </h1>
        <Link className="cphead-back" href={hubHref}>
          Back to flashcards
        </Link>
      </div>

      {cards.length === 0 ? (
        <p className="cp-none">
          {parsed === "due"
            ? "Nothing is due today. Open a chapter or the whole deck to go further."
            : "No cards are filed here."}
        </p>
      ) : (
        <CardPlayer
          course={course}
          cards={cards}
          signedIn={!!userId}
          onRate={userId ? reviewCardAction : undefined}
          hubHref={hubHref}
        />
      )}
    </div>
  );
}
