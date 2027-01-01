/**
 * The practice hub: every way into the bank on one screen.
 *
 * Same grammar as the chapter map — a heading with a mono stat beside it, then
 * blocks of hairline rows under mono headings — because a reader who has used
 * the map already knows how to read this. Four blocks: the ten bank rounds,
 * the twelve subject mixes, the misses queue, the cards.
 *
 * Server component. It reads the user, so it renders per request; nothing here
 * is interactive beyond the links. The two client islands are a visitor's: the
 * account prompt, and the round rows, which carry this browser's own counts.
 */

import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { AccountPrompt } from "@/components/practice/AccountPrompt";
import { Go, RoundRow, questions, roundKey } from "@/components/practice/RoundRow";
import { VisitorRounds } from "@/components/practice/VisitorRounds";
import { listCourses, loadManifest } from "@/lib/content/course";
import { getCards, getRound, getRounds } from "@/lib/content/practice";
import { courseHref, studyAidLinks } from "@/lib/nav";
import { t } from "@/lib/messages";
import { getDb } from "@/lib/db";
import { drizzleRepo, type Attempt } from "@/lib/study/repo";
import { MISS_IS, practiceMisses } from "@/lib/study/attempts";
import { masteryBySubject, strongestWeakest } from "@/lib/study/mastery";
import { mixedSetSize } from "@/lib/study/runs";
import { currentUser, hasSupabaseSession } from "@/lib/supabase/server";
import { logError } from "@/lib/log";

type Params = { course: string };

/** The page reads the signed-in reader's answers, so it is never static. */
export const dynamic = "force-dynamic";

export const metadata = { title: "Practice", description: t("meta.practice") };

/** How one round stands for this reader. */
type RoundStat = { answered: number; correct: number };

/** What the signed-in half of the screen needs, or null for a visitor. */
type Standing = {
  rounds: Map<number, RoundStat>;
  /** The rounds this reader has run to the end, by round number. A round is
   * done when a run of it was closed, not when its questions happen all to
   * have been answered at some point. */
  finished: Set<number>;
  misses: number;
  best: { strongest: string; weakest: string } | null;
};

/**
 * The reader's standing across the whole hub, in one pass over their answers
 * and one look at their finished runs.
 *
 * Round progress counts attempts made in `round` mode only: answering a bank
 * question while reading a chapter, or inside a mixed set, is not progress
 * through that round. The newest answer to each question is the one that
 * counts, and the rows arrive newest first, so the first one seen wins.
 *
 * Whether a round is DONE is a different question from how many of its
 * questions have an answer, and it is the runs that answer it: a round is
 * done when the reader ran one to the end and it was closed.
 */
async function standing(userId: string, course: string): Promise<Standing> {
  const repo = drizzleRepo(getDb());
  const roundIds = new Map<number, string[]>();
  for (const { n } of getRounds(course))
    roundIds.set(n, getRound(course, n).map((q) => q.id));

  const rows: Attempt[] = await repo.attemptsFor(userId, course);
  const newestRound = new Map<string, Attempt>();
  for (const row of rows)
    if (row.mode === "round" && !newestRound.has(row.questionId))
      newestRound.set(row.questionId, row);

  const rounds = new Map<number, RoundStat>();
  for (const [n, ids] of roundIds) {
    let answered = 0;
    let correct = 0;
    for (const id of ids) {
      const row = newestRound.get(id);
      if (!row) continue;
      answered++;
      if (row.correct) correct++;
    }
    rounds.set(n, { answered, correct });
  }

  // A round's ref is its number written down; anything else in the column
  // belongs to a round this course no longer has.
  const finished = new Set(
    (await repo.finishedRefs(userId, course, "round"))
      .map((ref) => Number(ref))
      .filter((n) => Number.isInteger(n)),
  );

  // The same number the misses row links to, so the hub and the page agree.
  const misses = (await practiceMisses(repo, userId, course)).length;
  const pair = strongestWeakest(await masteryBySubject(repo, userId, course));
  return {
    rounds,
    finished,
    misses,
    best: pair
      ? { strongest: pair.strongest.name, weakest: pair.weakest.name }
      : null,
  };
}

