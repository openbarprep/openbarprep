import { cache } from "react";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import * as schema from "./schema";
import { CONNECT_LIMIT_SECONDS, QUERY_LIMIT_MS, withTimeLimit } from "./limits";
import { keepValuesOutOfErrors, withCleanTransactions } from "./safe-errors";

// Before any question is asked: no value sent with a question is ever in a
// database error, caught or not (`./safe-errors.ts`).
keepValuesOutOfErrors();

type Db = ReturnType<typeof drizzle<typeof schema>>;

/**
 * `prepare: false` because the connection is pooled: Supabase's transaction
 * pooler cannot hold a prepared statement between statements, and the same
 * setting through Hyperdrive costs a round trip but keeps local and deployed
 * behaviour identical, which is worth more than the round trip.
 *
 * `fetch_types: false` skips the type-discovery query postgres.js otherwise
 * runs on connect. It only matters for array and custom column types, and the
 * schema has none — Cloudflare's own Workers guidance is to turn it off.
 *
 * `max` is the pool size, and it is the one setting that differs between the
 * two lifetimes below. See `WORKERS_MAX`.
 *
 * The time limits (BE-13 in the December audit; `./limits.ts` says why each
 * is done the way it is): `connect_timeout` is postgres.js's own, 5 seconds
 * to open a connection; `withTimeLimit` puts 10 seconds on every question.
 * `perRequest` says what happens to the client when a limit is reached. A
 * client that belongs to one visit (Workers) is closed, so the rest of that
 * visit's questions fail at once; the long-lived client off Workers is shared
 * by every visit and is left open.
 */
function build(url: string, max: number, perRequest: boolean): Db {
  const client = postgres(url, {
    prepare: false,
    fetch_types: false,
    max,
    connect_timeout: CONNECT_LIMIT_SECONDS,
  });
  const giveUp = perRequest
    ? () => void client.end({ timeout: 0 }).catch(() => {})
    : () => {};
  // Outermost: an error leaving a transaction by the client library's own
  // doors is cleaned too (`./safe-errors.ts`, `leavingTransaction`).
  return drizzle(withCleanTransactions(withTimeLimit(client, QUERY_LIMIT_MS, giveUp)), { schema });
}

/**
 * One connection per client on Workers, because a request may hold more than
 * one client.
 *
 * Cloudflare allows a worker six simultaneous outbound connections per
 * request. `cache()` is meant to keep a request to a single client, but React
 * only guarantees that memoisation inside a render — a Server Action runs
 * outside one, and there it degrades to "call the function again", so an
 * action that reaches `getDb()` twice opens two clients. At `max: 5` three
 * such calls would be over the ceiling and the fourth connection would never
 * open. The queries here are sequential and never need a second connection
 * anyway, so a pool of one costs nothing and cannot overrun the limit.
 */
const WORKERS_MAX = 1;

/** Off Workers, unchanged: one long-lived client, small pool. */
const LOCAL_MAX = 5;

/**
 * The worker's bindings, or null when this is not a worker — which is every
 * environment except the deployed one (localhost, CI, vitest).
 *
 * `getCloudflareContext()` throws rather than returning undefined when there
 * is no worker context, so the throw is the answer "not on Workers", and it
 * is the *only* question this asks. Whether a Hyperdrive binding is present
 * is a second, separate question, asked by the caller — conflating the two is
 * what let a missing binding silently restore the module-level client, which
 * is the hang this whole file exists to prevent.
 */
function workerEnv(): { HYPERDRIVE?: { connectionString?: string } } | null {
  try {
    return getCloudflareContext().env as {
      HYPERDRIVE?: { connectionString?: string };
    };
  } catch {
    return null;
  }
}

/**
 * On Workers the client must not outlive the request that opened it. A worker
 * reuses one isolate for many requests, but a socket opened during request A
 * cannot be written to during request B — the runtime throws "Cannot perform
 * I/O on behalf of a different request", postgres.js never settles the query
 * promise, and Cloudflare kills the request as hung. `cache()` scopes the
 * client to the current render: shared by every `getDb()` in it, never shared
 * between two requests. Outside a render it memoises nothing, which is safe
 * in the direction that matters — a fresh client per call, never a stale one.
 */
