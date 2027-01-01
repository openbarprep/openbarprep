"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { listCourses, loadManifest } from "@/lib/content/course";
import { getCard } from "@/lib/content/practice";
import { getExams } from "@/lib/content/exams";
import { getScreen, questionsById } from "@/lib/content/loaders";
import { getPlan, type PlanId } from "@/lib/content/plans";
import { todayIn } from "@/lib/dates";
import { currentUser, supabaseServer } from "@/lib/supabase/server";
import { checkPassword } from "@/lib/supabase/check-password";
import { getDb } from "@/lib/db";
import { drizzleRepo } from "@/lib/study/repo";
import { recordAttempt } from "@/lib/study/attempts";
import {
  DAILY_LIMIT_REASON,
  underDailyCap,
  withStudyLock,
} from "@/lib/study/daily-cap";
import { reviewCard } from "@/lib/study/cards";
import { setEnrollment } from "@/lib/study/enrollment";
import { planFits } from "@/lib/study/plan-fit";
import {
  discardExam,
  examWithinDailyCap,
  handInSitting,
  saveExamDraft,
  startExam,
  submitExam,
  type ExamScore,
} from "@/lib/study/exams";
import { safeNext } from "@/lib/safe-next";
import { logError } from "@/lib/log";
import { courseHref } from "@/lib/nav";
import { readTimezone } from "./enrollment-read";
import {
  PLAN_MESSAGES,
  planMessage,
  type EnrollmentFormState,
} from "@/components/plan/form-state";
import {
  NAME_MESSAGES,
  nameMessage,
  type DisplayNameFormState,
} from "@/components/plan/name-state";
import {
  DELETE_MESSAGES,
  type DeleteAccountFormState,
} from "@/components/plan/delete-state";
import type { Rating } from "@/lib/engine/types";
import {
  finishSession,
  restartSession,
  sessionAcceptsAttempt,
  startSession,
} from "@/lib/study/sessions";
import { runQuestionIds, runTotalFits } from "@/lib/study/runs";
import {
  confirmsDeletion,
  validateAttemptInput,
  validateDisplayName,
  validateFinishInput,
  validateEnrollmentInput,
  validateExamPost,
  validateSessionInput,
  type EnrollmentDeps,
  type ValidateDeps,
} from "@/lib/study/validate";

/**
 * Saving practice. Every action here is a public endpoint, so every one of
 * them assumes the caller is a stranger:
 *
 * - the user is taken from `currentUser()`; the request never carries one,
 * - the course, question and letter are checked against the files on disk,
 * - whether the answer is right is read off the course file, not the post,
 * - a thrown error comes back as `{ ok: false }` and nothing else. A message
 *   from Postgres is for our logs, never for a reader's screen: each catch
 *   writes one scrubbed line (`logError`, `src/lib/log.ts`) and no more.
 *
 * Answering needs no account. Signed out, the answer is simply not saved and
 * the caller gets `{ ok: false, needsAccount: true }`, which is what puts
 * "Create a free account to keep your progress." under the first answer.
 */

/** What the checker needs: the courses on disk and one question by id. */
const deps = (): ValidateDeps => ({
  courses: listCourses(),
  findQuestion: (course, id) => questionsById(course).get(id) ?? null,
});

/**
 * The same for the onboarding form: the courses on disk, a course's plans as
 * its manifest lists them, the zones this runtime's Intl accepts, and the
 * server's own date in a given zone.
 */
const enrollmentDeps = (): EnrollmentDeps => {
  // Built once per call rather than per field: the list is a few hundred
  // strings and `includes` over it is cheaper than the set is to build twice.
  const zones = new Set(Intl.supportedValuesOf("timeZone"));
  return {
    courses: listCourses(),
    plans: (course) => loadManifest(course).plans,
    knownZone: (tz) => zones.has(tz),
    today: (tz) => todayIn(tz),
  };
};

/** The caller posts these; every field is checked before anything is saved. */
type AttemptPost = {
  course: string;
  questionId: string;
  chosen: string;
  mode: string;
  sessionId?: string | null;
  /**
   * File this answer only when the question has no answer on the account
   * yet. Set by "Add the answers you gave before signing up" (F3-08), so an
   * answer kept in the browser never files a question twice.
   */
  onlyIfNew?: boolean;
};

/**
 * Every action here answers in the same shape, so a caller can narrow on one
 * field: `ok` first, then the reason it was not ok. `needsAccount` is the one
 * failure a screen acts on (it offers an account); `reason` is a short tag
 * for our own logs and tests, never a message from Postgres and never
 * anything a caller learns something from — "session" says no more than that
 * the run did not check out.
 */
type AttemptResult =
  | { ok: true; correct: boolean; skipped?: true }
  | { ok: false; needsAccount?: true; reason?: string };

/**
 * Save one answer. Returns the correctness the course file gives, so a caller
 * never has to be believed about it.
 */
