/**
 * One bank round, end to end.
 *
 * The page's whole job is to hand the Runner a list of questions and, when
 * there is an account, the run to file the answers under. The session is
 * opened here on the server through the repository rather than through the
 * action, because the run has to exist before the first question is drawn:
 * the reader's place in it is the number of its questions already answered.
 *
 * Signed out the same round runs with nothing saved, which is the whole of the
 * difference.
 */

import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Runner } from "@/components/practice/Runner";
import { listCourses } from "@/lib/content/course";
import { getRound, getRounds } from "@/lib/content/practice";
import { courseHref } from "@/lib/nav";
import { roundNumber } from "@/lib/study/runs";
import { getDb } from "@/lib/db";
import { drizzleRepo } from "@/lib/study/repo";
import {
  finishedPasses,
  sessionAnswers,
  sessionPosition,
  startSession,
} from "@/lib/study/sessions";
import { currentUser, hasSupabaseSession } from "@/lib/supabase/server";
import {
  finishSessionAction,
  recordAttemptAction,
  restartSessionAction,
} from "../../../actions";
import { logError } from "@/lib/log";
import { describePage } from "@/lib/content/descriptions";

type Params = { course: string; r: string };

/** The round reads the reader's session, so it is never static. */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course, r } = await params;
  // The course first, the same as every other `generateMetadata` on the site.
  // Below this line the course files are read, and metadata that throws is a
  // 500 on a URL whose only fault is being wrong — a wrong URL is a title
  // that says so, and the page under it is a not-found.
  if (!listCourses().includes(course)) return { title: "Not found" };
  // The rounds this course has and nothing else: `/rounds/9` and `/rounds/01`
  // are wrong URLs, not empty rounds. The bound is the round list itself —
  // the same helper the closing check asks — so a ninth round is a URL and a
  // run on the day it is added to the bank, not on the day somebody
  // remembers to widen a regular expression here as well.
  const n = roundNumber(course, r);
  const round = n === null ? null : getRounds(course).find((x) => x.n === n);
  if (!round) return { title: "Not found" };
  return {
    title: `Round ${n} · ${round.name}`,
    description: describePage("meta.round", { count: round.count, name: round.name }),
  };
}

export default async function RoundPage({ params }: { params: Promise<Params> }) {
  const { course, r } = await params;
  if (!listCourses().includes(course)) notFound();
  const n = roundNumber(course, r);
  if (n === null) notFound();

  const round = getRounds(course).find((x) => x.n === n);
  const questions = getRound(course, n);
  if (!round || !questions.length) notFound();

  const user = hasSupabaseSession(await cookies()) ? await currentUser() : null;
  // What the round is called in the database. The same string opens the run,
  // counts the passes, and is what "Start again" asks for a second run of.
  const ref = String(n);
  let sessionId: string | null = null;
  let startAt = 0;
  let passes = 0;
  let initialAnswers: Record<string, { chosen: string; correct: boolean }> = {};
  if (user) {
    try {
      const repo = drizzleRepo(getDb());
      const ids = questions.map((q) => q.id);
      sessionId = await startSession(repo, user.id, course, "round", ref);
      startAt = await sessionPosition(repo, user.id, course, sessionId, ids);
      // This run's answers, not every answer on file: a round begun again
      // opens clean, and what an earlier pass or a mixed set got right is
      // that run's business rather than this one's marking.
      initialAnswers = await sessionAnswers(repo, user.id, course, sessionId, ids);
      passes = await finishedPasses(repo, user.id, course, "round", ref);
    } catch (e) {
      logError("page.round", e);
      // No database, no session: the round still runs, it is just not kept.
      sessionId = null;
      startAt = 0;
      passes = 0;
      initialAnswers = {};
    }
  }

  const base = courseHref(course, "practice");
  return (
    <div className="runwrap">
      <Runner
        course={course}
        mode="round"
        name={`Round ${n}`}
        // What the rail heads the screen with: which round this is, what it
        // covers, and where in the study plan it fits. `readFirst` is the
        // chapter the plan reaches before this round, not a chapter to read
        // first: "read first: chapter 20" beside an answer citing chapter 5
        // read as a mistake (5 Nov 2026). Wording: the owner's, 7 Nov 2026.
        // A visitor has no plan, so theirs stops before "in your plan".
        rail={{
          kicker: `Round ${n}`,
          name: round.name,
          note: `try it after chapter ${round.readFirst}${user ? " in your plan" : ""}`,
        }}
        questions={questions}
        signedIn={!!user}
        sessionId={sessionId}
        runRef={ref}
        passes={passes}
        startAt={startAt}
        initialAnswers={initialAnswers}
        onRecord={user ? recordAttemptAction : undefined}
        onFinish={user ? finishSessionAction : undefined}
        onRestart={user ? restartSessionAction : undefined}
        backHref={base}
        missesHref={`${base}/misses`}
      />
    </div>
  );
}
