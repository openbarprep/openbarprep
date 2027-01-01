/**
 * Progress: one number, the five counts behind it, and the twelve subjects.
 *
 * Today asks "what am I doing now"; this page asks "where am I". So it prints
 * no verbs of its own beyond the way into each count — it is a statement, and
 * every row of it is a link to the screen that would change the number.
 *
 * Four things, in the order a reader wants them: the readiness number with
 * its bar, the five counts as hairline rows, the subjects as a table, and
 * last the four conditions that make a reader ready — last because they are
 * the summary of the three blocks above them, and a reader who is not ready
 * wants to know what they are short of after seeing why.
 *
 * Everything on it comes from one `progressSummary`, so nothing here can
 * disagree with Today. A database that did not answer costs the numbers and
 * not the page: the screen says so plainly rather than printing zeros, which
 * are claims we do not have to make.
 *
 * Server component. It reads the signed-in reader's rows, so it is never
 * static, and it ships no JavaScript of its own.
 */

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { listCourses, loadManifest } from "@/lib/content/course";
import { getPlan } from "@/lib/content/plans";
import { courseHref } from "@/lib/nav";
import { getDb } from "@/lib/db";
import { drizzleRepo } from "@/lib/study/repo";
import {
  EXAMS_FOR_READY,
  MASTERY_SHOWN_FROM,
  progressSummary,
  weakestSubject,
  type ProgressSummary,
} from "@/lib/study/progress";
import { Readiness } from "@/components/plan/Readiness";
import { readPlanContext } from "../enrollment-read";
import { logError } from "@/lib/log";
import { t } from "@/lib/messages";

export const metadata = { title: "Progress", description: t("door.progress") };

/** It reads one reader's own rows, so it is never static. */
export const dynamic = "force-dynamic";

/** `1 chapter` / `15 chapters`. */
function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The word that says what clicking a row does, with the arrow that appears
 * under the pointer — the practice hub's, because it is the same gesture. */
function Go({ word }: { word: string }) {
  return (
    <span className="prac-go">
      {word}
      <span aria-hidden="true" className="prac-go-arw">
        →
      </span>
    </span>
  );
}

/** One of the five counts: what it is, how it stands, and the way to move it. */
function CountRow({
  href,
  title,
  facts,
  word,
}: {
  href: string;
  title: string;
  facts: React.ReactNode;
  word: string;
}) {
  return (
    <Link className="prg-row" href={href}>
      <span className="prg-title">{title}</span>
      <span className="prg-facts prac-m">{facts}</span>
      <span className="prg-act">
        <Go word={word} />
      </span>
    </Link>
  );
}

/** One of the four conditions: stated as the finished thing, then its state. */
function ReadyRow({ done, name, left }: { done: boolean; name: string; left: string }) {
  return (
    <div className={done ? "prg-cond prg-cond-done" : "prg-cond"}>
      <span className="prg-cond-mark" aria-hidden="true">
        {done ? "✓" : "·"}
      </span>
      <span className="prg-cond-name">{name}</span>
      <span className="prg-cond-state prac-m">{done ? "done" : left}</span>
    </div>
  );
}

/** The four lines under "Ready when", in one place so the page reads them off
 * the summary rather than recomputing any part of the flag. */
function conditions(s: ProgressSummary, selfPaced: boolean, planName: string) {
  const chaptersLeft = Math.max(0, s.chapters.of - s.chapters.read);
  const roundsLeft = Math.max(0, s.rounds.of - s.rounds.done);
  const examsLeft = Math.max(0, EXAMS_FOR_READY - s.exams.sat);
  return [
    {
      name: "Every chapter read",
      done: chaptersLeft === 0,
      left: `${plural(chaptersLeft, "chapter")} to read`,
    },
    {
      name: `All ${s.rounds.of} bank rounds finished`,
      done: roundsLeft === 0,
      left: `${plural(roundsLeft, "round")} to finish`,
    },
    {
      name: `${EXAMS_FOR_READY} practice exams sat`,
      done: examsLeft === 0,
      left: examsLeft === 1 ? "1 more exam" : `${examsLeft} more exams`,
    },
    {
      // `plan.name` already ends in the word — "7-day plan" — so the word is
      // not added again here. "The 7-day plan plan finished" shipped once.
      name: selfPaced ? "Self-paced, so no plan to finish" : `The ${planName} finished`,
      done: s.planDone,
      left: "the last two days of the plan",
    },
  ];
}