export async function recordAttemptAction(
  input: AttemptPost,
): Promise<AttemptResult> {
  try {
    const checked = validateAttemptInput(input, deps());
    if (!checked.ok) return { ok: false, reason: checked.reason };
    const { course, questionId, chosen, mode, sessionId, correct } =
      checked.value;

    const user = await currentUser();
    // A visitor can answer all day; nothing is saved and the screen offers an
    // account. The correctness is still the file's, but the player already
    // has the key for these modes, so it is not the point of the call.
    if (!user) return { ok: false, needsAccount: true };

    const repo = drizzleRepo(getDb());

    // The checker only proved the session id is a uuid. `session_id` has no
    // foreign key and this connection is not subject to row-level security,
    // so an id posted from anywhere would otherwise be written to the row as
    // it stands — another reader's run included. It has to be this user's
    // run, in this course, still open, and of the kind this mode runs in.
    if (sessionId && !(await sessionAcceptsAttempt(repo, user.id, course, sessionId, mode)))
      return { ok: false, reason: "session" };

    // The day's ceiling (F5-14): past 2,000 saved answers since 00:00 UTC,
    // nothing more is filed today, by either road below, and the screen says
    // so in a sentence. The Add offer keeps the browser's answers when it
    // hears this, to be added another day. No per-user lock here, unlike
    // the exams: it costs four more trips to the database on every answer,
    // to stop a few answers sent at the same instant from passing the cap.
    if (!(await underDailyCap(repo, user.id, listCourses())))
      return { ok: false, reason: DAILY_LIMIT_REASON };

    // An answer from before sign-up whose question is already on the
    // account is left out, not filed a second time: what the account says
    // about that question stands. The look and the write are one step on the
    // server (`insertAttemptIfNew`), so Add pressed in two tabs at once
    // still files the question once.
    if (input?.onlyIfNew === true) {
      const filed = await repo.insertAttemptIfNew({
        userId: user.id,
        courseId: course,
        questionId,
        chosen,
        correct,
        mode,
        sessionId: sessionId ?? null,
      });
      return filed ? { ok: true, correct } : { ok: true, correct, skipped: true };
    }

    await recordAttempt(repo, user.id, course, {
      questionId,
      chosen,
      correct,
      mode,
      sessionId,
    });
    return { ok: true, correct };
  } catch (e) {
    logError("recordAttempt", e);
    return { ok: false };
  }
}

type SessionPost = { course: string; kind: string; ref: string };

type SessionResult =
  | { ok: true; id: string }
  | { ok: false; needsAccount?: true; reason?: string };

/**
 * Open (or pick up) a run of a round or a mixed set. A signed-out visitor
 * runs the same questions without one: nothing is saved, so there is nothing
 * to come back to.
 */
export async function startSessionAction(
  input: SessionPost,
): Promise<SessionResult> {
  try {
    const checked = validateSessionInput(input, deps());
    if (!checked.ok) return { ok: false };
    const { course, kind, ref } = checked.value;

    const user = await currentUser();
    if (!user) return { ok: false, needsAccount: true };

    const id = await startSession(drizzleRepo(getDb()), user.id, course, kind, ref);
    return { ok: true, id };
  } catch (e) {
    logError("startSession", e);
    return { ok: false };
  }
}

type FinishPost = {
  course: string;
  sessionId: string;
  score: { answered: number; correct: number; total: number };
};

/**
 * Close a run and keep its score.
 *
 * Called by the runner when the last question of a round or a mixed set is
 * answered. The score is the run's own count, checked here for a shape a run
 * could actually have; whether this caller may close this run is the
 * repository's answer, not the post's — it has to be their own run, in this
 * course, and still open. `ok: false` covers every way that can fail,
 * including a run somebody else already closed.
 */
export async function finishSessionAction(
  input: FinishPost,
): Promise<{ ok: boolean }> {
  try {
    const checked = validateFinishInput(input, deps());
    if (!checked.ok) return { ok: false };
    const { course, sessionId, score } = checked.value;

    const user = await currentUser();
    // A visitor's run is not saved, so there is nothing to close.
    if (!user) return { ok: false };

    const closed = await finishSession(
      drizzleRepo(getDb()),
      user.id,
      course,
      sessionId,
      score,
      // The post says how many questions the run held. The row says which run
      // it is, and the files say how long that run is — so the claim is
      // checked rather than believed. A run of an `exam` session is not closed
      // from here at all, and a ref this course does not carry is refused on
      // the same footing as a total that cannot be right.
      (run) => runTotalFits(course, run, score.total),
    );
    return { ok: closed };
  } catch (e) {
    logError("finishSession", e);
    return { ok: false };
  }
}

/**
 * Run a round or a mixed set again from the top.
 *
 * Nothing is deleted: this opens a second run of the same ref beside the
 * first, and because a run's position and its marked answers are its own,
 * the new one starts at question one with nothing on it. The old run keeps
 * its score, which is what the hub prints and what counts the passes.
 *
 * `{ ok: false, reason: "open" }` is the answer when the run already open has
 * nothing answered in it. That is not an error — it is the run the reader
 * asked for, sitting there already — and the runner clears its own screen and
 * carries on in it rather than leaving an empty row behind every press.
 */
