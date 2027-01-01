/**
 * One paper of the practice exams: the start screen, the sitting, or the
 * screen for a sitting whose time ran out.
 *
 * Looking at this page writes nothing (F3-10 in the October audit). It used
 * to open a sitting on every visit, so a mistaken tap on an exam's name
 * started a two-hour clock. Now the page only READS where the reader stands
 * (`examSitting`) and shows one of three screens:
 *
 * - nothing open: what the paper is, that the clock starts on the button and
 *   keeps running if they leave, and "Start the clock". The button is a form
 *   posting to `startExamFormAction`, which opens the sitting and redirects
 *   back here — where the next screen is found.
 * - a sitting still on the clock: the runner, its clock counting from the
 *   row's own `started_at`, against the server's moment.
 * - a sitting whose time ran out while nobody was watching: how many answers
 *   the saved draft holds, and two buttons, "Hand it in" (graded on that
 *   draft, marked over time) and "Discard this sitting" (closed with no
 *   score). It is never handed in just because the reader came back.
 *
 * The runner is handed `examPaper`'s questions: stems and options, no answers
 * and no explanations. The key is not withheld until the end by the component
 * being careful; it is withheld because it was never sent.
 *
 * `force-dynamic` and nothing cached: every visit is somebody's own sitting,
 * with their own clock on it.
 */

import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ExamRunner } from "@/components/exams/ExamRunner";
import { listCourses } from "@/lib/content/course";
import { examPaper, getExams } from "@/lib/content/exams";
import { courseHref } from "@/lib/nav";
import { getDb } from "@/lib/db";
import { drizzleRepo } from "@/lib/study/repo";
import { examSitting, type ExamSitting } from "@/lib/study/exams";
import { DAILY_LIMIT_MESSAGE } from "@/lib/study/daily-cap";
import { currentUser } from "@/lib/supabase/server";
import {
  discardExamFormAction,
  handInExamFormAction,
  saveExamDraftAction,
  startExamFormAction,
  submitExamAction,
} from "../../actions";
import { logError } from "@/lib/log";
import { describePage } from "@/lib/content/descriptions";

type Params = { course: string; n: string };
type Search = { failed?: string };

export const dynamic = "force-dynamic";

/**
 * The one line printed when a button on this page did not do its job, keyed
 * by the `?failed=` the form action redirected back with. Each says what did
 * not happen and that nothing was lost by it, because in each case nothing
 * was. A value not in here prints nothing: the query is a URL anyone can type.
 */
const FAILED: Record<string, string> = {
  start:
    "The clock could not be started just now. Nothing has been lost. Try again in a moment.",
  hand: "The paper could not be handed in just now. Your saved answers are still there. Try again in a moment.",
  discard:
    "The sitting could not be discarded just now. Try again in a moment.",
  // A hand-in that filed its answers and then failed to close the sitting:
  // discarding it now would leave those answers counted with no score, so
  // `discardExam` refuses, and the one way on is to finish the hand-in.
  filed:
    "Part of this sitting was already handed in, so it cannot be discarded. Press Hand it in to finish it.",
  // "Hand it in" posted from a stale copy of the time-ran-out screen, after
  // the sitting it names was discarded. Printed on the start screen.
  discarded:
    "That sitting was discarded, so there was nothing to hand in. Start the clock to sit the paper again.",
  // The day's limit of saved answers (BE-08, December audit): the sentence
  // the practice screens print, and one more saying what did not happen.
  // `limit` is "Start the clock" refused, on the start screen; `handlimit`
  // is "Hand it in" refused, on the time-ran-out screen.
  limit: `${DAILY_LIMIT_MESSAGE} The clock was not started.`,
  handlimit: `${DAILY_LIMIT_MESSAGE} The paper was not handed in. What you marked is kept, and you can hand it in after the reset.`,
};

/**
 * The reader's sitting of paper `n`, and the moment it was read at.
 *
 * `Date.now()` once, here: the same moment decides whether the sitting ran
 * out and is what the runner's clock is measured against. The page calls
 * this while it draws, so the clock is still read once during the page's
 * one server render per visit, as before. This helper only keeps that read
 * beside the database read it belongs with. React's purity lint rule checks
 * the page's own body, not helpers, so it does not see the read here. Null
 * when the database is not answering.
 */
async function openSitting(
  userId: string,
  course: string,
  n: number,
): Promise<{ sitting: ExamSitting | null; now: number }> {
  const now = Date.now();
  try {
    return { sitting: await examSitting(drizzleRepo(getDb()), userId, course, n, now), now };
  } catch (e) {
    logError("page.exam", e);
    return { sitting: null, now };
  }
}

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course, n } = await params;
  const exam = listCourses().includes(course)
    ? getExams(course).find((e) => String(e.n) === n)
    : null;
  if (!exam) return { title: "Not found" };
  return {
    title: exam.name,
    description: describePage("meta.exam", {
      name: exam.name,
      count: exam.count,
      minutes: exam.minutes,
    }),
  };
}

