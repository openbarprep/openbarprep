/**
 * Is the database answering? The question behind `GET /api/health`
 * (December audit, BE-14).
 *
 * An uptime checker asks the address every few minutes and raises the alarm
 * on anything but a 200. `/corrections` could not be that address: it answers
 * 200 with a sentence when the database is down. The same visit keeps a free
 * Supabase project from being paused for being quiet.
 *
 * The address is public, so it must not be a way to reach the database a
 * thousand times a second. The answer is remembered for `REMEMBER_MS` inside
 * the running worker (module state: one copy per isolate, shared by every
 * visit that isolate serves), so however many visits arrive, the database
 * hears one small question per half minute from each isolate.
 *
 * Visits that arrive while that one question is on its way do not ask too.
 * They wait for its answer by looking again every `STEP_MS`. They do not
 * await the first visit's promise: on Workers a promise made during one
 * request must not be awaited by another (the same rule that makes the
 * database client per request, see `src/lib/db/index.ts`). A question nobody
 * finished (its visit was cut off) is given up on after `GIVE_UP_MS` and
 * asked again.
 */

import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { logError } from "@/lib/log";

/** How long an answer is remembered, yes or no alike. */
export const REMEMBER_MS = 30_000;

/** How often a waiting visit looks for the answer. */
export const STEP_MS = 50;

/**
 * How long a question may stay unanswered before another visit asks again.
 * Longer than the database client's own limits (5 seconds to connect, 10 for
 * one question), so a question that is merely slow is never asked twice.
 */
export const GIVE_UP_MS = 20_000;

/** The clock and the pause, so a test can hand in its own. */
export type HealthClock = {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};

const realClock: HealthClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** The answer, and whether this visit is the one that asked for it. */
export type Health = { ok: boolean; asked: boolean };

/**
 * A check that remembers. `ask` is the real question; it answers true or
 * false, and a throw counts as false.
 */
export function rememberingCheck(
  ask: () => Promise<boolean>,
  clock: HealthClock = realClock,
): () => Promise<Health> {
  let last: { ok: boolean; at: number } | null = null;
  let askingSince: number | null = null;

  return async function check(): Promise<Health> {
    for (;;) {
      const now = clock.now();
      if (last && now - last.at < REMEMBER_MS) return { ok: last.ok, asked: false };
      if (askingSince === null || now - askingSince >= GIVE_UP_MS) break;
      await clock.sleep(STEP_MS);
    }

    // Taken before the first await, so no second visit can get here until
    // this one has answered or been given up on.
    const mine = clock.now();
    askingSince = mine;
    let ok = false;
    try {
      ok = await ask();
    } catch {
      ok = false;
    }
    last = { ok, at: clock.now() };
    if (askingSince === mine) askingSince = null;
    return { ok, asked: true };
  };
}

/**
 * One tiny question through the site's own database client, so it travels
 * the road every page's reads travel (Hyperdrive on the worker) and logs in
 * as the same limited user.
 */
async function askDatabase(): Promise<boolean> {
  try {
    await getDb().execute(sql`select 1`);
    return true;
  } catch (e) {
    logError("health", e);
    return false;
  }
}

/** The check the health address uses: one per running worker. */
export const databaseAnswers = rememberingCheck(askDatabase);
