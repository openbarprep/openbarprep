/**
 * The gate in front of every study write.
 *
 * A server action is a public endpoint: anything can post anything to it. So
 * nothing that arrives is believed. The course has to be one on disk, the
 * question has to exist in that course's files, the letter has to be one of
 * the four printed, and whether the answer is right is read off the course
 * file here — a browser saying `correct: true` is ignored.
 *
 * Hand-rolled rather than a schema library: four fields, no dependency, and
 * the failure is a plain reason string the action never shows a visitor.
 */

import { isDateString } from "@/lib/dates";
import type { Question } from "@/lib/content/questions";
import {
  PRACTICE_MODES,
  SESSION_KINDS,
  type PracticeMode,
  type StartableKind,
} from "./repo";

/** What the checker needs to know about the world, injected so it stays pure. */
export type ValidateDeps = {
  /** The course ids on disk — `listCourses()` in the app. */
  courses: string[];
  /** One question of a course by id, or null. */
  findQuestion: (course: string, id: string) => Question | null;
};

export type Valid<T> = { ok: true; value: T };
export type Invalid = { ok: false; reason: string };
export type Checked<T> = Valid<T> | Invalid;

/** An attempt that passed every check, with correctness settled server-side. */
export type CheckedAttempt = {
  course: string;
  questionId: string;
  chosen: string;
  mode: PracticeMode;
  sessionId: string | null;
  correct: boolean;
};

export type CheckedSession = {
  course: string;
  kind: StartableKind;
  ref: string;
};

/** How a run scored itself, as the end screen counted it. */
export type RunScore = { answered: number; correct: number; total: number };

export type CheckedFinish = {
  course: string;
  sessionId: string;
  score: RunScore;
};

const LETTERS = ["A", "B", "C", "D"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Long enough for a round number, a subject index, a seed; short enough that
 * nobody stores a paragraph in it. */
const REF_MAX = 64;

const bad = (reason: string): Invalid => ({ ok: false, reason });

/** The value at `key`, if the input is an object and the value is a string. */
function str(input: unknown, key: string): string | null {
  if (typeof input !== "object" || input === null) return null;
  const v = (input as Record<string, unknown>)[key];
  return typeof v === "string" ? v : null;
}

/**
 * Check one posted answer. On success the value carries `correct` as the
 * course file has it — the only correctness this codebase writes down.
 */
export function validateAttemptInput(
  input: unknown,
  deps: ValidateDeps,
): Checked<CheckedAttempt> {
  const course = str(input, "course");
  if (!course || !deps.courses.includes(course)) return bad("course");

  const questionId = str(input, "questionId");
  if (!questionId) return bad("questionId");

  const chosen = str(input, "chosen");
  if (!chosen || !LETTERS.includes(chosen)) return bad("chosen");

  const mode = str(input, "mode");
  // `exam` is a real attempt mode in the database, but an exam is answered
  // through the phase 4 server-gated path, never through this action.
  if (!mode || !(PRACTICE_MODES as readonly string[]).includes(mode))
    return bad("mode");

  const rawSession =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>).sessionId
      : undefined;
  let sessionId: string | null = null;
  if (rawSession !== undefined && rawSession !== null) {
    const s = str(input, "sessionId");
    if (!s || !UUID.test(s)) return bad("sessionId");
    sessionId = s;
  }

  const question = deps.findQuestion(course, questionId);
  if (!question) return bad("questionId");

  return {
    ok: true,
    value: {
      course,
      questionId: question.id,
      chosen,
      mode: mode as PracticeMode,
      sessionId,
      correct: question.answer === chosen,
    },
  };
}

/**
 * The score a run posts when it closes.
 *
 * Three whole numbers that can belong to one run: a reader cannot have more
 * right than they answered, or have answered more than the run holds. The
 * row this lands in is `jsonb`, so nothing but this stands between a posted
 * object and what the hub later prints.
 */
function checkedScore(value: unknown): RunScore | null {
  if (!value || typeof value !== "object") return null;
  const s = value as Record<string, unknown>;
  const { answered, correct, total } = s;
  if (
    !Number.isInteger(answered) ||
    !Number.isInteger(correct) ||
    !Number.isInteger(total)
  )
    return null;
  const score = {
    answered: answered as number,
    correct: correct as number,
    total: total as number,
  };
  if (score.correct < 0) return null;
  if (score.correct > score.answered) return null;
  if (score.answered > score.total) return null;
  return score;
}

