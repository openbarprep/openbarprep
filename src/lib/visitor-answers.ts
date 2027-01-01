/**
 * A visitor's practice answers, kept in this browser until they have an
 * account (F3-08 in the October audit).
 *
 * The line under a visitor's first answer says "Create a free account to keep
 * your progress." It used to promise something the site did not do: the
 * answers were gone by the time the account existed. Now each answer a
 * signed-out reader gives is written here, and the first signed-in visit that
 * finds any offers to add them to the account (`VisitorAnswersOffer`).
 *
 * What is kept is what the record action would have been sent: the course,
 * the question, the letter chosen, and the mode it was answered in. One entry
 * per question, the FIRST answer given: that is the honest one, and the
 * account files each question once from here (a question already on the
 * account is skipped, not filed twice). Whether it was right is not kept:
 * the server reads that off the course file, as it always does.
 *
 * The same entries give a visitor their place back: a round or a mixed set
 * opens at its first question with no kept answer, and the Practice list
 * counts them (`keptRun`; W8 in the December audit). Nothing more is written
 * for that, and starting a round again changes nothing here: the first
 * answers stay the ones a later account is offered.
 *
 * Every read and write is wrapped. `localStorage` throws in a browser set to
 * block site data, the value may have been edited by hand or written by
 * another version of the site, and the quota may be full. In every one of
 * those cases the site works exactly as it did before: the answer is on the
 * screen, it is just not kept.
 *
 * Client-only: every function here touches `window` and answers "nothing"
 * when there is no window to touch.
 */

/** One answer, as the record action needs it. */
export type VisitorAnswer = {
  course: string;
  questionId: string;
  chosen: string;
  mode: "inline" | "round" | "mixed";
  /** When it was answered, in ms. Kept for the record; not sent. */
  at: number;
};

/** The storage key. Versioned, so a later shape can start clean. */
export const VISITOR_ANSWERS_KEY = "obr.visitorAnswers.v1";

/** The most answers kept. The whole bank is about 850 questions. */
const MAX = 1000;

const MODES = new Set(["inline", "round", "mixed"]);
const LETTERS = new Set(["A", "B", "C", "D"]);

function valid(x: unknown): x is VisitorAnswer {
  if (!x || typeof x !== "object") return false;
  const a = x as Record<string, unknown>;
  return (
    typeof a.course === "string" &&
    a.course.length > 0 &&
    a.course.length <= 64 &&
    typeof a.questionId === "string" &&
    a.questionId.length > 0 &&
    a.questionId.length <= 64 &&
    typeof a.chosen === "string" &&
    LETTERS.has(a.chosen) &&
    typeof a.mode === "string" &&
    MODES.has(a.mode) &&
    typeof a.at === "number" &&
    Number.isFinite(a.at)
  );
}

/** Every kept answer, or none when there are none or they cannot be read. */
export function readVisitorAnswers(): VisitorAnswer[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = window.localStorage.getItem(VISITOR_ANSWERS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(valid);
  } catch {
    return [];
  }
}

/** The kept answers for one course. */
export function visitorAnswersFor(course: string): VisitorAnswer[] {
  return readVisitorAnswers().filter((a) => a.course === course);
}

/** Write the list. False when the browser would not keep it. */
function write(all: VisitorAnswer[]): boolean {
  try {
    if (typeof window === "undefined") return false;
    if (all.length === 0) window.localStorage.removeItem(VISITOR_ANSWERS_KEY);
    else window.localStorage.setItem(VISITOR_ANSWERS_KEY, JSON.stringify(all));
    return true;
  } catch {
    // Site data blocked, or the quota is full. The answer still shows; it is
    // just not kept, which is how the site worked before.
    return false;
  }
}

/**
 * Keep one answer. A question already kept for this course keeps its first
 * answer; past the limit, nothing more is kept.
 *
 * Answers whether an answer to this question is now kept in this browser:
 * true when it was written, or was already there; false when the browser
 * would not keep it (site data blocked, quota full), past the limit, or for
 * an answer that does not check out. The round's leave sentence reads it, so
 * it never says the answers are kept when they are not, or the reverse.
 */
export function rememberVisitorAnswer(
  answer: Omit<VisitorAnswer, "at"> & { at?: number },
): boolean {
  const entry: VisitorAnswer = { ...answer, at: answer.at ?? Date.now() };
  if (!valid(entry)) return false;
  const all = readVisitorAnswers();
  if (all.some((a) => a.course === entry.course && a.questionId === entry.questionId))
    return true;
  if (all.length >= MAX) return false;
  return write([...all, entry]);
}

/**
 * Forget kept answers for one course: the ones named, or all of them when no
 * ids are given. Other courses' answers are left alone.
 */
export function forgetVisitorAnswers(course: string, questionIds?: string[]): void {
  const drop = questionIds ? new Set(questionIds) : null;
  const all = readVisitorAnswers();
  const kept = all.filter((a) => a.course !== course || (drop !== null && !drop.has(a.questionId)));
  if (kept.length !== all.length) write(kept);
}

/** A question as far as marking a kept letter needs it. */
type Keyed = { id: string; answer: string; options?: Record<string, string> };

/** Where a round or a set stands, by the answers this browser kept. */
export type KeptRun = {
  /** The kept answers to its questions, marked, by question id. */
  answers: Record<string, { chosen: string; correct: boolean }>;
  answered: number;
  correct: number;
  /** The index of the first question with no kept answer; past the last
   * question when every one has an answer. */
  next: number;
};

/**
 * One run of questions read against the kept answers, or null when none of
 * them has one. Marked here, against the questions the page already holds.
 *
 * Only the run's own questions are looked at, so an entry for a question the
 * course no longer has counts for nothing, and neither does a letter the
 * question does not offer (a store edited by hand).
 *
 * How the answer was given does not matter: one question can sit in a round
 * and in a mixed set, and only its first answer is kept.
 */
export function keptRun(kept: VisitorAnswer[], questions: readonly Keyed[]): KeptRun | null {
  const letters = new Map<string, string>();
  for (const a of kept) if (!letters.has(a.questionId)) letters.set(a.questionId, a.chosen);
  const run: KeptRun = { answers: {}, answered: 0, correct: 0, next: questions.length };
  questions.forEach((q, i) => {
    const chosen = letters.get(q.id);
    if (!chosen || (q.options && !(chosen in q.options))) {
      run.next = Math.min(run.next, i);
      return;
    }
    const correct = chosen === q.answer;
    run.answers[q.id] = { chosen, correct };
    run.answered++;
    if (correct) run.correct++;
  });
  return run.answered > 0 ? run : null;
}
