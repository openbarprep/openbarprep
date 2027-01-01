/**
 * What questions a run holds, from the two strings the database keeps.
 *
 * A session row says only what kind of run it is (`round`, `mixed`) and what
 * it is a run of (`3`, `subject-5`). The questions themselves are on disk, and
 * until now only the page that opened the run knew how to get from the ref
 * back to them. Two server actions need the same journey:
 *
 * - closing a run checks the posted total against the run's real length, so
 *   a post claiming sixty-one of a twenty-question set is refused;
 * - restarting a run needs to know whether the open one was ever answered,
 *   which means knowing which questions were its to answer.
 *
 * So the journey lives here, once, and the mixed page draws its set through
 * the same seed this file defines rather than a second copy of the formula.
 */

import {
  getRound,
  getRounds,
  getSubjectSet,
  subjectPoolSize,
} from "@/lib/content/practice";
import type { SessionKind, StartableKind } from "./repo";

/** How many questions a subject's mixed set draws. */
export const MIXED_SIZE = 20;

/**
 * The seed one reader's mixed set is drawn with.
 *
 * Per reader and per subject, so two people do not sit the same twenty in the
 * same order, and stable, so a reload is the same run rather than a new one.
 * A visitor has no id and gets the one public draw.
 */
export function subjectSeed(userId: string | null, subjectIndex: number): string {
  return userId ? `${userId.slice(0, 8)}-${subjectIndex}` : "visitor";
}

/** `subject-5` -> 5. Anything else is not a mixed ref. */
function subjectOf(ref: string): number | null {
  const m = /^subject-(0|[1-9]\d*)$/.exec(ref);
  return m ? Number(m[1]) : null;
}

/**
 * `3` -> 3, when `rounds` is a course that has a round 3.
 *
 * Which rounds exist is a fact about the files, not a number to write down:
 * a ninth round added to the bank would otherwise be a round the URL accepts
 * and the closing check refuses, or the other way about, depending on which
 * copy of "eight" was updated. So the bound is the list, and this takes it.
 *
 * The shape is checked first and strictly: `01` and `3.0` and `-1` are wrong
 * refs rather than round 1, 3 and -1, because a ref is written by `String(n)`
 * and has exactly one spelling.
 */
export function roundRef(ref: string, rounds: readonly number[]): number | null {
  if (!/^(0|[1-9]\d*)$/.test(ref)) return null;
  const n = Number(ref);
  return rounds.includes(n) ? n : null;
}

/**
 * The same question, asked of a course's own round list.
 *
 * The shape is checked before the list is fetched, and that ordering is the
 * point rather than a saving: `getRounds` opens files, so a ref that could
 * not be a round must not be a reason to go looking for a course's bank. A
 * junk URL is a not-found, and it is answered here without a disk read and
 * without the caller having to have checked the course first.
 *
 * `\d{1,2}` is the cheap gate, not the rule — two digits is more than any
 * course's rounds and less than anything worth reading. `roundRef` below is
 * where a ref is actually judged, strictly.
 */
export function roundNumber(course: string, ref: string): number | null {
  if (!/^\d{1,2}$/.test(ref)) return null;
  return roundRef(
    ref,
    getRounds(course).map((r) => r.n),
  );
}

/**
 * The question ids a run holds, in the run's own order — or null when the ref
 * names nothing this course has.
 *
 * `userId` only matters to a mixed set, whose order is the reader's own. A
 * round is the same eight-and-sixty questions for everybody.
 */
export function runQuestionIds(
  course: string,
  kind: StartableKind,
  ref: string,
  userId: string | null,
): string[] | null {
  if (kind === "round") {
    const n = roundNumber(course, ref);
    if (n === null) return null;
    const round = getRound(course, n);
    return round.length ? round.map((q) => q.id) : null;
  }
  const i = subjectOf(ref);
  if (i === null) return null;
  const set = getSubjectSet(course, i, subjectSeed(userId, i), MIXED_SIZE);
  return set.length ? set.map((q) => q.id) : null;
}

/**
 * How long a run is — or null when the ref names nothing.
 *
 * Counted, never drawn. A round is the length of its own list. A mixed set's
 * LENGTH does not depend on the seed — the shuffle is over the whole subject
 * pool and the cut is the same twenty either way — so it is the cut or the
 * pool, whichever is smaller, and no shuffle is run to find that out. Which
 * is what lets the finishing check work from the session row alone, without
 * reconstructing one reader's particular draw of twenty.
 */
export function runLength(
  course: string,
  kind: StartableKind,
  ref: string,
): number | null {
  if (kind === "round") {
    const n = roundNumber(course, ref);
    if (n === null) return null;
    return getRound(course, n).length || null;
  }
  const i = subjectOf(ref);
  if (i === null) return null;
  return mixedSetSize(course, i) || null;
}

/** How many questions subject `i`'s mixed set holds: twenty, or all there are
 * when the subject has fewer (Judicial conduct has fourteen). */
export function mixedSetSize(course: string, i: number): number {
  return Math.min(MIXED_SIZE, subjectPoolSize(course, i));
}

/**
 * Could a run of this session have held `total` questions?
 *
 * The runner posts its own count when it closes a run, and that number is
 * what the hub prints the score out of — so it is checked against the files
 * rather than believed. A round is exact: round 3 is sixty-one questions and
 * a post saying anything else is not about round 3. A mixed set is a ceiling,
 * because the set is a cut from a subject's pool and the size of that cut is
 * a number in our code: a reader who opened a set of twenty and closed it
 * after we changed the cut to fifteen posted a total that was true when they
 * started, and refusing it would lose a run they really sat.
 *
 * An `exam` session is not closed through this path at all — a paper is
 * graded from the file by `submitExam` — so it is always no.
 */
export function runTotalFits(
  course: string,
  run: { kind: SessionKind; ref: string },
  total: number,
): boolean {
  if (run.kind === "exam") return false;
  if (!Number.isInteger(total) || total < 1) return false;
  const length = runLength(course, run.kind, run.ref);
  if (length === null) return false;
  return run.kind === "round" ? total === length : total <= length;
}
