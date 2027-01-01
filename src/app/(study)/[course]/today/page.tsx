/**
 * Today: one day of the plan, and four things worth knowing beside it.
 *
 * A page, not a dashboard. The left column is the day — a number, a bar, and
 * the day's rows as a printed list with one verb each — and the right is four
 * small cards that report rather than ask. The only amber on the screen is
 * the misses card when there are misses, and the segment the readiness number
 * is standing on.
 *
 * No plan means the reader never finished (or never reached) onboarding, so
 * they go to Start. A database that did not answer is not "no plan": the
 * redirect only fires when the read actually came back empty, or a blip would
 * bounce a reader with a plan out of their own day.
 *
 * Everything the page reads is one reader's and turns over daily, so it is
 * never static. It ships two small client islands — the keys, and the Done
 * button on a row — and nothing else.
 */

import { notFound, redirect } from "next/navigation";
import { listCourses, loadManifest } from "@/lib/content/course";
import { getPlan } from "@/lib/content/plans";
import { courseHref } from "@/lib/nav";
import { countdownLine, dayMonth, weekday } from "@/components/plan/greeting";
import { addDays } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { drizzleRepo, type StudyRepo } from "@/lib/study/repo";
import { planDay } from "@/lib/study/enrollment";
import {
  plainRows,
  selfPacedHeadline,
  type RowState,
} from "@/lib/study/plan-progress";
import { readTodayProgress, TODAY_UNREAD } from "./today-read";
import { PlanRow } from "@/components/plan/PlanRow";
import { Readiness } from "@/components/plan/Readiness";
import { TodayCards } from "@/components/plan/TodayCards";
import { TodayKeys } from "@/components/plan/TodayKeys";
import { tickRowAction, untickRowAction } from "../actions";
import { readPlanContext } from "../enrollment-read";
import { logError } from "@/lib/log";
import { t } from "@/lib/messages";

export const metadata = { title: "Today", description: t("door.today") };

/** It reads the signed-in reader's plan, so it is never static. */
export const dynamic = "force-dynamic";

