/**
 * A mixed set: twenty questions drawn from one subject's chapters.
 *
 * The URL segment is the subject's index in the manifest, which is the same
 * number the hub links with, so a subject renamed in the manifest keeps its
 * URL and a subject added to the end takes a new one.
 *
 * The draw is seeded, and the seed is the reader's own: the first eight
 * characters of their user id with the subject after it. That makes one
 * reader's set stable — leaving it and coming back is the same twenty
 * questions in the same order, which is what lets the session pick up where it
 * stopped — while two readers get different sets. A visitor has no id, so they
 * get the one set everybody signed out sees.
 */

import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Runner } from "@/components/practice/Runner";
import { listCourses, loadManifest } from "@/lib/content/course";
import { getSubjectSet } from "@/lib/content/practice";
import { courseHref } from "@/lib/nav";
import { getDb } from "@/lib/db";
import { drizzleRepo } from "@/lib/study/repo";
import { MIXED_SIZE, mixedSetSize, subjectSeed } from "@/lib/study/runs";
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

type Params = { course: string; subject: string };

/** The set is drawn per reader, so it is never static. */
export const dynamic = "force-dynamic";

/** The subject index, or null: `03` and `-1` are wrong URLs, not subjects. */
function subjectIndex(course: string, subject: string): number | null {
  if (!/^(0|[1-9]\d*)$/.test(subject)) return null;
  const i = Number(subject);
  return i < loadManifest(course).subjects.length ? i : null;
}

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course, subject } = await params;
  if (!listCourses().includes(course)) return { title: "Not found" };
  const i = subjectIndex(course, subject);
  if (i === null) return { title: "Not found" };
  const { name } = loadManifest(course).subjects[i];
  return {
    title: `${name} · mixed set`,
    description: describePage("meta.mixed", { count: mixedSetSize(course, i), name }),
  };
}

export default async function MixedSetPage({ params }: { params: Promise<Params> }) {
  const { course, subject } = await params;
  if (!listCourses().includes(course)) notFound();
  const i = subjectIndex(course, subject);
  if (i === null) notFound();
  const { name, band } = loadManifest(course).subjects[i];

  const user = hasSupabaseSession(await cookies()) ? await currentUser() : null;
  // The seed and the size come from `runs.ts`, which is also where the server
  // action that closes this run works out how long it should have been. Two
  // copies of the formula would be two different sets of twenty.
  const questions = getSubjectSet(
    course,
    i,
    subjectSeed(user?.id ?? null, i),
    MIXED_SIZE,
  );
  if (!questions.length) notFound();

  // What this set is called in the database, for the run, the passes, and
  // the second run "Start again" opens.
  const ref = `subject-${i}`;
  let sessionId: string | null = null;
  let startAt = 0;
  let passes = 0;
  let initialAnswers: Record<string, { chosen: string; correct: boolean }> = {};
  if (user) {
    try {
      const repo = drizzleRepo(getDb());
      const ids = questions.map((q) => q.id);
      // One run per subject per reader: the set behind it is the same every
      // visit, so picking the open run up is picking these questions up.
      sessionId = await startSession(repo, user.id, course, "mixed", ref);
      startAt = await sessionPosition(repo, user.id, course, sessionId, ids);
      // This run's own answers: a set begun again opens clean.
      initialAnswers = await sessionAnswers(repo, user.id, course, sessionId, ids);
      passes = await finishedPasses(repo, user.id, course, "mixed", ref);
    } catch (e) {
      logError("page.mixed", e);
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
        mode="mixed"
        name={name}
        // The same three lines a round's rail carries, said about a subject:
        // what kind of run this is, which subject, and its share of the exam.
        rail={{
          kicker: "Mixed set",
          name,
          note: `${band} of the exam`,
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