export async function restartSessionAction(
  input: SessionPost,
): Promise<SessionResult> {
  try {
    const checked = validateSessionInput(input, deps());
    if (!checked.ok) return { ok: false };
    const { course, kind, ref } = checked.value;

    const user = await currentUser();
    // Signed out there is no run to restart: the screen resets itself.
    if (!user) return { ok: false, needsAccount: true };

    // Which questions this run is of, in this reader's own order. Needed to
    // ask whether the open run has been answered at all — an untouched one is
    // already the run "Start again" would open, so no second row is written.
    const ids = runQuestionIds(course, kind, ref, user.id);
    if (!ids) return { ok: false, reason: "ref" };

    const id = await restartSession(
      drizzleRepo(getDb()),
      user.id,
      course,
      kind,
      ref,
      ids,
    );
    // Not a failure the reader sees: the runner clears its own state and the
    // run they carry on in is the one that was already open.
    if (!id) return { ok: false, reason: "open" };
    return { ok: true, id };
  } catch (e) {
    logError("restartSession", e);
    return { ok: false };
  }
}

type CardPost = { course: string; cardId: string; rating: number };

type CardResult =
  | { ok: true; due: string }
  | { ok: false; needsAccount?: true };

/**
 * Rate one flashcard.
 *
 * Same posture as the other two: the course has to be one on disk, the card
 * has to be in that course's deck, the rating has to be one of the four
 * buttons, and the clock is the server's — a caller does not get to say when
 * the review happened, or the schedule could be pushed anywhere.
 *
 * A visitor can flip and rate cards all session; nothing is saved and the
 * screen offers an account.
 */
export async function reviewCardAction(input: CardPost): Promise<CardResult> {
  try {
    const { course, cardId, rating } = input ?? ({} as CardPost);
    if (typeof course !== "string" || !listCourses().includes(course))
      return { ok: false };
    if (typeof cardId !== "string" || !cardId) return { ok: false };
    if (!Number.isInteger(rating) || rating < 1 || rating > 4)
      return { ok: false };
    if (!getCard(course, cardId)) return { ok: false };

    const user = await currentUser();
    if (!user) return { ok: false, needsAccount: true };

    // The reader's own zone, so the due day this writes is the same day the
    // queue will read it back against. Without it a card rated in the evening
    // in New York was filed under tomorrow and came back a day late.
    //
    // Started, not awaited: it reads the profile, and the first thing
    // `reviewCard` does is read the card's own row out of another table.
    // Neither answer depends on the other, so they go at once — a rating is a
    // button a reader presses every few seconds, and a round trip spent
    // waiting here is one they feel.
    const { due } = await reviewCard(
      drizzleRepo(getDb()),
      user.id,
      course,
      cardId,
      rating as Rating,
      readTimezone(),
      Date.now(),
    );
    return { ok: true, due };
  } catch (e) {
    logError("reviewCard", e);
    return { ok: false };
  }
}

/* ── phase 4: the plan, and what has been read ─────────────────────────── */

type EnrollmentResult =
  | { ok: true }
  | { ok: false; needsAccount?: true; reason?: string };

/**
 * Save the onboarding form: the exam date, the plan, and the reader's zone.
 *
 * A `FormData` rather than an object because this one is posted by a real
 * `<form action={…}>` — it has to work with the JavaScript still loading,
 * which is the whole reason the choice is a form and not four buttons.
 *
 * Everything the browser sends is checked in `validateEnrollmentInput`. The
 * day the plan starts from is not sent at all: the server works it out
 * itself, in the zone that was chosen. See the checker for why.
 */
export async function setEnrollmentAction(
  fd: FormData,
): Promise<EnrollmentResult> {
  try {
    const field = (name: string) => {
      const v = fd.get(name);
      return typeof v === "string" ? v : null;
    };

    // The reader comes first now, because the checker wants one thing only
    // the database can tell it: the exam date already on file. A date in the
    // past is refused, but a reader whose exam has been and gone still has to
    // be able to change their plan from Settings — and that form posts the
    // date field with it, untouched. So "unchanged" is allowed and a NEW past
    // date is not. Nothing to save a plan against means the session ran out
    // between the page being served and the button being pressed; both
    // screens that carry this form are behind the middleware.
    const user = await currentUser();
    if (!user) return { ok: false, needsAccount: true };
    const repo = drizzleRepo(getDb());

    const posted = field("course");
    const stored =
      posted && listCourses().includes(posted)
        ? await repo.getEnrollment(user.id, posted)
        : null;
    const storedExamDate = stored?.examDate ?? null;

    const checked = validateEnrollmentInput(
      {
        course: posted,
        plan: field("plan"),
        examDate: field("examDate"),
        tz: field("tz"),
      },
      { ...enrollmentDeps(), storedExamDate },
    );
    if (!checked.ok) return { ok: false, reason: checked.reason };
    const { course, plan, examDate, tz, today } = checked.value;

    // F3-12: a plan that ends on or after the exam day is refused here, not
    // only greyed out on the form. It starts today, unless it is the plan
    // already on file, which keeps its start (`setEnrollment` does the same).
    const start =
      stored && stored.plan === plan && stored.planStart ? stored.planStart : today;
    const days = getPlan(course, plan)?.days.length ?? 0;
    if (!planFits(days, start, examDate)) return { ok: false, reason: "fit" };

    // The zone is saved first and separately: it is a property of the
    // reader, not of this course's plan, and every later "what day is it"
    // is answered from it.
    await repo.setTimezone(user.id, tz);
    await setEnrollment(repo, user.id, course, {
      examDate,
      plan: plan as PlanId,
      today,
    });
    return { ok: true };
  } catch (e) {
    logError("setEnrollment", e);
    return { ok: false, reason: "save" };
  }
}