export default async function PracticeHubPage({
  params,
}: {
  params: Promise<Params>;
}) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();

  const base = courseHref(course, "practice");
  const rounds = getRounds(course);
  const subjects = loadManifest(course).subjects;
  const total = rounds.reduce((n, r) => n + r.count, 0);
  const cards = getCards(course).length;

  // Reading and running need no account; the account only decides whether a
  // row carries numbers. A visitor is never asked Supabase about.
  const user = hasSupabaseSession(await cookies()) ? await currentUser() : null;
  // The screen is worth serving even when the database is not answering: the
  // rounds, the mixes and the cards are files on disk. Only the numbers go.
  let stand: Standing | null = null;
  if (user) {
    try {
      stand = await standing(user.id, course);
    } catch (e) {
      logError("page.practice", e);
      stand = null;
    }
  }

  return (
    <div className="mapwrap">
      <div className="maphead">
        <h1>Practice</h1>
        {/* What is on this page, not what is in its first block. The rounds
            and the mixed sets are two cuts of the same bank, so the bank is
            counted once; the deck is the other thing here. */}
        <p className="mstat">
          {questions(total)} <span aria-hidden="true">·</span> {cards} cards
        </p>
      </div>

      {/* The deck's own block is under twenty-two rows (W13, December audit). */}
      <p className="prac-best">
        <Link className="exam-link" href={`${base}/cards`}>
          Go to the flashcards
        </Link>
      </p>

      {stand?.best && (
        <p className="prac-best">
          Strongest: {stand.best.strongest} <span aria-hidden="true">·</span>{" "}
          Weakest: {stand.best.weakest}
        </p>
      )}

      <section className="prac-blk" aria-labelledby="prac-rounds">
        <h2 className="subj-h">
          <span id="prac-rounds">Bank rounds</span>
          <span className="subj-band">the whole bank, in ten sittings</span>
        </h2>
        {user ? (
          rounds.map((round) => {
            const stat = stand?.rounds.get(round.n);
            return (
              <RoundRow
                key={round.n}
                round={round}
                base={base}
                inPlan
                stat={stat && { ...stat, done: stand?.finished.has(round.n) ?? false }}
              />
            );
          })
        ) : (
          // The same rows for every visitor; what their own browser kept is
          // filled in there (W8, December audit).
          <VisitorRounds
            course={course}
            base={base}
            rounds={rounds.map((round) => ({
              ...round,
              key: roundKey(getRound(course, round.n)),
            }))}
          />
        )}
      </section>

      <section className="prac-blk" aria-labelledby="prac-mixed">
        <h2 className="subj-h">
          <span id="prac-mixed">Mixed sets</span>
          <span className="subj-band">up to twenty questions from one subject</span>
        </h2>
        {subjects.map((subject, i) => (
          <Link
            key={subject.name}
            className="prac-row"
            href={`${base}/mixed/${i}`}
            aria-labelledby={`prac-s${i}-no prac-s${i}-t`}
            aria-describedby={`prac-s${i}-f`}
          >
            <span className="prac-no" id={`prac-s${i}-no`}>
              S{i + 1}
            </span>
            <span className="prac-title" id={`prac-s${i}-t`}>
              {subject.name}
            </span>
            <span className="prac-meta">
              <span className="prac-facts" id={`prac-s${i}-f`}>
                {/* How many, then what of — the same two columns a round's
                    row fills, so the counts line up down the whole page
                    rather than each block lining up only with itself. */}
                <span className="prac-m prac-f1">{questions(mixedSetSize(course, i))}</span>
                <span className="prac-m prac-f2">{subject.band} of the exam</span>
              </span>
              <span className="prac-act">
                <Go word="Run" />
              </span>
            </span>
          </Link>
        ))}
      </section>

      <section className="prac-blk" aria-labelledby="prac-misses">
        <h2 className="subj-h">
          <span id="prac-misses">Misses</span>
          <span className="subj-band">what you got wrong, until you do not</span>
        </h2>
        {/* The branch is the account, not the query. A signed-in reader whose
            answers we could not read this second has an account; offering
            them one would be the wrong sentence, and the row would be wrong
            too, so they are told plainly that the number is missing. */}
        {!user ? (
          <div className="prac-note">
            <p className="prac-lead">{MISS_IS}</p>
            <AccountPrompt />
          </div>
        ) : stand ? (
          <Link
            className="prac-row"
            href={`${base}/misses`}
            aria-labelledby="prac-miss-t"
            aria-describedby="prac-miss-f"
          >
            {/* No number, but the cell it would have sat in is still there:
                a title that hangs sixty pixels left of every other title was
                the loudest thing wrong with this page. */}
            <span className="prac-no" />
            <span className="prac-title" id="prac-miss-t">
              Questions you missed
            </span>
            <span className="prac-meta">
              <span className="prac-facts" id="prac-miss-f">
                <span className="prac-m prac-f1">
                  {stand.misses === 0
                    ? "nothing missed yet"
                    : questions(stand.misses)}
                </span>
              </span>
              <span className="prac-act">
                <Go word="Run" />
              </span>
            </span>
          </Link>
        ) : (
          <div className="prac-note">
            <p className="prac-m">Could not load your misses right now.</p>
          </div>
        )}
      </section>

      {/* Four blocks, four headings of the same shape. This one used to be a
          bare label, on the reasoning that a two-part header over a single
          row was furniture — but it sat next to three headers that have a
          right-hand kicker, and the odd one out read as unfinished. */}
      <section className="prac-blk" aria-labelledby="prac-cards">
        <h2 className="subj-h">
          <span id="prac-cards">Flashcards</span>
          <span className="subj-band">one card at a time, scheduled as it goes</span>
        </h2>
        <Link
          className="prac-row"
          href={`${base}/cards`}
          aria-labelledby="prac-deck-t"
          aria-describedby="prac-deck-f"
        >
          <span className="prac-no" />
          <span className="prac-title" id="prac-deck-t">
            The deck
          </span>
          <span className="prac-meta">
            <span className="prac-facts" id="prac-deck-f">
              <span className="prac-m prac-f1">
                {cards} {cards === 1 ? "card" : "cards"}
              </span>
            </span>
            <span className="prac-act">
              <Go word="Open" />
            </span>
          </span>
        </Link>
      </section>

      {/* The finished study documents, from here too: the mobile tab
          bar has no room for more tabs (B2 in the pre-beta audit), so a
          phone reaches them through this hub instead of the sidebar group
          desktop gets. */}
      <section className="prac-blk" aria-labelledby="prac-aids">
        <h2 className="subj-h">
          <span id="prac-aids">{t("studyAids.title")}</span>
        </h2>
        {studyAidLinks(course).map(({ href, label }) => (
          <Link key={href} className="prac-row" href={href}>
            <span className="prac-no" />
            <span className="prac-title">{label}</span>
            <span className="prac-meta">
              <span className="prac-act">
                <Go word="Open" />
              </span>
            </span>
          </Link>
        ))}
      </section>
    </div>
  );
}