export default async function ExamPage({
  params,
  searchParams,
}: {
  params: Promise<Params>;
  searchParams: Promise<Search>;
}) {
  const { course, n } = await params;
  if (!listCourses().includes(course)) notFound();
  // The papers this course ships and nothing else: `/exams/9` and `/exams/01`
  // are wrong URLs, not empty papers.
  const exam = getExams(course).find((e) => String(e.n) === n);
  if (!exam) notFound();

  const base = courseHref(course, "exams");
  const here = `${base}/${exam.n}`;
  const failed = FAILED[(await searchParams)?.failed ?? ""] ?? null;

  // The middleware sends a signed-out visitor to sign in before this page
  // runs; this is the case where the session ran out in between. Outside any
  // try: `redirect` works by throwing.
  const user = await currentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(here)}`);

  const { sitting, now } = await openSitting(user.id, course, exam.n);

  if (!sitting)
    return (
      <div className="runwrap">
        <p className="label">Exams</p>
        <h1 className="mt-3 text-42 font-extrabold">{exam.name}</h1>
        <p className="mt-4 text-g600">
          This sitting could not be opened just now. Nothing has been lost.
          Try again in a moment.
        </p>
        <p className="mt-4">
          <Link className="run-out run-out-lead" href={base}>
            Back to the exams
          </Link>
        </p>
      </div>
    );

  // The fields every form on the two screens below posts: which paper, and
  // (once there is one) which sitting. All three are checked again by the
  // action that reads them — they are posted, so a stranger can set them.
  const paperFields = (
    <>
      <input type="hidden" name="course" value={course} />
      <input type="hidden" name="n" value={exam.n} />
    </>
  );

  if (sitting.state === "none")
    return (
      <div className="runwrap exam-gate">
        <p className="label">Exams</p>
        <h1 className="mt-3 text-42 font-extrabold">{exam.name}</h1>
        {/* Three facts and one warning, in the order a reader needs them:
            what it is, how long, and what pressing the button commits them
            to. The clock is the server's, so leaving the page does not stop
            it — said here, before it starts, rather than discovered later. */}
        <ul className="exam-gate-facts">
          <li>
            {exam.count} questions <span aria-hidden="true">·</span>{" "}
            {exam.minutes} minutes
          </li>
          <li>The clock starts when you press the button.</li>
          <li>It keeps running if you leave the page or close the tab.</li>
        </ul>
        {failed && <p className="exam-gate-note">{failed}</p>}
        <div className="run-outs">
          <form className="exam-gate-form" action={startExamFormAction}>
            {paperFields}
            <button type="submit" className="run-out run-out-lead">
              Start the clock
            </button>
          </form>
          <Link className="run-out run-out-quiet" href={base}>
            Back to the exams
          </Link>
        </div>
      </div>
    );

  if (sitting.state === "expired")
    return (
      <div className="runwrap exam-gate">
        <p className="label">Exams</p>
        <h1 className="mt-3 text-42 font-extrabold">{exam.name}</h1>
        {/* Nothing has been graded and nothing is, until the reader picks.
            The count is the saved draft's, which is what "Hand it in" will
            grade: the screen promises exactly what the button does. */}
        <p className="exam-gate-lead">
          Time ran out on this sitting while you were away.
        </p>
        <ul className="exam-gate-facts">
          <li>
            {sitting.answered} of {exam.count} answered{" "}
            <span aria-hidden="true">·</span> saved
          </li>
          <li>Hand it in to have those answers graded, marked over time.</li>
          <li>
            Or discard it: it gets no score, and you can start the paper again.
          </li>
        </ul>
        {failed && <p className="exam-gate-note">{failed}</p>}
        <div className="run-outs">
          {/* One form, two buttons: each names its own action. Both carry
              the sitting, and neither carries an answer — the draft on the
              row is the paper. */}
          <form className="exam-gate-form" action={handInExamFormAction}>
            {paperFields}
            <input type="hidden" name="sessionId" value={sitting.sessionId} />
            <button type="submit" className="run-out run-out-lead">
              Hand it in
            </button>
            <button
              type="submit"
              className="run-out run-out-quiet"
              formAction={discardExamFormAction}
            >
              Discard this sitting
            </button>
          </form>
        </div>
      </div>
    );

  return (
    <div className="runwrap exam-wrap">
      <ExamRunner
        course={course}
        name={exam.name}
        sessionId={sitting.sessionId}
        startedAt={sitting.startedAt}
        serverNow={new Date(now).toISOString()}
        minutes={exam.minutes}
        questions={examPaper(course, exam.n)}
        initialDraft={sitting.draft}
        onSaveDraft={saveExamDraftAction}
        onSubmit={submitExamAction}
        resultsHref={`${here}/results`}
        backHref={base}
      />
    </div>
  );
}
