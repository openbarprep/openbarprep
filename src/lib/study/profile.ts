/**
 * The profile row, on its own.
 *
 * This is a leaf: it imports nothing from this folder, so both halves of the
 * repository can read it without reaching for each other. They used to.
 * `repo-drizzle.ts` took `EMPTY_PROFILE` from `repo.ts`, and `repo.ts` ends by
 * re-exporting `drizzleRepo` from `repo-drizzle.ts` — a cycle. It never bit,
 * because the only thing crossing it was read inside a method body rather than
 * while the module was still being evaluated, but a cycle is a bug waiting for
 * someone to move one line to the top level. One shared leaf and there is no
 * cycle to time.
 *
 * `tests/study/repo-no-cycle.test.ts` holds it that way.
 */

/**
 * The profile row, as the screens read it: what the reader is called and the
 * zone their calendar days are counted in. Both null until they are saved.
 */
export type Profile = { timezone: string | null; displayName: string | null };

/**
 * What a reader with no profile row has.
 *
 * Frozen: it is handed out as the fallback from several reads, and one caller
 * writing to what it was given would change what every later caller is given.
 */
export const EMPTY_PROFILE: Profile = Object.freeze({
  timezone: null,
  displayName: null,
});