const requestDb = cache((url: string): Db => build(url, WORKERS_MAX, true));

/** Off Workers there is one long-lived client, as there always was. */
let processDb: Db | null = null;

/**
 * Where that client lives under `next dev`.
 *
 * "One long-lived client" has to mean one that outlives the MODULE, not one
 * that outlives this copy of it. Every hot recompile re-evaluates this file,
 * and a client held only in the `let` above is abandoned with the old copy
 * while its five sockets stay open — nothing closes them, because nothing
 * still holds them. A morning's editing walked into Supabase's
 * 200-connection ceiling that way. `globalThis` survives the reload, so the
 * client does too.
 *
 * It is stored WITH the connection string it was built for, and a string that
 * no longer matches is not a hit. Editing `.env.local` is the other thing
 * that happens during development, and `globalThis` outlives that too — a
 * client keyed on nothing would go on talking to the old database until the
 * server was restarted, which is exactly the kind of "it works on my machine"
 * this cache would otherwise buy.
 *
 * Development only, and deliberately: in production the module is evaluated
 * once, the `let` is already a singleton, the connection string does not
 * change under a running process, and a global would be a global for nothing.
 * The Workers path above never comes here at all — there the client must NOT
 * outlive the request.
 */
type DevGlobal = typeof globalThis & {
  __openbarreviewDb?: { url: string; db: Db };
};

const inDevelopment = () => process.env.NODE_ENV !== "production";

/** The long-lived client, in the one process that has one. */
function localDb(): Db {
  if (!inDevelopment()) {
    if (processDb) return processDb;
    processDb = build(connectionString(), LOCAL_MAX, false);
    return processDb;
  }

  const url = connectionString();
  const held = (globalThis as DevGlobal).__openbarreviewDb;
  if (held && held.url === url) return held.db;

  const db = build(url, LOCAL_MAX, false);
  (globalThis as DevGlobal).__openbarreviewDb = { url, db };
  return db;
}

/** The string to connect off Workers with, or a plain complaint. */
function connectionString(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL missing");
  return url;
}

// Every query takes userId from currentUser() and includes eq(table.userId, userId);
// never trust an id from the request.
/**
 * WHO this connects as (Stage 8 B, E4; October audit F5-04). Both strings it
 * may use, the Hyperdrive binding's origin and `DATABASE_URL`, are meant to
 * log in as `obr_app`, the limited user made by `drizzle/0007_app_role.sql`:
 * it can read and write the `app` tables and call `app.delete_auth_user`,
 * and nothing else. No `auth` schema (password hashes), no other schema, no
 * table changes. Through Supabase's pooler its user name is
 * `obr_app.<project-ref>`.
 *
 * Its row-level policies let every row through (`USING (true)`), so the rule
 * above still stands: the code, not the database, keeps one reader's rows
 * from another's. The role's job is the outer wall, not that one.
 *
 * Migrations do NOT use this: drizzle-kit connects with
 * `DIRECT_DATABASE_URL`, the master `postgres` user, because creating tables
 * and roles is exactly what `obr_app` may not do.
 *
 * Until the owner applies 0007 and switches the strings, both still log in as
 * `postgres`; everything works the same except the account delete, which
 * needs the function 0007 creates.
 */
/**
 * The database client. Lazy on purpose: importing this module during a build
 * with no `DATABASE_URL` (CI, or a local keyless build) must not fail — only
 * actually querying may.
 */
export function getDb(): Db {
  const env = workerEnv();
  if (env) {
    // On Workers, always per request. Which connection string it uses is a
    // separate matter: the Hyperdrive binding if it is there, `DATABASE_URL`
    // if it is not. There is no third case where the module-level client is
    // correct here, so there is no path to it.
    const url = env.HYPERDRIVE?.connectionString ?? process.env.DATABASE_URL;
    if (!url)
      throw new Error(
        "on Workers with neither a HYPERDRIVE binding nor DATABASE_URL: " +
          "check the hyperdrive entry in wrangler.jsonc and the worker's secrets",
      );
    return requestDb(url);
  }

  return localDb();
}