/**
 * The same save, in the shape a form talks in.
 *
 * `EnrollmentForm` hands this to `useActionState`, which is why it takes the
 * previous state it never reads: that signature is what lets React post the
 * form with the page's own JavaScript still loading, and it is the reason
 * onboarding is a form rather than four buttons.
 *
 * A reason tag from the checker is turned into one of our own sentences here
 * and nowhere else; `reason` itself is for the logs and the tests.
 *
 * `next` decides where a saved form lands. Onboarding carries Today in it, so
 * the redirect is the server's and happens whether or not the browser is
 * running ours; Settings carries nothing and stays where it is, which is why
 * the state it answers with says `saved`. `safeNext` refuses anything that is
 * not a path on this site — the field is posted, so a stranger can set it.
 */
export async function saveEnrollmentAction(
  _: EnrollmentFormState,
  fd: FormData,
): Promise<EnrollmentFormState> {
  const res = await setEnrollmentAction(fd);
  if (!res.ok)
    return {
      error: res.needsAccount
        ? PLAN_MESSAGES.signedOut
        : planMessage(res.reason),
    };
  const next = fd.get("next");
  // Outside any try: `redirect` works by throwing, and a catch would eat it.
  if (typeof next === "string" && next) redirect(safeNext(next));
  return { saved: true };
}

/**
 * Save what the reader is called.
 *
 * A public endpoint like every other action here, so it takes the user from
 * `currentUser()` and the name from the checker: trimmed, one to forty
 * characters, nothing invisible in the middle of it. The name is a property
 * of the reader and not of a course, so no course is posted and none is read.
 *
 * Nothing is shown to anyone else. It is the reader's own header, their own
 * Settings screen, and nothing on the site is addressed by it.
 */
export async function setDisplayNameAction(
  fd: FormData,
): Promise<
  { ok: true } | { ok: false; reason?: string; needsAccount?: true }
> {
  try {
    const user = await currentUser();
    if (!user) return { ok: false, needsAccount: true };

    const checked = validateDisplayName({ displayName: fd.get("displayName") });
    if (!checked.ok) return { ok: false, reason: checked.reason };

    await drizzleRepo(getDb()).setDisplayName(user.id, checked.value);
    return { ok: true };
  } catch (e) {
    logError("setDisplayName", e);
    return { ok: false, reason: "save" };
  }
}

/**
 * The same save, in the shape a form talks in.
 *
 * `DisplayNameForm` hands this to `useActionState`, which is why it takes the
 * previous state it never reads — the same reason the enrollment form does.
 * Settings stays where it is when the name saves, so the state it answers
 * with says `saved` and there is no redirect.
 */
export async function saveDisplayNameAction(
  _: DisplayNameFormState,
  fd: FormData,
): Promise<DisplayNameFormState> {
  const res = await setDisplayNameAction(fd);
  if (!res.ok)
    return {
      error: res.needsAccount
        ? NAME_MESSAGES.signedOut
        : nameMessage(res.reason),
    };
  // Nothing is revalidated by hand. Next re-renders the route this action
  // was called from, layout included, and the header's initials come off the
  // profile the layout reads — so the box says the new name on the way back,
  // without a reload and without purging anything else's cache.
  return { saved: true };
}

/**
 * Delete the signed-in reader's account, for good.
 *
 * `DeleteAccountForm` hands this to `useActionState`, the same shape the name
 * form does. Three things have to be true before anything is removed: there
 * has to be a signed-in reader, the form has to carry the word "delete" in
 * its `confirm` field (a reader who has not typed it gets the same screen
 * back with a message, not a button that fires on one press), and the
 * `password` field has to be the account's current password (F5-06: a
 * session left open, or a stolen cookie, is not enough on its own). The
 * password is trimmed the way `signIn` trims it, so the same typing passes.
 *
 * The removal itself is `drizzleRepo(getDb()).deleteUser`, which clears every
 * row this user owns across the eight `app` tables and then the `auth.users`
 * row (through the locked `app.delete_auth_user` function, migration 0007)
 * in one transaction (see `repo-drizzle.ts`). Signing out afterwards
 * clears the cookie a now-deleted user would otherwise still be carrying, and
 * the redirect lands them on `/account-deleted`, a small page of fixed text
 * that says the account and everything saved with it are gone (F3-16). It is
 * not static: like the home page, it is drawn on each visit, because the
 * public frame around it reads the sign-in cookie. A page of its own rather
 * than the front page with a query string, so the front page did not have to
 * change to say one sentence.
 *
 * `redirect` works by throwing, so it sits outside the `try`: a `catch` around
 * it would report the delete as failed on every successful call.
 */
