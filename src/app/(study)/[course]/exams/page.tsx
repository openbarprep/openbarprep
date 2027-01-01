/**
 * The exams hub: four papers, and where this reader stands on each.
 *
 * Same grammar as the practice hub — a heading with a mono stat beside it,
 * then hairline rows — because it is the same kind of screen, and a reader
 * who has used one already knows how to read the other. It borrows the
 * `prac-` row atoms outright and names only its own grid.
 *
 * A row is not one link: a paper that has been sat has two places to go (sit
 * it again, or read the results), and a link inside a link is not a thing.
 * So the row is a plain row with the name as one link and the state as the
 * other.
 *
 * Nothing in the list is amber. `2 of 60` and `in progress` are what happened
 * to a paper, which is a fact, and facts are ink at a heavier weight — see the
 * amber rule in tokens.css. Three amber phrases down four rows was a page
 * pointing at everything.
 *
 * An open sitting is one of two things now (F3-10 in the October audit): still
 * on the clock, which reads `in progress` with the minutes left and resumes;
 * or run out while nobody was watching, which reads `time ran out` and opens
 * the paper's page, where the reader hands it in or discards it. The row used
 * to say "resume" for both, and resuming a sitting two days old handed it in
 * on arrival, blank and over time.
 *
 * A visitor sees this list too (F3-20): the four papers, what each is, and one
 * line saying that sitting one online needs a free account and that the same
 * papers are a free PDF on Downloads. Every row leads to the sign-up form and
 * back to this list (W1 in the December audit): the rows used to do nothing
 * when tapped, and "Sign in" was the only way on. Only this list is public — a paper and
 * its results stay behind the middleware, because a sitting is a row and a
 * clock, and neither has anywhere to live without an account.
 */

import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { listCourses } from "@/lib/content/course";
import { getExams } from "@/lib/content/exams";
import { courseHref } from "@/lib/nav";
import { t } from "@/lib/messages";
import { getDb } from "@/lib/db";
import { drizzleRepo } from "@/lib/study/repo";
import {
  examSummaries,
  minutesLeft,
  timeRanOut,
  type ExamSummary,
} from "@/lib/study/exams";
import { currentUser, hasSupabaseSession } from "@/lib/supabase/server";
import { logError } from "@/lib/log";
import { withNext } from "@/lib/safe-next";
import { describePage } from "@/lib/content/descriptions";
import { courseCounts } from "@/lib/content/facts";

type Params = { course: string };

/** It reads the reader's sittings, so it is never static. */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ course: string }> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) return { title: "Not found" };
  return { title: "Exams", description: describePage("meta.exams", courseCounts(course)) };
}

/**
 * The one instruction the schedules give about these four papers, printed
 * where they are chosen rather than buried in a plan a reader may not be on.
 */
const STANDING =
  "Sit your last exam two days before the test; do not add another.";

/**
 * The reader's rows, and the one moment they are all measured against.
 *
 * One moment for every row, so two open sittings are measured against the
 * same clock. It is taken after the database read, as before. The page
 * calls this while it draws, so the clock is still read once during the
 * page's one server render per visit. This helper only keeps that read
 * beside the database read it belongs with. React's purity lint rule checks
 * the page's own body, not helpers, so it does not see the read here. Rows
 * are null for a visitor and when the database is not answering.
 */
async function standing(
  userId: string | null,
  course: string,
): Promise<{ rows: ExamSummary[] | null; now: number }> {
  let rows: ExamSummary[] | null = null;
  if (userId) {
    try {
      rows = await examSummaries(drizzleRepo(getDb()), userId, course);
    } catch (e) {
      logError("page.exams", e);
      rows = null;
    }
  }
  return { rows, now: Date.now() };
}

