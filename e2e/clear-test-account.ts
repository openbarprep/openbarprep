import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { profiles, questionAttempts, sessions } from "../src/lib/db/schema";

/**
 * Clearing the test account's own saved answers, before the account tests
 * run (December audit, report 02 row 137).
 *
 * The account tests answer questions and nothing ever un-answers them, so
 * the one shared test account filled up: four tests then failed with "no
 * bank round has N unanswered questions left" (`helpers.ts`, `roundWithRoom`),
 * and a fresh account only fills up again. `clear-test-account.setup.ts`
 * runs what is here once, before the `account` project.
 *
 * The rows are in the real database, next to real readers' rows, so every
 * decision is a function in this file with a unit test of its own
 * (`tests/e2e/clear-test-account.test.ts`):
 *
 * - **Which account** (`testUserId`). The database login the tests have is
 *   the site's own limited one (`obr_app`, migration 0007). It cannot read
 *   the table of addresses (`auth.users`: "permission denied for schema
 *   auth", checked 23 Dec 2026), and no `app` table holds an address. So the
 *   setup signs in to the sign-in service with the test login, exactly as
 *   the tests themselves do, and takes the user id from that answer: the id
 *   of the account whose password the tests hold, and no other. Exactly one
 *   user must come back whose address equals `E2E_EMAIL`. None, or more than
 *   one, and nothing is removed.
 * - **Which rows** (`clearPracticeRows`). The saved answers
 *   (`app.question_attempts`) and the sittings they belong to
 *   (`app.sessions`: bank rounds, mixes, exam papers), each by that one user
 *   id, in one transaction. Both go because one without the other is a
 *   state the site never writes: a finished sitting with no answers, or
 *   answers that point at a sitting that is gone. Nothing else is touched:
 *   not the account (`auth.users`, `app.profiles`), not its plan
 *   (`app.enrollments`, `app.plan_progress`), not its settings, its free
 *   course (`app.entitlements`), its cards or the sections it has read.
 * - **The database must know the account too.** Before the two deletes the
 *   same transaction looks for the id in `app.profiles`, where every account
 *   has one row. Not exactly one row means the sign-in service and
 *   `DATABASE_URL` are not the same project, and nothing is removed.
 * - **What is printed** (`clearedLine`): two counts. Never the address, the
 *   id or a row.
 */

/** A user id as the sign-in service and every `user_id` column write it. */
const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A "no" from one of the guards. Its message is written here, so it can be
 * printed as it is: it never holds the address or the id.
 */
export class Refused extends Error {
  constructor(why: string) {
    super(`${why} Nothing was removed.`);
    this.name = "Refused";
  }
}

/** What the sign-in service says about who signed in. */
export type SignedIn = { id?: string | null; email?: string | null };

const sameAddress = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The id of the one account whose address equals `testAddress`, out of the
 * users the sign-in service answered with. Refuses when the address is not
 * set, when it matches no user, when it matches more than one, and when the
 * match carries no usable id.
 */
export function testUserId(testAddress: string | undefined, users: SignedIn[]): string {
  const wanted = testAddress?.trim();
  if (!wanted) throw new Refused("E2E_EMAIL is not set, so there is no test account to clear.");

  const matches = users.filter(
    (user) => typeof user.email === "string" && sameAddress(user.email, wanted),
  );
  if (matches.length === 0) throw new Refused("No user matches E2E_EMAIL.");
  if (matches.length > 1) throw new Refused("More than one user matches E2E_EMAIL.");

  const id = matches[0].id;
  if (typeof id !== "string" || !USER_ID.test(id))
    throw new Refused("The sign-in service gave no usable id for the test account.");
  return id;
}

/** How many rows went. */
export type Cleared = { answers: number; sittings: number };

/** The one door this needs on the database: a transaction. */
type Db = Pick<PostgresJsDatabase, "transaction">;

/**
 * Remove this one user's saved answers and sittings, as one success or one
 * failure. The id is checked again here, so a caller that skipped
 * `testUserId` still cannot send a delete with an empty or made-up id.
 */
export async function clearPracticeRows(db: Db, userId: string): Promise<Cleared> {
  if (!USER_ID.test(userId)) throw new Refused("That is not a user id.");

  return db.transaction(async (tx) => {
    const known = await tx
      .select({ userId: profiles.userId })
      .from(profiles)
      .where(eq(profiles.userId, userId));
    if (known.length !== 1)
      throw new Refused(
        `The database holds ${known.length} accounts with the test account's id, not 1: ` +
          `the sign-in service and DATABASE_URL may not be the same project.`,
      );

    const answers = await tx
      .delete(questionAttempts)
      .where(eq(questionAttempts.userId, userId));
    const sittings = await tx.delete(sessions).where(eq(sessions.userId, userId));
    return { answers: answers.count, sittings: sittings.count };
  });
}

/** The one line the setup prints: counts and nothing else. */
export function clearedLine(cleared: Cleared): string {
  return (
    `Test account cleared: ${cleared.answers} saved answers and ` +
    `${cleared.sittings} sittings removed.`
  );
}

/** The settings the setup cannot work without, by name. */
export const NEEDED = [
  "E2E_EMAIL",
  "E2E_PASSWORD",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "DATABASE_URL",
] as const;

/** Which of them are missing or blank. Names only, never a value. */
export function missingSettings(env: Record<string, string | undefined>): string[] {
  return NEEDED.filter((name) => !env[name]?.trim());
}