/** Check a run on its way to being closed, score and all. */
export function validateFinishInput(
  input: unknown,
  deps: Pick<ValidateDeps, "courses">,
): Checked<CheckedFinish> {
  const course = str(input, "course");
  if (!course || !deps.courses.includes(course)) return bad("course");

  const sessionId = str(input, "sessionId");
  if (!sessionId || !UUID.test(sessionId)) return bad("sessionId");

  const score = checkedScore(
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>).score
      : undefined,
  );
  if (!score) return bad("score");

  return { ok: true, value: { course, sessionId, score } };
}

/** Check a request to open a run. Exams are not started from here. */
export function validateSessionInput(
  input: unknown,
  deps: Pick<ValidateDeps, "courses">,
): Checked<CheckedSession> {
  const course = str(input, "course");
  if (!course || !deps.courses.includes(course)) return bad("course");

  const kind = str(input, "kind");
  if (!kind || !(SESSION_KINDS as readonly string[]).includes(kind))
    return bad("kind");

  const ref = str(input, "ref");
  if (!ref || ref.length > REF_MAX) return bad("ref");

  return { ok: true, value: { course, kind: kind as StartableKind, ref } };
}

/**
 * What the enrollment checker needs to know, injected the same way: the
 * courses on disk, a course's plans from its manifest, whether Intl accepts a
 * zone, and what today is in a given zone.
 */
export type EnrollmentDeps = {
  courses: string[];
  plans: (course: string) => string[];
  knownZone: (tz: string) => boolean;
  today: (tz: string) => string;
  /**
   * The exam date already on file for this reader, or null.
   *
   * It is here so that a date in the past can be refused without refusing the
   * reader's own. A reader whose exam was last week still has to be able to
   * change their plan, and the plan form carries the date field with it: with
   * only "not in the past" to go on, Settings would reject a form the reader
   * changed nothing about, and the message would be about a field they never
   * touched. A NEW past date is still refused.
   */
  storedExamDate?: string | null;
};

/** A saved enrollment form, with the server's own idea of today attached. */
export type CheckedEnrollment = {
  course: string;
  plan: string;
  examDate: string | null;
  tz: string;
  /** `todayIn(tz)` on the server. The browser never sends a date of its own. */
  today: string;
};

/**
 * Check the onboarding form.
 *
 * Three fields arrive and a fourth deliberately does not.
 *
 * `tz` is not rejected when Intl does not know it — it falls back to UTC, the
 * same way `todayIn` does. A zone comes from `Intl.DateTimeFormat().resolvedOptions()`
 * in the browser, and a browser we have never heard of should cost a reader a
 * few hours of accuracy, not the ability to save a plan at all.
 *
 * `today` is not a field at all. The form used to post the browser's own
 * date and this checker used to throw it away; a field nothing reads is a
 * field that will one day be read, so it is gone from the form too. The date
 * that is kept is `deps.today(tz)` — the server's, in the zone the reader
 * chose — so a laptop a year out costs its owner nothing. Anything posted
 * under that name is ignored here, which is what the test below pins.
 *
 * `examDate` is checked against that same server date, so "not in the past"
 * means not in the reader's past. Today itself passes: the exam is this
 * morning, and that is a plan, not an error.
 */
export function validateEnrollmentInput(
  input: unknown,
  deps: EnrollmentDeps,
): Checked<CheckedEnrollment> {
  const course = str(input, "course");
  if (!course || !deps.courses.includes(course)) return bad("course");

  const plan = str(input, "plan");
  if (!plan || !deps.plans(course).includes(plan)) return bad("plan");

  const posted = str(input, "tz");
  const tz = posted && deps.knownZone(posted) ? posted : "UTC";
  const today = deps.today(tz);

  // An empty field is a reader who has not booked the exam yet, which is a
  // perfectly good answer; anything else has to be a real calendar date.
  const postedDate = str(input, "examDate");
  let examDate: string | null = null;
  if (postedDate) {
    if (!isDateString(postedDate)) return bad("examDate");
    // Unchanged is always allowed, however old it is: see `storedExamDate`.
    if (postedDate < today && postedDate !== deps.storedExamDate)
      return bad("examDate");
    examDate = postedDate;
  }

  return { ok: true, value: { course, plan, examDate, tz, today } };
}

/* ── the exam ──────────────────────────────────────────────────────────── */

/**
 * The most choices one post may carry. A paper is sixty questions, and this
 * is loose enough that a browser is never cut short by it and tight enough
 * that nobody posts a dictionary into a `jsonb` column.
 */
const EXAM_ANSWERS_MAX = 200;

/** A question id is a short slug (`sim1-01`), never a paragraph. */
const EXAM_ID_MAX = 64;