export async function deleteAccountAction(
  _: DeleteAccountFormState,
  fd: FormData,
): Promise<DeleteAccountFormState> {
  const user = await currentUser();
  if (!user) return { error: DELETE_MESSAGES.signedOut };

  // The two boxes in the order the page shows them; the network check last.
  const password = String(fd.get("password") ?? "").trim();
  if (!password) return { error: DELETE_MESSAGES.password, field: "password" };

  const confirm = fd.get("confirm");
  if (typeof confirm !== "string" || !confirmsDeletion(confirm))
    return { error: DELETE_MESSAGES.confirm, field: "confirm" };

  if (!user.email) return { error: DELETE_MESSAGES.checkFailed, field: "password" };
  const check = await checkPassword(user.email, password);
  if (check === "wrong")
    return { error: DELETE_MESSAGES.wrongPassword, field: "password" };
  if (check !== "ok")
    return { error: DELETE_MESSAGES.checkFailed, field: "password" };

  try {
    await drizzleRepo(getDb()).deleteUser(user.id);
  } catch (e) {
    logError("deleteAccount", e);
    return { error: DELETE_MESSAGES.save };
  }

  await (await supabaseServer()).auth.signOut();
  redirect("/account-deleted");
}

type ReadPost = { course: string; chapter: number; section: string };

/**
 * Mark one section read.
 *
 * Posted by `ReadBeacon` once when a section screen mounts, and the answer is
 * ignored by the caller — this is bookkeeping behind a reader's back, not
 * something a page waits on. It is still checked like everything else: the
 * course has to be one on disk and the section has to be a screen that
 * actually exists in that chapter, so the table cannot be filled with rows
 * naming sections the book does not have.
 *
 * Marking a section twice is one row; `markRead` inserts ON CONFLICT DO
 * NOTHING, so the day a section was first finished is the day that stands.
 */
export async function markReadAction(
  input: ReadPost,
): Promise<{ ok: boolean; needsAccount?: true }> {
  try {
    const { course, chapter, section } = input ?? ({} as ReadPost);
    if (typeof course !== "string" || !listCourses().includes(course))
      return { ok: false };
    if (!Number.isInteger(chapter) || chapter < 1) return { ok: false };
    if (typeof section !== "string" || !section) return { ok: false };
    if (!getScreen(course, chapter, section)) return { ok: false };

    const user = await currentUser();
    // A visitor's reading is not kept; there is nowhere to put it.
    if (!user) return { ok: false, needsAccount: true };

    await drizzleRepo(getDb()).markRead(user.id, course, chapter, section);
    return { ok: true };
  } catch (e) {
    logError("markRead", e);
    return { ok: false };
  }
}

type TickPost = { course: string; plan: string; day: number; row: number };

type TickResult = { ok: true } | { ok: false; needsAccount?: true; reason?: string };

/**
 * The checks a tick and an untick share: the plan has to be one this course's
 * manifest lists, the day has to be a day that plan has, and the row has to
 * be a block that day has. Null when all of that holds, or the refusal.
 */
function tickRefusal(input: TickPost): TickResult | null {
  const { course, plan, day, row } = input ?? ({} as TickPost);
  if (typeof course !== "string" || !listCourses().includes(course))
    return { ok: false, reason: "course" };
  if (typeof plan !== "string" || !loadManifest(course).plans.includes(plan))
    return { ok: false, reason: "plan" };
  if (!Number.isInteger(day) || !Number.isInteger(row))
    return { ok: false, reason: "row" };

  const loaded = getPlan(course, plan);
  const today = loaded?.days.find((d) => d.day === day);
  // Self-paced has no days and so no rows to tick; its rows go away by
  // themselves when the work behind them is done.
  if (!today) return { ok: false, reason: "day" };
  if (row < 0 || row >= today.blocks.length) return { ok: false, reason: "row" };
  return null;
}

/**
 * Tick one row of one plan day off.
 *
 * Some rows of a plan leave nothing behind that we can read: a PDF opened in
 * another tab, a pass over an exam's explanations, a run through the cards
 * marked wrong. Those rows carry a Done button, and this is what it posts.
 *
 * Checked like everything else, and against the plan rather than against the
 * numbers alone (`tickRefusal`). Otherwise `plan_progress` fills with ticks
 * against rows no schedule prints, and a plan rewrite would quietly inherit
 * them.
 *
 * Ticking a row twice is ticking it once — `tickRow` inserts ON CONFLICT DO
 * NOTHING — so a double-clicked button is one row. A tick can be taken back
 * only through the "Undo" that shows for a few seconds after the press
 * (`untickRowAction`, F3-13): a mis-tap on a phone is not the reader's word
 * that the work was done.
 */
