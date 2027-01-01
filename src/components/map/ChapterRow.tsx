/**
 * One chapter on the map.
 *
 * The whole row is the link — a reader aiming at a 17px title should not have
 * to find a small word on the right — so "Read" is a label inside it, not a
 * second control.
 *
 * With an account the question cell says how many of the chapter's ten are
 * answered instead of how many there are; a visitor has nothing on file, so
 * the count is the only honest thing to print for them. Phase 4 puts reading
 * progress ("4/6 read") in the sections cell the same way.
 *
 * The link is NAMED by its number and title only, and the rest of the row is
 * its description (F2-19 in the October audit). Read whole, a screen reader
 * said "01 Admission, discipline, and reporting Getting in, getting policed,
 * snitching 6 sections 10 questions Read" for every row; now it says the
 * chapter, then the details after a pause, and a reader moving down the list
 * by link hears the chapters alone. The ids are per chapter number: a page
 * shows one chapter list.
 */

import Link from "next/link";

export type ChapterRowProps = {
  course: string;
  no: number;
  title: string;
  /** The chapter's old hook title, kept as a subtitle under the row's title.
   * Null when the chapter has none. */
  subtitle: string | null;
  screenCount: number;
  questionCount: number;
  /** How many of this chapter's questions this reader has answered. Absent
   * for a visitor, and absent when the database did not answer. */
  answered?: number;
};

/** `6 sections`, `1 section` — the count leads, the noun follows in grey.
 * The space is inside the `<i>`: Chrome drops a lone space between the number
 * and the `<i>` when it reads the row out, and said "6sections". */
function count(n: number, one: string, many: string) {
  return (
    <>
      {n}
      <i>{` ${n === 1 ? one : many}`}</i>
    </>
  );
}

export function ChapterRow({
  course,
  no,
  title,
  subtitle,
  screenCount,
  questionCount,
  answered,
}: ChapterRowProps) {
  const id = `chrow-${no}`;
  return (
    <Link
      className={answered === undefined ? "chrow" : "chrow chrow-stat"}
      href={`/${course}/chapters/${no}`}
      aria-labelledby={`${id}-no ${id}-t`}
      aria-describedby={subtitle ? `${id}-sub ${id}-s ${id}-q` : `${id}-s ${id}-q`}
    >
      <span className="chrow-no" id={`${id}-no`}>
        {String(no).padStart(2, "0")}
      </span>
      <span className="chrow-title">
        <span id={`${id}-t`}>{title}</span>
        {subtitle && (
          <span className="chrow-sub" id={`${id}-sub`}>
            {subtitle}
          </span>
        )}
      </span>
      {/* `display: contents` on a wide screen, so these three stay cells of
          the row's own grid; one flex line under the title on a phone. */}
      <span className="chrow-meta">
        <span className="chrow-m" id={`${id}-s`}>
          {count(screenCount, "section", "sections")}
        </span>
        <span className="chrow-m" id={`${id}-q`}>
          {answered === undefined ? (
            count(questionCount, "question", "questions")
          ) : (
            <>
              {answered} of {questionCount}
              <i>{" answered"}</i>
            </>
          )}
        </span>
        <span className="chrow-act">
          <span className="chrow-go">Read</span>
        </span>
      </span>
    </Link>
  );
}
