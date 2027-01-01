/**
 * Mastery per subject: the BKT (Bayesian Knowledge Tracing — a running
 * probability that the learner knows a topic) estimate folded over a user's
 * attempts, one subject at a time.
 *
 * Every question belongs to exactly one manifest subject through the chapter
 * it points at (`subjectOfQuestion`). This file builds that lookup once from
 * all three question tiers, then walks the user's attempts oldest first so
 * `updateMastery` sees them in the order they happened. A subject nobody has
 * answered yet stays at `MASTERY_PRIOR` with zero attempts, and every one of
 * the manifest's subjects comes back, in manifest order, whether answered or
 * not — this is what Progress (phase 4) reads.
 */

import { loadManifest } from "@/lib/content/course";
import { getQuestionsByTier, type Tier } from "@/lib/content/loaders";
import { subjectOfQuestion } from "@/lib/content/practice";
import { updateMastery } from "@/lib/engine/mastery";
import { COLD_START_BKT, MASTERY_PRIOR } from "@/lib/engine/params";
import type { StudyRepo } from "./repo";

/** One subject's standing: its manifest index, name, current mastery, and how
 * many attempts fed it. */
export type SubjectMastery = {
  subject: number;
  name: string;
  mastery: number;
  attempts: number;
};

/** Every tier a question can come from — sims included, harmlessly, since a
 * subject's sim questions sit in the same chapters as its bank ones. */
const TIERS: Tier[] = ["chapter-end", "bank", "sims"];

/**
 * Question id → manifest subject index, built from all three tiers.
 *
 * A question outside every subject's chapter list (`subjectOfQuestion`
 * returning -1) is left out of the map, so an attempt on it is later ignored
 * rather than pinned to subject -1.
 */
function subjectByQuestionId(course: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const tier of TIERS) {
    for (const q of getQuestionsByTier(course, tier)) {
      if (out.has(q.id)) continue;
      const subject = subjectOfQuestion(course, q);
      if (subject !== -1) out.set(q.id, subject);
    }
  }
  return out;
}

/**
 * Mastery for every manifest subject, from this user's attempts in `course`.
 *
 * `attemptsFor` answers newest first; folding BKT needs them in the order
 * they happened, so the list is reversed before the walk. An attempt on a
 * question id that maps to no subject (deleted or reshuffled content, or a
 * bad id in a test) is skipped rather than thrown away loudly — it simply
 * cannot move a mastery number that does not exist for it.
 */
export async function masteryBySubject(
  repo: StudyRepo,
  userId: string,
  course: string,
): Promise<SubjectMastery[]> {
  const subjects = loadManifest(course).subjects;
  const subjectOf = subjectByQuestionId(course);

  const masteries = subjects.map(() => MASTERY_PRIOR);
  const attemptCounts = subjects.map(() => 0);

  const oldestFirst = (await repo.attemptsFor(userId, course)).slice().reverse();
  for (const a of oldestFirst) {
    const subject = subjectOf.get(a.questionId);
    if (subject === undefined) continue;
    masteries[subject] = updateMastery(masteries[subject], a.correct, COLD_START_BKT);
    attemptCounts[subject] += 1;
  }

  return subjects.map((s, i) => ({
    subject: i,
    name: s.name,
    mastery: masteries[i],
    attempts: attemptCounts[i],
  }));
}

/** The two subjects a one-line summary names, or null when there is not
 * enough data yet to say anything ("Strongest: … · Weakest: …"). */
export type StrongestWeakest = { strongest: SubjectMastery; weakest: SubjectMastery };

/**
 * The strongest and weakest of `rows` by mastery, or `null` when the user's
 * total attempts across every subject fall short of `minAttempts` — a
 * handful of lucky guesses in one subject should not crown it "strongest"
 * while eleven others sit untouched.
 *
 * A tie in mastery is broken by attempts: the row with fewer attempts is the
 * weaker of the two (less evidence behind the same number), so it wins ties
 * for `weakest` and loses ties for `strongest`.
 */
export function strongestWeakest(
  rows: SubjectMastery[],
  minAttempts = 20,
): StrongestWeakest | null {
  const total = rows.reduce((sum, r) => sum + r.attempts, 0);
  if (total < minAttempts || rows.length === 0) return null;

  const weakerThan = (a: SubjectMastery, b: SubjectMastery): boolean =>
    a.mastery < b.mastery || (a.mastery === b.mastery && a.attempts < b.attempts);

  let weakest = rows[0];
  let strongest = rows[0];
  for (const r of rows.slice(1)) {
    if (weakerThan(r, weakest)) weakest = r;
    if (weakerThan(strongest, r)) strongest = r;
  }
  return { strongest, weakest };
}
