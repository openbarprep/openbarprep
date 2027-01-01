/**
 * How much of the book has been read.
 *
 * A section counts as read once a signed-in reader reaches its end (F3-14 in
 * the October audit; it used to count on open) — the reader is not asked to
 * tick anything, because a book you have to tick is a form. `ReadBeacon`
 * posts the section once the end of the reading comes into view, and
 * `markRead` files it;
 * everything a page prints about progress is counted back out of those rows
 * here.
 *
 * The chapter's screens are passed in rather than loaded, so this stays a
 * pure count over two lists and the loaders stay where the pages are.
 */

import type { StudyRepo } from "./repo";

/** One chapter's reading, as a progress line prints it. */
export type ChapterRead = {
  chapter: number;
  read: number;
  of: number;
  done: boolean;
};

/**
 * Each chapter's count, in chapter order.
 *
 * `screensByChapter` is the chapter number against its section screen ids —
 * the night-before checklist is not one of them, so a chapter is done when
 * its sections are. A row in `read_progress` naming a screen that is no
 * longer in the chapter (a renamed section, a book revision) counts for
 * nothing rather than pushing a chapter past its own total.
 *
 * A chapter with no screens is not done. "Nothing to read, therefore
 * finished" is true arithmetic and a lie on the screen — an empty chapter
 * means the content did not load, and a tick against it would say the reader
 * has read something that was never shown to them.
 */
export async function chaptersRead(
  repo: StudyRepo,
  userId: string,
  course: string,
  screensByChapter: Record<number, string[]>,
): Promise<ChapterRead[]> {
  const rows = await repo.sectionsRead(userId, course);
  const read = new Set(rows.map((r) => r.section));
  return Object.entries(screensByChapter)
    .map(([chapter, ids]) => {
      const done = ids.filter((id) => read.has(id)).length;
      return {
        chapter: Number(chapter),
        read: done,
        of: ids.length,
        done: ids.length > 0 && done === ids.length,
      };
    })
    .sort((a, b) => a.chapter - b.chapter);
}
