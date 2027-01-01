/**
 * The two views of a chapter: the short text and the full notes.
 *
 * One course, one set of headings, two lengths:
 *
 *   courses/mpre/chapters/09-ch07.md         the full notes
 *   courses/mpre/short/chapters/09-ch07.md   the same chapter, short
 *
 * The full chapter stays the source of the structure: screen ids, titles,
 * order, question pointers, rule links and progress all come from it, so
 * switching never moves a reader, loses a question or breaks a link. A view
 * changes the words on the page and nothing else. A test
 * (`tests/content/short-chapters.test.ts`) holds the two to the same headings.
 *
 * Short is the default. A reader who presses "Full notes" gets the `obr-notes`
 * cookie, set through `/api/prefs` like the theme and the side rail. A course
 * with no `short/` folder has one view and shows no switch.
 */

export const NOTES_COOKIE = "obr-notes";

export const NOTES_VIEWS = ["short", "full"] as const;

export type NotesView = (typeof NOTES_VIEWS)[number];

/** The folder, inside a course, that holds the short chapters. */
export const SHORT_DIR = "short";

/** What the cookie says; anything but "full" is the short text. */
export function notesView(value: string | undefined): NotesView {
  return value === "full" ? "full" : "short";
}
