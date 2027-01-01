/**
 * A run of questions — a round, a mixed set — as a row that outlives the tab.
 *
 * A session exists so a run can be left and picked up: the attempts carry its
 * id, so where the reader got to is the number of its questions already
 * answered, not something the browser has to remember.
 */

import type { PracticeMode, Session, SessionKind, StudyRepo } from "./repo";

/**
 * The id of this user's run of `ref`. An unfinished run of the same kind and
 * ref is picked up rather than replaced, so leaving a round and coming back
 * continues it instead of starting a second one beside it.
 */
export async function startSession(
  repo: StudyRepo,
  userId: string,
  course: string,
  kind: SessionKind,
  ref: string,
): Promise<string> {
  const open = await repo.findOpenSession(userId, course, kind, ref);
  if (open) return open.id;
  const made = await repo.insertSession({ userId, courseId: course, kind, ref });
  return made.id;
}

/**
 * A second run of the same thing, beside the first rather than instead of it.
 *
 * Unlike `startSession`, which picks a run up, this opens a new one: it is
 * what "Start again" does at the end of a round. Nothing is deleted — the
 * finished run keeps its score and its answers stay on file — and because
 * `findOpenSession` hands back the NEWEST open run, this one is the run the
 * round is now on.
 *
 * The exception is an open run with no answers in it, which is already a run
 * at question one. Null comes back and no row is written; there is nothing
 * for a second empty run to be.
 */
export async function restartSession(
  repo: StudyRepo,
  userId: string,
  course: string,
  kind: SessionKind,
  ref: string,
  orderedIds: string[],
): Promise<string | null> {
  const open = await repo.findOpenSession(userId, course, kind, ref);
  // An open run with nothing answered in it IS a run at question one, which
  // is the thing "Start again" was going to make. Opening a second one beside
  // it would leave a row nobody will ever fill, and a reader who leans on the
  // control leaves a row per press. So this is idempotent the way
  // `startSession` is: the answer is no, and the screen resets itself.
  if (open && !(await sessionTouched(repo, userId, course, open.id, orderedIds)))
    return null;
  const made = await repo.insertSession({ userId, courseId: course, kind, ref });
  return made.id;
}

/**
 * How many times this reader has finished this run before. One finished run
 * means the run they are on now is their second pass.
 */
export async function finishedPasses(
  repo: StudyRepo,
  userId: string,
  course: string,
  kind: SessionKind,
  ref: string,
): Promise<number> {
  const refs = await repo.finishedRefs(userId, course, kind);
  return refs.filter((r) => r === ref).length;
}

/**
 * What this run has answered so far, keyed by question id.
 *
 * This run's answers and no others: a question answered in an earlier pass
 * over the same round, in a mixed set, or while reading, is not one of these.
 * That is what makes a restarted round a fresh round rather than one that
 * arrives already marked up. Answered twice inside the one run, the newest
 * answer wins — the rows arrive newest first, so the first seen is it.
 */
export async function sessionAnswers(
  repo: StudyRepo,
  userId: string,
  course: string,
  sessionId: string,
  orderedIds: string[],
): Promise<Record<string, { chosen: string; correct: boolean }>> {
  if (!orderedIds.length) return {};
  const rows = await repo.attemptsFor(userId, course, orderedIds);
  const answers: Record<string, { chosen: string; correct: boolean }> = {};
  for (const row of rows) {
    if (row.sessionId !== sessionId) continue;
    if (answers[row.questionId]) continue;
    answers[row.questionId] = { chosen: row.chosen, correct: row.correct };
  }
  return answers;
}

/**
 * Has this run been answered at all?
 *
 * The same read `sessionAnswers` makes, asked a cheaper question: the answer
 * is yes on the FIRST row that belongs to this run, so nothing walks the rest
 * of the list and no map of answers is built to be counted and thrown away.
 * It is the only thing "Start again" needs to know about the run already
 * open — how far in the reader got does not change what to do.
 */