export async function tickRowAction(input: TickPost): Promise<TickResult> {
  try {
    const refused = tickRefusal(input);
    if (refused) return refused;
    const { course, plan, day, row } = input;

    const user = await currentUser();
    if (!user) return { ok: false, needsAccount: true };

    await drizzleRepo(getDb()).tickRow(user.id, course, plan, day, row);
    // No `revalidatePath` here, on purpose. With it the answer to this press
    // carries the whole page drawn again, and that page has the row done, so
    // it takes the "Undo" off the screen as soon as it arrives (after 1.6 s,
    // or at once on a fast line) instead of after its six seconds. The button
    // reads the page again itself when the Undo is over (`DoneTick`).
    return { ok: true };
  } catch (e) {
    logError("tickRow", e);
    return { ok: false, reason: "save" };
  }
}

/**
 * Take a tick back: "Undo" beside "Marked done." (F3-13 in the October
 * audit). The same checks as the tick, against the signed-in reader's own
 * row only, so it can remove nothing but one tick of theirs. A row that was
 * not ticked is left as it was and the answer is still `ok`: the row is
 * unticked either way, which is what the reader asked for.
 */
export async function untickRowAction(input: TickPost): Promise<TickResult> {
  try {
    const refused = tickRefusal(input);
    if (refused) return refused;
    const { course, plan, day, row } = input;

    const user = await currentUser();
    if (!user) return { ok: false, needsAccount: true };

    await drizzleRepo(getDb()).untickRow(user.id, course, plan, day, row);
    // No `revalidatePath`, as in `tickRowAction`: another row's Undo may
    // still be on the screen.
    return { ok: true };
  } catch (e) {
    logError("untickRow", e);
    return { ok: false, reason: "save" };
  }
}

/* ── phase 4: the practice exams ───────────────────────────────────────── */

type ExamStartPost = { course: string; n: number };

/** What pressing "Start the clock" answers: the sitting, and nothing more. */
type ExamStartResult =
  | { ok: true; sessionId: string; startedAt: string }
  | { ok: false; needsAccount?: true; reason?: string };

/**
 * Open (or pick up) a sitting of a practice exam — the one write behind
 * "Start the clock".
 *
 * Before F3-10 the paper's page called this on every visit, so looking at a
 * paper started its clock. Now the page only reads (`examSitting`), and this
 * runs when the reader presses the button, through `startExamFormAction`
 * below. It no longer hands the paper back either: the page that shows the
 * runner builds the stripped paper itself, from `examPaper`, after the
 * redirect. What a browser is allowed to see is still decided in one place:
 * `ExamQuestion` carries the stem and the four options and nothing else, and
 * the answers and the explanations stay on this side of the wire until
 * `submitExamAction` has graded the paper.
 *
 * The paper pages are behind the middleware, so a caller with no account
 * arrived at the action directly; there is nothing to sit without a row to
 * sit it in, so they are told to make one.
 */
export async function startExamAction(
  input: ExamStartPost,
): Promise<ExamStartResult> {
  try {
    const { course, n } = input ?? ({} as ExamStartPost);
    if (typeof course !== "string" || !listCourses().includes(course))
      return { ok: false, reason: "course" };
    if (!Number.isInteger(n) || !getExams(course).some((e) => e.n === n))
      return { ok: false, reason: "exam" };

    const user = await currentUser();
    if (!user) return { ok: false, needsAccount: true };

    // The day's ceiling on saved answers (BE-08, December audit): past it no
    // NEW sitting is opened, so an account cannot start and hand in papers in
    // a loop. A sitting already open is picked up as before.
    const repo = drizzleRepo(getDb());
    const started = await withStudyLock(repo, user.id, (lockedRepo) =>
      startExam(lockedRepo, user.id, course, n, () =>
        examWithinDailyCap(lockedRepo, user.id),
      ),
    );
    if (!started) return { ok: false, reason: DAILY_LIMIT_REASON };
    examsChanged(course);
    return { ok: true, sessionId: started.sessionId, startedAt: started.startedAt };
  } catch (e) {
    logError("startExam", e);
    return { ok: false, reason: "start" };
  }
}

/**
 * The course and the paper a form posted, checked against the files, with
 * the two URLs every exam form lands on. Null for anything that is not one of
 * this course's papers — the fields are posted, so a stranger can set them,
 * and a redirect built from an unchecked one would send the reader anywhere.
 */
function postedPaper(fd: FormData): { course: string; n: number; here: string } | null {
  const course = fd.get("course");
  const n = Number(fd.get("n"));
  if (typeof course !== "string" || !listCourses().includes(course)) return null;
  if (!Number.isInteger(n) || !getExams(course).some((e) => e.n === n)) return null;
  return { course, n, here: `${courseHref(course, "exams")}/${n}` };
}

