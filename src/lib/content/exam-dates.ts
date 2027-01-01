/**
 * The sittings on the exam dates page, read out of the table in
 * `products/exam-dates.md`, and which of them is next on a given day.
 *
 * The file is the one place a date is written. This module reads the dates in
 * it so the page can say "next", "closed" and "past" by the calendar instead
 * of by the day somebody last edited the file. A date it cannot read throws,
 * and `npm run validate-content` reports it.
 *
 * To bring the page up to date: keep the four columns, write a date as
 * `January 21, 2027` and two test days as `March 23 or 24, 2027`, and change
 * the "Checked" line. NCBE's pages for it, all read on 24 December 2026:
 * ncbex.org/exams/mpre/registering-mpre (dates, deadlines, fee, moving,
 * cancelling), .../test-accommodations/important-dates-mpre-test-accommodations
 * and .../test-accommodations/how-apply-test-accommodations.
 */

import { isDateString, todayIn } from "@/lib/dates";
import { splitTable, type ProductDoc, type Table } from "./products";

/** NCBE closes registration at 11:59 p.m. Central time, so that zone's day counts. */
export const NCBE_ZONE = "America/Chicago";

export type Sitting = {
  /** `March 2027`. */
  name: string;
  /** The test days as written: `March 23 or 24, 2027`. */
  days: string;
  /** The deadline as written: `January 21, 2027`. */
  register: string;
  /** The second test day, `YYYY-MM-DD`: the sitting is past once it is over. */
  lastDay: string;
  /** The last day of registration, `YYYY-MM-DD`. */
  closes: string;
};

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const LONG_DATE = /^([A-Z][a-z]+) (\d{1,2})(?: or (\d{1,2}))?, (\d{4})$/;

/** `March 23 or 24, 2027` → `2027-03-24`: the later day of the two. */
export function lastDayOf(text: string): string {
  const m = LONG_DATE.exec(text.trim());
  const month = m ? MONTHS.indexOf(m[1]) + 1 : 0;
  const day = m ? Math.max(Number(m[2]), Number(m[3] ?? 0)) : 0;
  const iso = m ? `${m[4]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : "";
  if (!isDateString(iso)) throw new Error(`exam-dates.md: cannot read the date "${text}"`);
  return iso;
}

/** The section that holds the table of sittings, cut around it. */
export function sittingsSection(doc: ProductDoc) {
  for (const section of doc.sections) {
    const { before, table, after } = splitTable(section.md);
    if (table) return { id: section.id, before, table, after };
  }
  return null;
}

/** The rows of the table, in the order written. Throws on one it cannot read. */
export function readSittings(table: Table): Sitting[] {
  const sittings = table.rows.map(([name = "", days = "", register = "", ask = ""]) => {
    lastDayOf(ask);
    return { name, days, register, lastDay: lastDayOf(days), closes: lastDayOf(register) };
  });
  sittings.forEach((s, i) => {
    if (s.closes >= s.lastDay) throw new Error(`exam-dates.md: ${s.name} closes after it is held`);
    if (i > 0 && sittings[i - 1].lastDay >= s.lastDay)
      throw new Error(`exam-dates.md: ${s.name} is out of order`);
  });
  return sittings;
}

/** Today, where the deadline is counted. */
export function ncbeToday(now?: number): string {
  return todayIn(NCBE_ZONE, now);
}

export const isPast = (s: Sitting, today: string) => s.lastDay < today;
export const isClosed = (s: Sitting, today: string) => s.closes < today;

/**
 * The next sitting to be held, and the next one a reader can still register
 * for. They differ between a deadline and its exam. Either is null once the
 * file has nothing left to offer.
 */
export function nextSittings(
  sittings: readonly Sitting[],
  today: string,
): { next: Sitting | null; open: Sitting | null } {
  return {
    next: sittings.find((s) => !isPast(s, today)) ?? null,
    open: sittings.find((s) => !isClosed(s, today)) ?? null,
  };
}