export async function sessionTouched(
  repo: StudyRepo,
  userId: string,
  course: string,
  sessionId: string,
  orderedIds: string[],
): Promise<boolean> {
  if (!orderedIds.length) return false;
  const rows = await repo.attemptsFor(userId, course, orderedIds);
  return rows.some((row) => row.sessionId === sessionId);
}

/**
 * Where this run stands: how many of `orderedIds` have an answer saved
 * against this session — which is also the index of the next question.
 * A question answered twice counts once, and answers from another run or
 * from inline reading do not count at all.
 */
export async function sessionPosition(
  repo: StudyRepo,
  userId: string,
  course: string,
  sessionId: string,
  orderedIds: string[],
): Promise<number> {
  const answered = await sessionAnswers(
    repo,
    userId,
    course,
    sessionId,
    orderedIds,
  );
  return orderedIds.filter((id) => answered[id]).length;
}

/**
 * Close a run and keep its score.
 *
 * The id has to resolve to a run of this reader's, in this course, that is
 * still open — the same posture `sessionAcceptsAttempt` takes, and for the
 * same reason: a session id posted from anywhere is not a session this caller
 * owns until the row says so. A run already finished is refused rather than
 * scored twice, so the score kept is the one from the pass that earned it.
 * The answer is whether a run was closed, and says nothing more than that.
 *
 * Two checks, and they are not the same check twice. The read is what makes
 * the COURSE part true — the write below is scoped to the user and the id,
 * because that is the row's primary key and the course is not on it. The
 * write is what makes "still open" true: between the read and the update
 * another post can close the same sitting, and only the update can see that,
 * because only the update happens in one place at one time. So the answer
 * handed back is the update's, never the read's.
 */
export async function finishSession(
  repo: StudyRepo,
  userId: string,
  course: string,
  sessionId: string,
  score: unknown,
  accepts?: (run: Session) => boolean,
): Promise<boolean> {
  const run = await repo.findSession(userId, course, sessionId);
  if (!run || run.submittedAt !== null) return false;
  // One more question the caller may ask of the row before it is closed. The
  // practice action asks whether the posted total is the length of the run
  // the row names — the ref is on the row and the questions are on disk, so
  // the post does not get to say how long its own run was. An exam grades its
  // paper from the file and passes nothing.
  if (accepts && !accepts(run)) return false;
  return repo.finishSession(userId, sessionId, score);
}

/**
 * The session kind an attempt in each practice mode belongs to.
 *
 * Ruling: an attempt made on the misses queue is recorded under mode `mixed`
 * — the `attempt_mode` enum has no `misses` value, and adding one would be a
 * migration on every saved row. A misses run therefore opens a `mixed`
 * session and its answers file under `mixed`, which is also why `mixed` here
 * covers both a subject mix and a misses run.
 *
 * `inline` is deliberately absent: a question answered while reading is not
 * part of a run, so an inline attempt may not carry a session id at all.
 */
const KIND_FOR_MODE: Partial<Record<PracticeMode, SessionKind>> = {
  round: "round",
  mixed: "mixed",
};

/**
 * May this attempt be filed under this session id?
 *
 * The check exists because `question_attempts.session_id` has no foreign key
 * and the server connects as a role that is not subject to row-level
 * security: without this, a posted session id would be written to the row
 * whatever it pointed at, including another reader's run. So the id has to
 * resolve to a run that is this user's, in this course, still open, and of
 * the kind this mode runs in. Anything else is a no.
 */
export async function sessionAcceptsAttempt(
  repo: StudyRepo,
  userId: string,
  course: string,
  sessionId: string,
  mode: PracticeMode,
): Promise<boolean> {
  const wanted = KIND_FOR_MODE[mode];
  if (!wanted) return false;
  const run = await repo.findSession(userId, course, sessionId);
  if (!run) return false;
  if (run.submittedAt !== null) return false;
  return run.kind === wanted;
}
