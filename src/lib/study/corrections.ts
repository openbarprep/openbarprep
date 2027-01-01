/**
 * The corrections list: what we got wrong, and when we fixed it.
 *
 * The one table on this site nobody owns a row of. A correction is about the
 * course rather than about a reader, so there is no user id to scope by and
 * nothing here takes one — `0001_rls.sql` grants `anon` the select and gives
 * the table a `USING (true)` read policy for exactly this reason, and
 * `0007_app_role.sql` gives the site's own database user, `obr_app`, the
 * same read (and no write).
 *
 * The query is one statement; the two functions under it are what the page
 * does with the rows once they are back, kept pure so they can be tested over
 * an array with no database near them.
 */

import { asc, desc, eq } from "drizzle-orm";
import type { getDb } from "@/lib/db";
import { corrections } from "@/lib/db/schema";

type Db = ReturnType<typeof getDb>;

/** One published correction, as a page reads it. */
export type Correction = {
  id: string;
  /** The file it corrects, spelled as the row spells it: `01-BOOK.pdf`. */
  file: string;
  /** Where in that file: `Chapter 6, section 6.2`. */
  location: string;
  /** What was wrong, and what it says now. */
  text: string;
  /** The day it was published, `YYYY-MM-DD`. */
  publishedAt: string;
};

/** The corrections of one course, newest first. */
export async function listCorrections(
  db: Db,
  course: string,
): Promise<Correction[]> {
  const rows = await db
    .select({
      id: corrections.id,
      file: corrections.file,
      location: corrections.location,
      text: corrections.text,
      publishedAt: corrections.publishedAt,
    })
    .from(corrections)
    .where(eq(corrections.courseId, course))
    .orderBy(desc(corrections.publishedAt), asc(corrections.file));
  return sortCorrections(rows);
}

/**
 * Newest first, and then in a fixed order.
 *
 * The date is the only thing a reader is reading the list by, but a day with
 * three corrections on it has no order of its own — so the file and then the
 * place inside it settle the tie. Without that the page reshuffles between
 * two loads, which looks like something changed when nothing did.
 *
 * Sorts a copy: the caller's array is the caller's.
 */
export function sortCorrections(rows: Correction[]): Correction[] {
  return [...rows].sort(
    (a, b) =>
      b.publishedAt.localeCompare(a.publishedAt) ||
      a.file.localeCompare(b.file) ||
      a.location.localeCompare(b.location) ||
      a.text.localeCompare(b.text),
  );
}

/** The rows of one file, under the name that file is published under. */
export type CorrectionGroup = { file: string; rows: Correction[] };

/**
 * The same list, gathered by file.
 *
 * A reader comes to this page holding one of the ten files, so the file is
 * the heading and the dates run down inside it. The groups keep the sorted
 * order of their first row, which means the file with the newest correction
 * on it is the one at the top.
 */
export function groupCorrections(rows: Correction[]): CorrectionGroup[] {
  const groups: CorrectionGroup[] = [];
  const byFile = new Map<string, CorrectionGroup>();
  for (const row of sortCorrections(rows)) {
    let group = byFile.get(row.file);
    if (!group) {
      group = { file: row.file, rows: [] };
      byFile.set(row.file, group);
      groups.push(group);
    }
    group.rows.push(row);
  }
  return groups;
}

/**
 * `2026-09-16` as `16 September 2026`.
 *
 * Read in UTC, for the same reason `greeting.ts` reads its dates in UTC: the
 * stored value is a calendar day and not a moment, and applying a zone to it
 * would move it by one in half the world. A string that will not parse is
 * printed as it was stored rather than as `Invalid Date`.
 */
export function correctionDate(published: string): string {
  const at = new Date(`${published}T12:00:00.000Z`);
  if (Number.isNaN(at.getTime())) return published;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(at);
}
