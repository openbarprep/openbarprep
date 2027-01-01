/**
 * One NCBE subject and the chapters filed under it.
 *
 * The heading carries the subject's share of the exam, because the band is the
 * only reason to read one subject harder than another. Chapters the manifest
 * names but the folder does not hold are skipped rather than shown empty.
 *
 * `level` is the heading's rank: 2 on the chapter map, where the subjects sit
 * under the page's h1, and 3 on the home page, where they sit under its
 * "Every chapter" h2 (F2-18 in the October audit). Same look either way.
 */

import { ChapterRow } from "./ChapterRow";
import type { ChapterSummary } from "@/lib/content/loaders";

export function SubjectGroup({
  course,
  name,
  band,
  chapters,
  answeredByChapter,
  level = 2,
}: {
  course: string;
  name: string;
  band: string;
  chapters: ChapterSummary[];
  /** How many questions this reader has answered in each chapter. Absent for
   * a visitor: every row then prints the chapter's question count instead. */
  answeredByChapter?: Map<number, number>;
  level?: 2 | 3;
}) {
  const Heading = level === 3 ? "h3" : "h2";
  if (!chapters.length) return null;
  const first = chapters[0].no;
  const last = chapters[chapters.length - 1].no;
  const span = first === last ? `ch ${first}` : `ch ${first}–${last}`;
  return (
    <section className="subj" aria-labelledby={`subj-${first}`}>
      <Heading className="subj-h">
        <span id={`subj-${first}`}>{name}</span>
        <span className="subj-band">
          {band} of the exam <span aria-hidden="true">·</span> {span}
        </span>
      </Heading>
      {chapters.map((c) => (
        <ChapterRow
          key={c.no}
          course={course}
          no={c.no}
          title={c.title}
          subtitle={c.subtitle}
          screenCount={c.screenCount}
          questionCount={c.questionCount}
          answered={answeredByChapter?.get(c.no)}
        />
      ))}
    </section>
  );
}
