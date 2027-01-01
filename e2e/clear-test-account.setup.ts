import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { test as setup } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { CONNECT_LIMIT_SECONDS } from "../src/lib/db/limits";
import { errorLine } from "../src/lib/log";
import {
  Refused,
  clearPracticeRows,
  clearedLine,
  missingSettings,
  testUserId,
} from "./clear-test-account";

/**
 * Runs once, before the `account` project (`playwright.config.ts` makes that
 * project depend on this one): the test account's saved answers and sittings
 * are removed, so the account tests always find bank rounds with questions
 * left. What is removed, what is never touched and why the user is found by
 * signing in are in `./clear-test-account.ts`; this file only does the two
 * calls out, to the sign-in service and to the database.
 *
 * With no test login set there is no account, and this skips the way every
 * account spec does. With a login set and something else missing it fails,
 * and the account tests do not run: a run that silently skipped the clearing
 * would be back to filling the account up.
 */
setup.skip(
  !process.env.E2E_EMAIL || !process.env.E2E_PASSWORD,
  "no test account configured",
);

/**
 * The settings, by name. The two public Supabase values live in `.env.local`
 * on a developer's machine, which `playwright.config.ts` does not load (CI
 * sets them in its own env, and the shell wins here too). Only those two
 * names are taken from the file and nothing is put into `process.env`, so
 * where the suite points (`E2E_BASE_URL`) is still decided by the shell alone.
 */
function settings(): Record<string, string | undefined> {
  const local = existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")) : {};
  const pick = (name: string) => process.env[name] || local[name];
  return {
    E2E_EMAIL: process.env.E2E_EMAIL,
    E2E_PASSWORD: process.env.E2E_PASSWORD,
    NEXT_PUBLIC_SUPABASE_URL: pick("NEXT_PUBLIC_SUPABASE_URL"),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: pick("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    DATABASE_URL: process.env.DATABASE_URL,
  };
}

setup("the test account's saved answers are cleared", async () => {
  const env = settings();
  const missing = missingSettings(env);
  if (missing.length > 0)
    throw new Refused(`These settings are missing: ${missing.join(", ")}.`);

  // The same password sign-in the tests do, on a client that keeps nothing.
  const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await sb.auth.signInWithPassword({
    email: env.E2E_EMAIL!,
    password: env.E2E_PASSWORD!,
  });
  // Only the service's own short code is repeated, never its message.
  if (error)
    throw new Refused(
      `The sign-in service refused the test login (${error.code ?? error.status ?? "no code"}).`,
    );
  const userId = testUserId(env.E2E_EMAIL, data.user ? [data.user] : []);
  // That one session only; if this fails it expires on its own.
  await sb.auth.signOut({ scope: "local" }).catch(() => {});

  // `prepare: false` for the pooler, as in `src/lib/db/index.ts`.
  const client = postgres(env.DATABASE_URL!, {
    prepare: false,
    fetch_types: false,
    max: 1,
    connect_timeout: CONNECT_LIMIT_SECONDS,
  });
  try {
    console.log(clearedLine(await clearPracticeRows(drizzle(client), userId)));
  } catch (e) {
    if (e instanceof Refused) throw e;
    // A database error's own text can repeat the question and the id sent
    // with it; `errorLine` writes neither.
    throw new Error(`The test account was not cleared. ${errorLine("clearTestAccount", e)}`);
  } finally {
    await client.end({ timeout: 5 });
  }
});