/**
 * Say the exams list has changed, after a write that changes what a row on it
 * says: a sitting started, handed in from the time-ran-out screen, or
 * discarded.
 *
 * The list is built fresh on every visit (`force-dynamic`), so there is no
 * server copy to drop. What the call does is tell this reader's browser to
 * throw away pages it is holding in memory. Back can show a page the browser
 * still holds without asking the server, so without this a reader could be
 * shown a list from before the change: a paper "in progress" that is not.
 * (In 20 local runs of the exam test on the old code, 8 Oct, Back read the
 * list afresh every time; nothing in Next.js promises that.) The three form
 * actions below end in a redirect, which already makes the browser drop the
 * pages it holds; this call makes it explicit.
 *
 * In Next.js 15.5 the call drops EVERY page the browser holds (the paper,
 * its results, Progress, Today), not only the list. Next's docs say that is
 * temporary: after an upgrade it may drop only `/mpre/exams`.
 *
 * Not called from Submit (`submitExamAction`): there the runner opens the
 * results with a full page load, which drops every page the browser holds,
 * and the call would make Submit slower. See that action's note.
 */
function examsChanged(course: string): void {
  // Never throws: the action's own save has already worked, and a failure
  // here must not turn it into "could not hand in" (check round 2, 8 Oct).
  try {
    revalidatePath(courseHref(course, "exams"));
  } catch (e) {
    logError("examsChanged", e);
  }
}

/**
 * "Start the clock", in the shape a form talks in.
 *
 * A plain `<form action={…}>` on a server-rendered page, so the button works
 * before the page's JavaScript has loaded — the start screen has no other
 * script on it. Every way out is a redirect, and every redirect is outside
 * any `try`, because `redirect` works by throwing:
 *
 * - started (or an open sitting picked up): back to the paper's page, which
 *   now finds the sitting and shows the runner. Post, then redirect, then
 *   get — so a reload of the runner is a reload of a page, not a second post.
 * - signed out: to sign in, and back to the paper afterwards.
 * - past the day's limit of saved answers: back to the paper with
 *   `?failed=limit`, which prints the limit's own sentence on the start
 *   screen. No sitting was opened.
 * - anything else: back to the paper with `?failed=start`, which prints one
 *   line on the start screen. Nothing has been written that needs undoing.
 */
export async function startExamFormAction(fd: FormData): Promise<void> {
  const paper = postedPaper(fd);
  if (!paper) redirect("/");
  const res = await startExamAction({ course: paper.course, n: paper.n });
  if (!res.ok && res.needsAccount)
    redirect(`/sign-in?next=${encodeURIComponent(paper.here)}`);
  if (!res.ok && res.reason === DAILY_LIMIT_REASON)
    redirect(`${paper.here}?failed=limit`);
  redirect(res.ok ? paper.here : `${paper.here}?failed=start`);
}

type ExamDraftPost = {
  course: string;
  sessionId: string;
  draft: Record<string, string>;
};

/**
 * Keep what has been chosen so far.
 *
 * Posted a couple of seconds after the last change and on every move between
 * questions, so a closed tab, a dead battery or a reload costs at most the
 * one question the reader was on. The answer is `{ ok }` and the runner does
 * not wait on it: a draft that failed to save is a draft that will be posted
 * again on the next change.
 *
 * Whose sitting it is, and whether it is still open, is the repository's
 * answer and not the post's — `saveExamDraft` refuses anything else, silently.
 */
export async function saveExamDraftAction(
  input: ExamDraftPost,
): Promise<{ ok: boolean }> {
  try {
    const checked = validateExamPost(
      {
        course: input?.course,
        sessionId: input?.sessionId,
        answers: input?.draft,
      },
      deps(),
    );
    if (!checked.ok) return { ok: false };
    const user = await currentUser();
    if (!user) return { ok: false };
    await saveExamDraft(
      drizzleRepo(getDb()),
      user.id,
      checked.value.course,
      checked.value.sessionId,
      checked.value.answers,
    );
    return { ok: true };
  } catch (e) {
    logError("saveExamDraft", e);
    return { ok: false };
  }
}

type ExamSubmitPost = {
  course: string;
  sessionId: string;
  answers: Record<string, string>;
};

type ExamSubmitResult =
  | { ok: true; score: ExamScore }
  | { ok: false; reason?: string };

/**
 * Hand the paper in and grade it.
 *
 * The score comes back so the runner can move on without waiting for the
 * results page to read the row it just wrote; the results screen reads the
 * row itself, which is what makes the link shareable and the back button
 * work. The clock is the server's — `Date.now()` here, against the sitting's
 * own `started_at` — because a browser that is allowed to say how long it
 * took is a browser that never runs out of time.
 */
export async function submitExamAction(
  input: ExamSubmitPost,
): Promise<ExamSubmitResult> {
  try {
    const checked = validateExamPost(input, deps());
    if (!checked.ok) return { ok: false, reason: checked.reason };
    const user = await currentUser();
    if (!user) return { ok: false, reason: "account" };
    const { course, sessionId, answers } = checked.value;
    const res = await submitExam(
      drizzleRepo(getDb()),
      user.id,
      course,
      sessionId,
      answers,
      Date.now(),
    );
    // No `examsChanged` here, on purpose. This action answers with data, and
    // the runner then opens the results with a full page load
    // (`window.location.replace`, `openPage` in `ExamRunner.tsx`), also when
    // the sitting was already in. A full load drops every page the browser
    // holds, so Back from the results cannot show an old exams list. Calling
    // `revalidatePath` here as well made the answer carry a fresh copy of
    // the paper's page: locally, press-Submit-to-results went from a median
    // 4.7 s to 7.5 s (20 runs each, 8 Oct check). Owner's choice, 8 Oct:
    // keep Submit fast.
    if (!res.ok) return { ok: false, reason: res.reason };
    return { ok: true, score: res.score };
  } catch (e) {
    logError("submitExam", e);
    return { ok: false, reason: "save" };
  }
}

