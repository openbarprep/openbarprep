/**
 * Calendar dates as `YYYY-MM-DD` strings — no `Date` ever leaves this module.
 *
 * A study plan counts days, not milliseconds: "day 4 of 7" is a calendar
 * question, and the answer must not change with the server's time zone or with
 * a clock change in the middle of the plan. So the reader's zone is applied
 * once, in `todayIn`, and every count after that is arithmetic on UTC
 * midnights, where a day is always 86 400 000 ms.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const DAY_MS = 86_400_000;

/** `en-CA` formats a date as `2026-09-16`, which is the shape we want. */
const PARTS = { year: "numeric", month: "2-digit", day: "2-digit" } as const;

/**
 * One formatter per zone, kept for the life of the process.
 *
 * Building an `Intl.DateTimeFormat` is among the most expensive things in JS,
 * and `todayIn` is called once per row: the streak walks every answer this
 * reader has ever filed. At 455 rows that was 20.5 ms of formatter
 * construction and 0.2 ms of formatting.
 *
 * Nothing about a formatter depends on the instant it is handed, so the same
 * one answers every call for that zone.
 */
const formatters = new Map<string, Intl.DateTimeFormat>();

/**
 * How many zones the map holds before it is emptied.
 *
 * `tz` arrives from the browser, so it is caller input and the map must not be
 * able to grow on it without end. The whole map goes rather than one entry:
 * a process serves a handful of real zones, so the next few calls rebuild
 * exactly those and it settles again — where evicting one entry at a time
 * needs a recency order that costs more to keep than the thing it saves.
 */
const MAX_ZONES = 64;

/**
 * The formatter for `tz`, built once.
 *
 * A zone Intl does not know falls back to UTC rather than throwing: `tz` comes
 * from the browser, and an unknown one should cost a reader a few hours of
 * accuracy, not the page. The fallback is cached under the zone that asked for
 * it, so a bad zone is cheap the second time too.
 */
function formatterFor(tz: string): Intl.DateTimeFormat {
  const held = formatters.get(tz);
  if (held) return held;

  let made: Intl.DateTimeFormat;
  try {
    made = new Intl.DateTimeFormat("en-CA", { timeZone: tz, ...PARTS });
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    made = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", ...PARTS });
  }

  if (formatters.size >= MAX_ZONES) formatters.clear();
  formatters.set(tz, made);
  return made;
}

/**
 * The calendar date in `tz` at `now`, e.g. `"2026-09-17"`.
 *
 * A zone Intl does not know falls back to UTC — see `formatterFor`. An
 * unreadable `now` still throws, as it always has: a row with no stamp on it
 * is the caller's to drop, and every caller does.
 */
export function todayIn(tz: string, now: number = Date.now()): string {
  return formatterFor(tz).format(now);
}

/** Whole calendar days from `from` to `to`; negative once `to` has passed. */
export function daysBetween(from: string, to: string): number {
  return Math.round((midnight(to) - midnight(from)) / DAY_MS);
}

/** The date `n` days after `d` (`n` may be negative). */
export function addDays(d: string, n: number): string {
  return new Date(midnight(d) + n * DAY_MS).toISOString().slice(0, 10);
}

/**
 * True for exactly `YYYY-MM-DD` naming a date that exists.
 *
 * The round trip is the real check: `Date` happily reads `2026-02-30` as
 * 2 March, so a string only counts if it comes back unchanged.
 */
export function isDateString(s: unknown): s is string {
  if (typeof s !== "string" || !DATE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00.000Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}

/** The UTC midnight of a `YYYY-MM-DD` string, as epoch milliseconds. */
function midnight(d: string): number {
  return Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
}
