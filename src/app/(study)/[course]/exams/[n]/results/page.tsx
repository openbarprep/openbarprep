/**
 * One sitting's results — the score, the twelve subject rows, and every
 * question with its explanation already open.
 *
 * `?session=<id>` names a past sitting; with nothing named, the newest
 * handed-in one is shown, which is what every link on the site means by "the
 * results". A session id that is not this reader's, or names a different
 * paper, reads as no sitting at all rather than as an error — the reader is
 * simply told they have not sat this one yet.
 *
 * `?order=missed` is the second way through the page: the question blocks come
 * back missed-first. It is a query rather than a control because the work is
 * the server's — the whole page is a server render, and a link that reorders
 * it is a URL a reader can send themselves. `?session=` rides along, so a
 * reader reading an old sitting stays in it.
 *
 * `?all=1` is the third: every question block open, which is how this page
 * shipped and what it cost about 900 ms of worker CPU to do. Without it the
 * first ten blocks are open and the other forty are folded rows. Same reason
 * it is a query and not a control: the server does the work, and the URL is a
 * thing a reader can keep. All three ride together in every link the page
 * prints, so none of them drops another.
 */

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ExamResults } from "@/components/exams/ExamResults";
import { readAll, readOrder } from "@/components/exams/jump";
import { listCourses, loadManifest } from "@/lib/content/course";
import { getExam, getExams } from "@/lib/content/exams";
import { courseHref } from "@/lib/nav";
import { getDb } from "@/lib/db";
import { drizzleRepo } from "@/lib/study/repo";
import {
  discardedSitting,
  examResult,
  examSummaries,
  type ExamScore,
} from "@/lib/study/exams";
import { currentUser } from "@/lib/supabase/server";
import { logError } from "@/lib/log";
import { describePage } from "@/lib/content/descriptions";

type Params = { course: string; n: string };
type Search = { session?: string; order?: string; all?: string };

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course, n } = await params;
  const exam = listCourses().includes(course)
    ? getExams(course).find((e) => String(e.n) === n)
    : null;
  if (!exam) return { title: "Not found" };
  return {
    title: `${exam.name} · results`,
    description: describePage("meta.examResults", { name: exam.name }),
  };
}

export default async function ExamResultsPage({
  params,
  searchParams,
}: {
  params: Promise<Params>;
  searchParams: Promise<Search>;
}) {
  const { course, n } = await params;
  if (!listCourses().includes(course)) notFound();
  const exam = getExams(course).find((e) => String(e.n) === n);
  if (!exam) notFound();

  const base = courseHref(course, "exams");
  const here = `${base}/${exam.n}`;
  const user = await currentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(`${here}/results`)}`);

  const search = await searchParams;
  const wanted = search?.session;
  const order = readOrder(search?.order);
  const all = readAll(search?.all);
  /**
   * This page again, with one thing changed and everything else kept: the
   * sitting that was named, the order, and whether the blocks are open. Four
   * links on the screen are built from it, and building each of them by hand
   * is how one of them ends up dropping `?session=` and quietly showing a
   * reader a different sitting.
   */
  const href = (to: { order?: "exam" | "missed"; all?: boolean }) => {
    const query = new URLSearchParams();
    if (typeof wanted === "string" && wanted) query.set("session", wanted);
    if ((to.order ?? order) === "missed") query.set("order", "missed");
    if (to.all ?? all) query.set("all", "1");
    const tail = query.toString();
    return tail ? `${here}/results?${tail}` : `${here}/results`;
  };
  let score: ExamScore | null = null;
  // The named sitting is the reader's own and was discarded. Said plainly,
  // rather than falling through to the paper's latest graded sitting — which
  // is a different sitting, and would be printed as though it were this one.
  let discarded = false;
  try {
    const repo = drizzleRepo(getDb());
    if (typeof wanted === "string" && wanted)
      score = await examResult(repo, user.id, course, wanted);
    // A sitting of another paper is not this page's sitting.
    if (score && score.exam !== exam.n) score = null;
    if (!score && typeof wanted === "string" && wanted)
      discarded = await discardedSitting(repo, user.id, course, exam.n, wanted);
    if (!score && !discarded) {
      const rows = await examSummaries(repo, user.id, course);
      score = rows.find((r) => r.n === exam.n)?.latest ?? null;
    }
  } catch (e) {
    logError("page.examResults", e);
    score = null;
  }

  if (discarded)
    return (
      <div className="runwrap">
        <p className="label">Results</p>
        <h1 className="mt-3 text-42 font-extrabold">{exam.name}</h1>
        <p className="mt-4 text-g600">
          This sitting was discarded after its time ran out. It has no score.
        </p>
        <div className="run-outs">
          <Link className="run-out run-out-lead" href={here}>
            Sit it
          </Link>
          <Link className="run-out run-out-quiet" href={base}>
            Back to the exams
          </Link>
        </div>
      </div>
    );

  if (!score)
    return (
      <div className="runwrap">
        <p className="label">Results</p>
        <h1 className="mt-3 text-42 font-extrabold">{exam.name}</h1>
        <p className="mt-4 text-g600">
          Nothing to read yet: this paper has not been handed in.
        </p>
        <div className="run-outs">
          <Link className="run-out run-out-lead" href={here}>
            Sit it
          </Link>
          <Link className="run-out run-out-quiet" href={base}>
            Back to the exams
          </Link>
        </div>
      </div>
    );

  return (
    <div className="runwrap">
      <ExamResults
        name={exam.name}
        score={score}
        questions={getExam(course, exam.n)}
        subjects={loadManifest(course).subjects}
        minutes={exam.minutes}
        order={order}
        all={all}
        orderHrefs={{
          exam: href({ order: "exam" }),
          missed: href({ order: "missed" }),
        }}
        allHrefs={{ all: href({ all: true }), some: href({ all: false }) }}
        againHref={here}
        backHref={base}
      />
    </div>
  );
}