export default async function Page({
  params,
}: {
  params: Promise<{ course: string }>;
}) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();

  const ctx = await readPlanContext(course);
  // Outside anything that catches: `redirect` works by throwing.
  if (ctx.known && !ctx.enrollment?.plan) redirect(courseHref(course, "start"));

  const manifest = loadManifest(course);

  // The plan could not be read. Nothing below can be said honestly without
  // it — falling through would print "Self-paced." at a reader on the 7-day
  // plan, which is a worse answer than no answer. This screen is behind the
  // middleware, so the reader is signed in and this is a blip, not a visitor.
  if (!ctx.known)
    return (
      <div className="today">
        <h1 className="greet">Today.</h1>
        <p className="greetsub">{weekday(ctx.today)}</p>
        <p className="tempty">
          Your plan could not be read just now. Try again in a moment.
        </p>
      </div>
    );

  const planId = ctx.enrollment?.plan ?? "self-paced";
  const plan = getPlan(course, planId) ?? getPlan(course, "self-paced")!;
  const position = planDay(ctx.enrollment, plan, ctx.today);

  // A database that is not answering costs the reader their progress, not
  // their day: the day itself is a row of a table in `products/schedules.md`,
  // and it is printed from disk whatever the database says. So the rows start
  // as the schedules' own — every one of them unticked, because unticked is
  // what "we could not find out" honestly looks like — and the derived
  // answers replace them only if the reads come back. Past the end of a plan
  // there is no way to tell an open row from a finished one without those
  // reads, so every row of the last two days is shown.
  //
  // `progressKnown` is what the count line and the cards say it with. The
  // numbers beside the rows go to their "not now" state rather than to zero:
  // a streak of 0 and 0 misses are claims, and we do not have them to make.
  let rows: RowState[] = plainRows(course, plan, position.day);
  let openRows: RowState[] = [position.day - 1, position.day]
    .filter((d) => d >= 1)
    .flatMap((d) => plainRows(course, plan, d));
  let progressKnown = true;
  // Null, not zero. A readiness of 0% says "you have done none of this",
  // which is a claim about the reader, and a read that failed is not evidence
  // for it — the block goes to its "not read" state instead, the way the
  // count line and the cards do.
  let readiness: number | null = null;
  // True until a read says otherwise: a page that could not read anything
  // prints "not read just now", and that line does not depend on this.
  let evidence = true;
  let misses: number | null = null;
  let streak: number | null = null;
  let weakest: { name: string; band: string; index: number } | null = null;

  if (ctx.userId) {
    // Past the last day the page stops printing "today" and starts printing
    // what is still owed: every undone row of the last two days, which is as
    // far back as a reader will realistically pick things up.
    const days =
      position.state === "after"
        ? [position.day - 1, position.day].filter((d) => d >= 1)
        : [position.day];

    // `getDb()` throws when there is no connection string at all, which is
    // the same "we could not find out" as a query that failed, and has to be
    // caught on this side of the call because it happens before there is a
    // repository to hand over.
    let repo: StudyRepo | null = null;
    try {
      repo = drizzleRepo(getDb());
    } catch (e) {
      logError("page.today", e);
      repo = null;
    }

    const got = repo
      ? await readTodayProgress(
          {
            repo,
            tz: ctx.tz,
            plan,
            examDate: ctx.enrollment?.examDate ?? null,
          },
          ctx.userId,
          course,
          ctx.today,
          days,
        )
      : TODAY_UNREAD;

    progressKnown = got.known;
    readiness = got.readiness;
    evidence = got.evidence;
    misses = got.misses;
    streak = got.streak;
    weakest = got.weakest
      ? {
          ...got.weakest,
          band: manifest.subjects[got.weakest.index]?.band ?? "",
        }
      : null;
    // The schedule's own rows, already in `rows` and `openRows`, stand when
    // the read did not come back.
    if (got.known) {
      if (position.state === "after")
        openRows = got.dayRows.flat().filter((r) => !r.done);
      else rows = got.dayRows[0] ?? [];
    }
  }

  // Self-paced prints what there is to do rather than what a day says to do,
  // and every one of those rows is a reading of the database. There is no
  // schedule behind them to fall back to, so a failed read leaves none.
  if (!progressKnown && position.state === "self-paced") rows = [];

  const shown = position.state === "after" ? openRows : rows;
  const first = shown.find((r) => !r.done && r.href) ?? null;

  const greeting =
    position.state === "on"
      ? `Day ${position.day} of ${position.of}.`
      : position.state === "before"
        ? `Your plan starts on ${dayMonth(ctx.enrollment?.planStart ?? ctx.today)}.`
        : position.state === "after"
          ? `The plan ended on ${dayMonth(addDays(ctx.enrollment?.planStart ?? ctx.today, Math.max(0, plan.days.length - 1)))}. Blocks still open:`
          // Self-paced has no day to count down, so the heading says the one
          // thing that does move: the chapter this reader is on.
          : selfPacedHeadline(shown);

  const counted =
    position.state === "after"
      ? `Still open · ${shown.length} ${shown.length === 1 ? "block" : "blocks"}`
      // Blocks, on both branches. A block is what the schedules call one of
      // these and what a dated day counts; self-paced rows are the same
      // things derived rather than scheduled, and calling them something else
      // on one screen would make them look like two kinds of thing.
      : `Today · ${shown.length} ${shown.length === 1 ? "block" : "blocks"}`;
  // Said on the line that counts them, because that line is the one thing a
  // reader reads before the rows: these are the day's blocks, and we could
  // not find out which of them you have already done.
  const count = progressKnown ? counted : `${counted} · progress not read`;

  // C14 in the pre-beta audit: a brand new account read four zeroes before
  // the three real tasks — readiness, streak, misses and the weakest subject
  // all reporting "nothing yet" in their own words. `evidence` is the same
  // "at least one attempt or read" flag the readiness curve already refuses
  // to print a percent without; a failed read is a different problem with
  // its own message on every card already, so this only fires once the read
  // came back and genuinely found nothing.
  const noEvidenceYet = progressKnown && Boolean(ctx.userId) && !evidence;

  return (
    <div className="today">
      <TodayKeys
        startHref={first?.href ?? null}
        missesHref={`/${course}/practice/misses`}
      />
      <h1 className="greet">{greeting}</h1>
      <p className="greetsub">
        {weekday(ctx.today)} <span aria-hidden="true">·</span>{" "}
        {countdownLine(manifest.id.toUpperCase(), ctx.today, ctx.enrollment?.examDate ?? null)}
      </p>

      <div className="tgrid">
        <div className="tleft">
          {noEvidenceYet ? (
            <p className="tnodata">Read a section or answer a few questions and this fills in.</p>
          ) : (
            <Readiness percent={readiness} evidence={evidence} />
          )}
          <p className="tcount">{count}</p>
          {shown.length ? (
            <ul className="tplan">
              {shown.map((state, i) => (
                <PlanRow
                  key={`${state.day}-${state.row}`}
                  course={course}
                  plan={plan.id}
                  state={state}
                  index={i + 1}
                  action={tickRowAction}
                  undo={untickRowAction}
                />
              ))}
            </ul>
          ) : (
            <p className="tempty">
              {!progressKnown
                ? "Your plan could not be read just now. Try again in a moment."
                : position.state === "after"
                  ? "Nothing left open. The plan is finished."
                  : "Nothing scheduled for today."}
            </p>
          )}
        </div>
        <TodayCards
          course={course}
          streak={streak}
          misses={misses}
          weakest={weakest}
          firstHref={first?.href ?? null}
          noEvidenceYet={noEvidenceYet}
        />
      </div>
    </div>
  );
}
