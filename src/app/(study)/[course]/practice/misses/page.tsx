/**
 * The misses queue: the questions this reader answered wrong most recently.
 *
 * A miss is derived from saved attempts, so unlike the rest of practice this
 * screen genuinely needs an account — a visitor gets the sentence that says
 * so and nothing else. Signed in, the rows are the misses newest first, and
 * one row runs them through the player.
 *
 * `force-dynamic`: the list is one reader's answers, and every row of it
 * changes the moment they answer again.
 */

import Link from "next/link";
import { notFound } from "next/navigation";
import { recordAttemptAction } from "../../actions";
import { AccountPrompt } from "@/components/practice/AccountPrompt";
import { MissesRunner } from "@/components/practice/MissesRunner";
import { listCourses } from "@/lib/content/course";
import { questionsById } from "@/lib/content/loaders";
import { chapterNo } from "@/lib/content/practice";
import { getDb } from "@/lib/db";
import { MISS_IS, latestAttempts, practiceMisses } from "@/lib/study/attempts";
import { drizzleRepo } from "@/lib/study/repo";
import { todayIn } from "@/lib/dates";
import { readPlanContext } from "../../enrollment-read";
import { t } from "@/lib/messages";

export const dynamic = "force-dynamic";

export const metadata = { title: "Misses", description: t("meta.misses") };

type Params = { course: string };

/** As much of the stem as a row can carry, cut on a word. */
const STEM_CHARS = 120;

function firstLine(stem: string): string {
  const flat = stem.replace(/\s+/g, " ").trim();
  if (flat.length <= STEM_CHARS) return flat;
  const cut = flat.slice(0, STEM_CHARS);
  const space = cut.lastIndexOf(" ");
  return `${(space > 60 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** `09-ch07.md` -> `Ch 7`; anything else prints as written. */
function chapterLabel(file: string): string {
  const no = chapterNo(file);
  return no > 0 ? `Ch ${no}` : (file ?? "");
}

/**
 * What a row of this list holds, printed when there are no rows to show it.
 *
 * An empty screen that says only "nothing here" leaves the reader to guess
 * what would have been here. This is the row's own shape, in the mono the
 * rows use.
 */
function MissShape() {
  return (
    <p className="miss-shape">
      Each miss will show: chapter <span className="qp-sep">·</span> section{" "}
      <span className="qp-sep">·</span> the question&rsquo;s first line{" "}
      <span className="qp-sep">·</span> when you answered it wrong
    </p>
  );
}

/**
 * The calendar day, written the way every other date on the site is, and read
 * in the reader's own zone rather than UTC — a question answered at eleven at
 * night in Kolkata was answered that day, not the one before it.
 */
function dayOf(at: Date | undefined, tz: string): string {
  return at instanceof Date && !Number.isNaN(at.valueOf())
    ? todayIn(tz, at.valueOf())
    : "";
}

export default async function MissesPage({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();

  const { userId, tz } = await readPlanContext(course);

  if (!userId) {
    return (
      <div className="misswrap">
        <div className="maphead">
          <h1>Misses</h1>
        </div>
        {/* The same sentence the hub uses — one definition of a miss, in one
            place, said in body type on both screens. Under it, what a row of
            this list will hold, so an empty screen still shows what it is
            for rather than only saying it is empty. */}
        <p className="miss-lead">{MISS_IS}</p>
        <MissShape />
        <AccountPrompt />
      </div>
    );
  }

  const repo = drizzleRepo(getDb());
  // `practiceMisses` is this page's own rule, moved next to the list it
  // filters: a saved attempt on a question no practice screen serves — an
  // exam question, or one the files no longer carry — is history, not a row.
  // It used to be applied here and nowhere else, so Today, Progress and the
  // hub all printed a larger number over a link to this page.
  const ids = await practiceMisses(repo, userId, course);
  const byId = questionsById(course);
  const questions = ids.flatMap((id) => byId.get(id) ?? []);
  const latest = await latestAttempts(repo, userId, course, ids);

  return (
    <div className="misswrap">
      <div className="maphead">
        <h1>Misses</h1>
        <p className="mstat">
          {questions.length} {questions.length === 1 ? "question" : "questions"}
        </p>
      </div>

      {questions.length === 0 ? (
        <div className="miss-empty">
          <p className="miss-lead">
            No misses. Every question you have answered, you answered right the
            last time.
          </p>
          <Link className="miss-rounds" href={`/${course}/practice`}>
            Back to the rounds
          </Link>
        </div>
      ) : (
        <MissesRunner
          course={course}
          questions={questions}
          signedIn
          onRecord={recordAttemptAction}
        >
          <ul className="misslist">
            {questions.map((q, i) => (
              <li key={q.id} className="missrow">
                {/* Where in the queue this row is, at the margin the hub's
                    R1/S4 keep — a ghost number, so the list reads as the same
                    kind of list rather than as loose text under a heading. */}
                <span className="missrow-no">{i + 1}</span>
                <span className="missrow-where">
                  {chapterLabel(q.chapter)}
                  <span className="qp-sep"> · </span>
                  {q.section}
                </span>
                <span className="missrow-stem">{firstLine(q.stem)}</span>
                <span className="missrow-when">
                  answered wrong {dayOf(latest[q.id]?.at, tz)}
                </span>
              </li>
            ))}
          </ul>
        </MissesRunner>
      )}
    </div>
  );
}