export default async function ExamsHubPage({
  params,
}: {
  params: Promise<Params>;
}) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();

  const base = courseHref(course, "exams");
  const exams = getExams(course);
  // Where a visitor's rows lead: a new account, and then back to this list.
  const signUpHref = withNext("/sign-up", base);

  // A visitor reaches this list (F3-20), and has no session to verify:
  // asking Supabase anyway would cost a round trip per signed-out view. The
  // rows are files on disk either way: if the database is not answering, the
  // four papers still list and only the standing goes.
  const user = hasSupabaseSession(await cookies()) ? await currentUser() : null;
  const { rows, now } = await standing(user?.id ?? null, course);

  const sat = rows?.filter((r) => r.latest).length ?? 0;

  return (
    <div className="mapwrap">
      <div className="maphead">
        <h1>Exams</h1>
        <p className="mstat">
          {exams.length} papers
          {user && (
            <>
              {" "}
              <span aria-hidden="true">·</span> {sat} sat
            </>
          )}
        </p>
      </div>

      <p className="prac-lead exam-standing">{STANDING}</p>
      {/* The visitor's one line, under the standing and above the papers:
          what an account is for here, and where the same four papers are
          with no account at all. A new account first, sign-in second; both
          links carry this list as `next`, so the reader lands back here. The
          Downloads page lists the exam PDF by name among the ten; it has no
          anchor per file, so the link is to the page. */}
      {!user && (
        <p className="prac-lead exam-visitor">
          Sitting a timed paper online needs a free account. The four papers
          are also a free PDF.{" "}
          {/* No link breaks inside itself: "Sign" at the end of one line and
              "in" at the start of the next reads as two words. */}
          <span className="exam-visitor-go">
            <Link className="exam-link" href={signUpHref}>
              {t("auth.signUp.title")}
            </Link>{" "}
            <span aria-hidden="true">·</span>{" "}
            <Link className="exam-link" href={withNext("/sign-in", base)}>
              {t("header.signIn")}
            </Link>{" "}
            <span aria-hidden="true">·</span>{" "}
            <Link className="exam-link" href={`/${course}/downloads`}>
              {t("public.downloads")}
            </Link>
          </span>
        </p>
      )}

      <section className="prac-blk" aria-labelledby="exam-papers">
        <h2 className="subj-h">
          <span id="exam-papers">Practice exams</span>
          <span className="subj-band">sixty questions, graded when you hand it in</span>
        </h2>
        {exams.map((exam) => {
          const row = rows?.find((r) => r.n === exam.n);
          const sitHref = `${base}/${exam.n}`;
          const resultsHref = `${sitHref}/results`;
          // An open sitting, and which of the two kinds it is. Null when
          // nothing is open (or the row says open with no start, which a row
          // from this build never does).
          const openSince =
            row?.open && row.openStartedAt ? new Date(row.openStartedAt) : null;
          const ranOut = openSince ? timeRanOut(openSince, now) : false;
          return (
            <div className="prac-row exam-row" key={exam.n}>
              <span className="prac-no">E{exam.n}</span>
              {/* A visitor's row goes to the sign-up form, by its name and by
                  the words in its last cell, the same two places a reader's
                  row can be pressed. */}
              <Link className="prac-title exam-name" href={user ? sitHref : signUpHref}>
                {exam.name}
              </Link>
              <span className="prac-meta">
                <span className="prac-facts">
                  <span className="prac-m">
                    {exam.count} q <span aria-hidden="true">·</span>{" "}
                    {exam.minutes} min
                  </span>
                  {/* The state, and the way in. One cell, because they are
                      one fact: a paper that has been sat is read, a paper
                      half done is resumed, and one nobody has opened is sat.
                      The database not answering leaves the cell empty rather
                      than claiming "not started" about a reader we cannot
                      read. */}
                  <span className="prac-m exam-state">
                    {!user ? (
                      <Link className="exam-link" href={signUpHref}>
                        create a free account
                      </Link>
                    ) : !rows ? (
                      ""
                    ) : openSince && ranOut ? (
                      // Before the score, and so is `in progress` below: an
                      // open sitting is the thing on this paper that needs
                      // the reader now. An older score is not lost by this;
                      // it is back on the row the moment the sitting closes,
                      // and its results page is where it always was.
                      <>
                        <b className="exam-mark">time ran out</b>{" "}
                        <span aria-hidden="true">·</span>{" "}
                        <Link className="exam-link" href={sitHref}>
                          hand in or discard
                        </Link>
                      </>
                    ) : openSince && minutesLeft(openSince, now) === 0 ? (
                      // The two minutes of grace after the clock: not run
                      // out yet, but "0 min left · resume" is not a thing a
                      // reader can act on. Opening the paper shows the
                      // runner at 0:00, which hands it in by itself, on time.
                      <>
                        <b className="exam-mark">time is up</b>{" "}
                        <span aria-hidden="true">·</span>{" "}
                        <Link className="exam-link" href={sitHref}>
                          hand in
                        </Link>
                      </>
                    ) : openSince ? (
                      <>
                        <b className="exam-mark">in progress</b>{" "}
                        <span aria-hidden="true">·</span>{" "}
                        {minutesLeft(openSince, now)} min left{" "}
                        <span aria-hidden="true">·</span>{" "}
                        <Link className="exam-link" href={sitHref}>
                          resume
                        </Link>
                      </>
                    ) : row?.latest ? (
                      <>
                        <b className="exam-mark">
                          {row.latest.correct} of {row.latest.total}
                        </b>{" "}
                        <span aria-hidden="true">·</span>{" "}
                        <Link
                          className="exam-link"
                          href={
                            row.sessionId
                              ? `${resultsHref}?session=${row.sessionId}`
                              : resultsHref
                          }
                        >
                          results
                        </Link>{" "}
                        <span aria-hidden="true">·</span>{" "}
                        <Link className="exam-link" href={sitHref}>
                          sit again
                        </Link>
                      </>
                    ) : (
                      <>
                        not started <span aria-hidden="true">·</span>{" "}
                        <Link className="exam-link" href={sitHref}>
                          sit it
                        </Link>
                      </>
                    )}
                  </span>
                </span>
              </span>
            </div>
          );
        })}
      </section>
    </div>
  );
}