export default async function ProgressPage({
  params,
}: {
  params: Promise<{ course: string }>;
}) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();

  const ctx = await readPlanContext(course);
  // The middleware sends a visitor to sign in before this renders; this is the
  // belt to that pair of braces, and it is outside anything that catches
  // because `redirect` works by throwing.
  if (!ctx.userId)
    redirect(`/sign-in?next=${encodeURIComponent(courseHref(course, "progress"))}`);

  const manifest = loadManifest(course);
  const planId = ctx.enrollment?.plan ?? "self-paced";
  const plan = getPlan(course, planId) ?? getPlan(course, "self-paced")!;

  let summary: ProgressSummary | null = null;
  try {
    summary = await progressSummary(
      {
        // `progressSummary` shares the whole-table reads itself; this page
        // asks it one question and prints the answer.
        repo: drizzleRepo(getDb()),
        tz: ctx.tz,
        plan,
        examDate: ctx.enrollment?.examDate ?? null,
      },
      ctx.userId,
      course,
      ctx.today,
    );
  } catch (e) {
    logError("page.progress", e);
    summary = null;
  }

  if (!summary)
    return (
      <div className="prgwrap">
        <p className="label">Progress</p>
        <h1 className="mt-3 text-42 font-extrabold">Progress</h1>
        <p className="mt-4 text-g600">
          Your progress could not be read just now. Try again in a moment.
        </p>
      </div>
    );

  const base = courseHref(course, "practice");
  const weakest = weakestSubject(summary.mastery);
  const selfPaced = plan.id === "self-paced";

  return (
    <div className="prgwrap">
      <p className="label">Progress</p>
      <Readiness
        percent={summary.readiness}
        heading
        ready={summary.ready}
        evidence={summary.evidence}
      />
      <p className="prg-sub">
        {summary.streak > 0
          ? `${plural(summary.streak, "day")} running`
          : "no days running yet"}
        {summary.recentAnswers > 0 && (
          <>
            <span className="qp-sep"> · </span>
            {Math.round(summary.recentAccuracy * 100)}% of your last{" "}
            {plural(summary.recentAnswers, "answer")} right
          </>
        )}
      </p>

      <section className="prg-blk" aria-labelledby="prg-counts">
        <h2 className="subj-h">
          <span id="prg-counts">Where you are</span>
          <span className="subj-band">and the way into each</span>
        </h2>
        <CountRow
          href={courseHref(course, "chapters")}
          title="Chapters read"
          facts={
            <>
              {summary.chapters.read} of {summary.chapters.of}
            </>
          }
          word="Read"
        />
        <CountRow
          href={base}
          title="Rounds"
          facts={
            <>
              {summary.rounds.done} of {summary.rounds.of}
            </>
          }
          word="Run"
        />
        <CountRow
          href={courseHref(course, "exams")}
          title="Exams"
          facts={
            <>
              {summary.exams.sat} of {summary.exams.of}
              {summary.exams.best !== null && (
                <>
                  <span className="qp-sep"> · </span>best {summary.exams.best}
                </>
              )}
            </>
          }
          word="Sit"
        />
        <CountRow
          href={`${base}/cards`}
          title="Cards"
          facts={
            <>
              {summary.cards.reviewed} of {summary.cards.of} reviewed
              <span className="qp-sep"> · </span>
              {summary.cards.due} due
            </>
          }
          word="Open"
        />
        <CountRow
          href={`${base}/misses`}
          title="Misses"
          facts={summary.misses}
          word="Run"
        />
      </section>

      <section className="prg-blk" aria-labelledby="prg-subjects">
        <h2 className="subj-h">
          <span id="prg-subjects">By subject</span>
          <span className="subj-band">what your answers say</span>
        </h2>
        {summary.mastery.map((row) => {
          const band = manifest.subjects[row.subject]?.band ?? "";
          const shown = row.attempts >= MASTERY_SHOWN_FROM;
          const pct = Math.round(row.mastery * 100);
          return (
            <div className="prg-srow" key={row.name}>
              <span className="prg-subj">{row.name}</span>
              <span className="prac-m">{band} of the exam</span>
              {/* The bar is grey, every one of them: twelve amber bars down a
                  page would be twelve alarms, and the one thing worth pointing
                  at is the weakest number, below.

                  A row with too few answers behind it is not a progressbar at
                  zero — a `progressbar` reading 0 tells a screen reader this
                  subject is at nothing, which is the one thing "not yet" is
                  there to avoid saying. With no number to report it is an
                  empty track and nothing else, and the "not yet" beside it is
                  what carries the meaning. */}
              {shown ? (
                <span
                  className="prg-bar"
                  role="progressbar"
                  aria-label={`${row.name}: mastery`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct}
                >
                  <span className="prg-bar-fill" style={{ width: `${pct}%` }} />
                </span>
              ) : (
                <span className="prg-bar" aria-hidden="true" />
              )}
              <span
                className={
                  shown && row.subject === weakest
                    ? "prac-m prg-pct prg-pct-weak"
                    : "prac-m prg-pct"
                }
              >
                {shown ? `${pct}%` : <i>not yet</i>}
              </span>
            </div>
          );
        })}
      </section>

      <section className="prg-blk" aria-labelledby="prg-ready">
        <h2 className="subj-h">
          <span id="prg-ready">Ready when</span>
          <span className="subj-band">these four are done</span>
        </h2>
        {conditions(summary, selfPaced, plan.name).map((c) => (
          <ReadyRow key={c.name} done={c.done} name={c.name} left={c.left} />
        ))}
      </section>
    </div>
  );
}