/**
 * Where a paper that is in goes: its own results, by sitting.
 *
 * `?session=` and not the bare results page, because "the results" on its own
 * means the newest GRADED sitting, and the sitting just handed in is the one
 * the reader asked about. The id is the reader's own, posted from their own
 * screen; the results page checks it against the row again before it reads
 * anything off it.
 */
function resultsOf(here: string, sessionId: string): string {
  return `${here}/results?session=${encodeURIComponent(sessionId)}`;
}

/**
 * "Hand it in", on the screen a sitting whose time ran out shows instead of
 * the runner.
 *
 * Nothing is posted with it but the paper and the sitting: the answers are
 * the saved draft, and `handInSitting` grades exactly that through
 * `submitExam` — the same grading the runner's own Submit gets, and marked
 * over time by the same rule, because it is. Where the reader goes:
 *
 * - graded, or already in (the button pressed twice, or another tab got
 *   there first): the results of the sitting they asked about.
 * - already DISCARDED (a stale copy of this screen, brought back by Back):
 *   the start screen, with one line saying that sitting was discarded. Not
 *   the results page, which has no score for it to show.
 * - a sitting that is not theirs, or not of this paper: the paper's page,
 *   which shows whatever is true now. Only a hand-made post gets here.
 * - past the day's limit of saved answers: back here with `?failed=handlimit`,
 *   which prints the limit's own sentence. Nothing was filed and the sitting
 *   is as it was, to be handed in after the reset.
 * - anything else: back here with `?failed=hand`.
 */
export async function handInExamFormAction(fd: FormData): Promise<void> {
  const paper = postedPaper(fd);
  if (!paper) redirect("/");
  const checked = validateExamPost(
    { course: paper.course, sessionId: fd.get("sessionId"), answers: {} },
    deps(),
  );
  let to = `${paper.here}?failed=hand`;
  try {
    const user = await currentUser();
    if (!user) to = `/sign-in?next=${encodeURIComponent(paper.here)}`;
    else if (!checked.ok) to = paper.here;
    else {
      const { sessionId } = checked.value;
      const res = await handInSitting(
        drizzleRepo(getDb()),
        user.id,
        paper.course,
        paper.n,
        sessionId,
        Date.now(),
      );
      // `to` first: if the call below ever threw, the reader would still go
      // to the results of a paper that is in, not to "could not hand in".
      if (res.ok || res.reason === "submitted" || res.reason === "closed") {
        to = resultsOf(paper.here, sessionId);
        examsChanged(paper.course);
      } else if (res.reason === "discarded") to = `${paper.here}?failed=discarded`;
      else if (res.reason === DAILY_LIMIT_REASON) to = `${paper.here}?failed=handlimit`;
      else if (res.reason !== "exam") to = paper.here;
    }
  } catch (e) {
    logError("handInExam", e);
    to = `${paper.here}?failed=hand`;
  }
  // Outside the `try`: `redirect` works by throwing.
  redirect(to);
}

/**
 * "Discard this sitting": close a sitting whose time ran out, with no score.
 *
 * `discardExam` says why it closes nothing in every case, and two of them are
 * worth a line on the screen: the database not answering (`?failed=discard`),
 * and a sitting part of which was already handed in (`?failed=filed`), which
 * is not discarded and is finished with "Hand it in" instead. The rest need
 * no message: the paper's page, read again, shows whatever is true now (the
 * start screen, the runner, or the time-ran-out screen) and the reader goes
 * on from there.
 */
export async function discardExamFormAction(fd: FormData): Promise<void> {
  const paper = postedPaper(fd);
  if (!paper) redirect("/");
  // The id's shape is checked the way every exam post's is, so a mangled one
  // is a no rather than a query Postgres refuses with an error.
  const checked = validateExamPost(
    { course: paper.course, sessionId: fd.get("sessionId"), answers: {} },
    deps(),
  );
  let to = paper.here;
  try {
    const user = await currentUser();
    if (!user) to = `/sign-in?next=${encodeURIComponent(paper.here)}`;
    else if (checked.ok) {
      const res = await discardExam(
        drizzleRepo(getDb()),
        user.id,
        paper.course,
        paper.n,
        checked.value.sessionId,
        Date.now(),
      );
      // Also when another tab already closed the sitting: the list this
      // browser holds is just as old. The same rule Hand it in follows.
      if (res.ok || res.reason === "submitted" || res.reason === "closed")
        examsChanged(paper.course);
      else if (res.reason === "filed") to = `${paper.here}?failed=filed`;
    }
  } catch (e) {
    logError("discardExam", e);
    to = `${paper.here}?failed=discard`;
  }
  // Outside the `try`: `redirect` works by throwing.
  redirect(to);
}
