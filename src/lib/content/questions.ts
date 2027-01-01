/**
 * A question as the course files write it.
 *
 * The shape is the yaml's, field for field, so a screen can print a question
 * without the loader inventing anything: `options` and `why_wrong` are keyed
 * A-D, `answer` is one of those letters, and `section` is the pointer that
 * `screenForPointer` resolves to a screen.
 */
export type Question = {
  id: string;
  tier?: string;
  chapter: string;
  section: string;
  primary_rule?: string;
  rules?: string[];
  call_family?: string;
  difficulty?: number;
  stem: string;
  options: Record<string, string>;
  answer: string;
  why_right: string;
  why_wrong: Record<string, string>;
};

/**
 * The chapter number inside a `NN-chNN.md` pointer, or 0 if there is none.
 *
 * A question and a flashcard both name their chapter by file name rather than
 * by number, and four screens have to read that the same way, so the rule is
 * written once. Pure string work with no file reading behind it, which is why
 * it sits here: the card player is a client component and can import this
 * module, but not the loaders.
 */
export function chapterNo(file: string): number {
  const m = /ch(\d\d)/.exec(file ?? "");
  return m ? Number(m[1]) : 0;
}
