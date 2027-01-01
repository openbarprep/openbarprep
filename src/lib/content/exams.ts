/**
 * The practice exams: four papers of sixty, read out of the sims tier.
 *
 * A paper is its lettered files, such as `sim-1-a.yaml`, `sim-1-b.yaml` and
 * `sim-1-c.yaml`, and the paper is all of them in letter order, the way the
 * round loader in `practice.ts` reads `round-0N-a.yaml` before `-b` before
 * `-c`. The exam number is in the file name and not in the question, so the
 * grouping happens here rather than off a field.
 *
 * `stripForExam` is the reason this module is separate from the other
 * loaders. Every other surface in this app hands the whole question to the
 * browser, answer and explanations included, because every other surface
 * marks the answer the moment the reader commits. An exam does not: it is
 * graded on the server when it is handed in, so what goes down the wire has
 * to be the question with the key taken out of it. That is one function, and
 * it builds a NEW object field by field — never a spread of the question with
 * a few fields deleted, which is the shape that leaks the first time somebody
 * adds a field to `Question`.
 */

import { cache } from "react";
import { held, tierFiles } from "./loaders";
import type { Question } from "./questions";

/** The clock every practice exam runs to, as the schedules print it. */
export const EXAM_MINUTES = 120 as const;

/** One paper as the hub lists it. */
export type Exam = {
  n: number;
  /** `Practice exam 1` — what every screen calls it. */
  name: string;
  count: number;
  minutes: typeof EXAM_MINUTES;
};

/**
 * One question as a sitting reader is allowed to see it: the stem, the four
 * options, and where it sits in the paper. No answer, and no explanations —
 * those stay on the server until the paper is handed in.
 */
export type ExamQuestion = {
  id: string;
  stem: string;
  options: Record<string, string>;
  /** Its place in the paper, 1 to 60. */
  n: number;
};

/** `sim-1-a.yaml`: the number is the paper, the letter is which part of it
 * this file is. A paper can have two parts or three; this regex does not
 * care how many, it just sorts whatever parts exist by letter. */
const SIM_FILE = /^sim-(\d+)-([a-z])\.ya?ml$/;

/**
 * Every sims file, grouped by the paper its name names, each paper's halves
 * in half order.
 *
 * Sorted by (number, half) rather than by file name: name order puts
 * `sim-10-a` before `sim-2-a`, which is the right answer for nine papers and
 * the wrong one for ten. The files themselves come from `tierFiles`, the one
 * parse of the sims tier — this module used to make a second one of its own.
 */
const simsByExam = cache((course: string): Map<number, Question[]> =>
  held(`exams:by-number:${course}`, () => {
    const out = new Map<number, Question[]>();
    const files = tierFiles(course, "sims")
      .map((f) => ({ ...f, m: SIM_FILE.exec(f.file) }))
      .filter((e) => e.m)
      .map((e) => ({ ...e, n: Number(e.m![1]), half: e.m![2] }))
      // `<`, not `localeCompare`: a half is one ASCII letter, and the first
      // `localeCompare` in a process spins up ICU's collator — 4.7 ms,
      // measured, for a comparison that is `"a" < "b"`.
      .sort((a, b) => a.n - b.n || (a.half < b.half ? -1 : a.half > b.half ? 1 : 0));
    for (const { questions, n } of files) {
      const list = out.get(n) ?? [];
      list.push(...questions);
      out.set(n, list);
    }
    return out;
  }),
);

/**
 * One paper, whole, in paper order — the server's copy, with the answers on
 * it. Only the grader and the results screen ever see this; what a sitting
 * reader gets is `examPaper` below.
 *
 * A copy of the held array every call, for the reason `getRound` gives: a
 * caller free to sort its result must not reorder the paper for everyone.
 */
export const getExam = cache((course: string, n: number): Question[] =>
  (simsByExam(course).get(n) ?? []).slice(),
);

/** Every paper this course ships, in number order. */
export const getExams = cache((course: string): Exam[] =>
  [...simsByExam(course).entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([n, questions]) => ({
      n,
      name: `Practice exam ${n}`,
      count: questions.length,
      minutes: EXAM_MINUTES,
    })),
);

/**
 * The question with the key taken out of it, built field by field.
 *
 * `n` is the question's place in the paper, not the paper's number: it is
 * what the head and the jump strip count, and a browser that was told which
 * exam it is sitting was told that by the page it is on.
 */
export function stripForExam(q: Question, n: number): ExamQuestion {
  return { id: q.id, stem: q.stem, options: { ...q.options }, n };
}

/** The stripped paper, built once per request. */
const strippedPaper = cache((course: string, n: number): ExamQuestion[] =>
  getExam(course, n).map((q, i) => stripForExam(q, i + 1)),
);

/**
 * The whole paper as the browser gets it: sixty stripped questions, 1 to 60.
 *
 * A copy every call, for the reason `getExam` gives: a caller free to sort or
 * shuffle its result must not reorder the paper for everyone else holding the
 * cached one.
 */
export function examPaper(course: string, n: number): ExamQuestion[] {
  return strippedPaper(course, n).slice();
}