/** A draft or a handed-in paper, checked for the shape alone. */
export type CheckedExamPost = {
  course: string;
  sessionId: string;
  answers: Record<string, string>;
};

/**
 * Check a posted set of exam choices.
 *
 * Shape only: an object of short id keys with A–D values, and a session id
 * that is at least a uuid. WHICH ids belong to the paper is not decidable
 * here — the paper is named by the session row's `ref`, which takes a read —
 * so that check lives in `cleanExamAnswers`, where the exam is known. Between
 * the two, nothing reaches `sessions.draft` that is not this paper's
 * questions against one of four letters.
 */
export function validateExamPost(
  input: unknown,
  deps: Pick<ValidateDeps, "courses">,
): Checked<CheckedExamPost> {
  const course = str(input, "course");
  if (!course || !deps.courses.includes(course)) return bad("course");

  const sessionId = str(input, "sessionId");
  if (!sessionId || !UUID.test(sessionId)) return bad("sessionId");

  const posted =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>).answers
      : undefined;
  if (!posted || typeof posted !== "object" || Array.isArray(posted))
    return bad("answers");

  const entries = Object.entries(posted as Record<string, unknown>);
  if (entries.length > EXAM_ANSWERS_MAX) return bad("answers");

  const answers: Record<string, string> = {};
  for (const [id, letter] of entries) {
    if (!id || id.length > EXAM_ID_MAX) return bad("answers");
    if (typeof letter !== "string" || !LETTERS.includes(letter))
      return bad("answers");
    answers[id] = letter;
  }

  return { ok: true, value: { course, sessionId, answers } };
}

/* ── the reader's own name ──────────────────────────────────────── */

/** The longest name the field takes, and the number the form's `maxLength` uses. */
export const DISPLAY_NAME_MAX = 40;

/** Something a person could read: one letter or one digit, anywhere in it. */
const READABLE = /[\p{L}\p{N}]/u;

/**
 * A control character — a tab, a newline, a bell. Trimming takes them off the
 * ends; this is what catches one in the middle, where it would print as
 * nothing and make two different names look like the same name.
 */
const CONTROL = /\p{Cc}/u;

/**
 * The bidirectional overrides and isolates: U+202A-U+202E and U+2066-U+2069.
 *
 * They are not controls in the `\p{Cc}` sense — they are formatting marks —
 * and they reorder the text around them on screen. A name carrying one prints
 * as something other than the characters it is made of, and two different
 * names can be made to print identically, so they are refused outright.
 *
 * Zero-width joiner and non-joiner (U+200C, U+200D) are deliberately NOT here:
 * they are formatting marks too, and they are load-bearing inside real names
 * in Persian, Hindi and several other scripts. They do not reorder anything.
 */
const BIDI = /[\u202A-\u202E\u2066-\u2069]/u;

/**
 * Check a posted display name.
 *
 * Normalised to NFC and trimmed, and then two questions: is there anything in
 * it a person could read, and is it short enough to sit in a header. Both
 * reasons are tags for the logs; `name-state.ts` turns them into the two
 * sentences a reader sees.
 *
 * NFC first because one name has more than one way to be typed: "José" typed
 * with a combining accent and "José" typed with the composed letter are the
 * same name, and only one of them should ever be what we store. It also
 * settles the length question — the decomposed form is one code point longer
 * per accent, and a reader should not be told their name is too long because
 * of how their keyboard spells it.
 *
 * The length is counted in code points rather than in `.length`, so a name
 * written in a script stored as surrogate pairs is measured in characters and
 * not in halves of them.
 */
export function validateDisplayName(input: unknown): Checked<string> {
  const posted = str(input, "displayName");
  if (posted === null) return bad("name");

  const name = posted.normalize("NFC").trim();
  if (!READABLE.test(name) || CONTROL.test(name) || BIDI.test(name)) return bad("name");
  if ([...name].length > DISPLAY_NAME_MAX) return bad("long");

  return { ok: true, value: name };
}

/* ── deleting the account ──────────────────────────────────────── */

/**
 * Does a posted confirm field say the one word that means "yes, delete it"?
 *
 * Pulled out on its own, pure, so the rule ("type delete to confirm") is
 * tested without a form, a session or a database anywhere near it. Case and
 * surrounding space do not count against a reader — "Delete", "DELETE " and
 * "delete" all mean the same thing here — but nothing else does; a name that
 * merely contains the word is not a confirmation of it.
 */
export function confirmsDeletion(input: string): boolean {
  return input.trim().toLowerCase() === "delete";
}
