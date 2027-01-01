/**
 * Time limits on the database client (December audit, BE-13).
 *
 * Until now the client had none of its own: postgres.js waits 30 seconds to
 * connect and for ever on a question. Every page already has a fallback for a
 * database that does not answer (the page without its numbers, `{ ok: false
 * }` for a save), but a fallback only runs once the call fails, and a call
 * that never fails is a page that hangs.
 *
 * Two limits:
 *
 * - **5 seconds to connect.** postgres.js's own `connect_timeout`: from
 *   opening the socket to the server saying it is ready. It is a timer in
 *   this process, so it works the same against Hyperdrive, Supabase's pooler
 *   or a plain database.
 * - **10 seconds for one question** (a transaction counts as one). This is a
 *   timer here too, around each question, and that is a choice. Postgres has
 *   its own setting for this, `statement_timeout`, and it is the wrong tool
 *   on this road. It is state of one database session, and the worker never
 *   holds a session: Hyperdrive shares its connections between visits and
 *   resets what a visit set once its question or transaction is over
 *   (Cloudflare's Hyperdrive pages "Connection pooling" and "Supported
 *   databases and features", read 23 Dec 2026). And a database-side clock
 *   only runs once the database has the question: a question waiting for a
 *   free connection at Hyperdrive or at Supabase's pooler, or a database
 *   that cannot be reached at all, never starts it. The timer here covers
 *   all of those, because it measures what the reader is waiting for.
 *
 * When the limit is reached the question's promise is rejected with a
 * `QueryTimeoutError`, so the caller's own catch runs. On the worker the
 * client is also closed (`giveUp`): it belongs to this one visit, the visit
 * has waited long enough, and every other question the same visit asks then
 * fails at once instead of waiting its own 10 seconds. Off Workers the one
 * long-lived client is shared by every visit, so it is left open; the caller
 * stops waiting and the statement is left to finish.
 */

/** Seconds to open a connection, to the server saying it is ready. */
export const CONNECT_LIMIT_SECONDS = 5;

/** Milliseconds for one question, or one transaction, to be answered. */
export const QUERY_LIMIT_MS = 10_000;

/** The error a question is rejected with when it reaches the limit. */
export class QueryTimeoutError extends Error {
  readonly code = "QUERY_TIMEOUT";
  constructor(ms: number) {
    super(`no answer from the database within ${ms / 1000} seconds`);
    this.name = "QueryTimeoutError";
  }
}

/** postgres.js's own error for a connection that did not open in time. */
function connectTimedOut(error: unknown): boolean {
  return (
    !!error &&
    typeof error === "object" &&
    (error as { code?: unknown }).code === "CONNECT_TIMEOUT"
  );
}

type Settle<T> = (ok: (value: T) => void, no: (error: unknown) => void) => unknown;

/**
 * Run `start`, and reject with a `QueryTimeoutError` if it has not settled
 * within `ms`. `giveUp` is called on that, and when the connection itself
 * timed out: in both cases the database is not answering this visit.
 */
function withLimit<T>(start: Settle<T>, ms: number, giveUp: () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new QueryTimeoutError(ms));
      giveUp();
    }, ms);
    start(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        if (connectTimedOut(error)) giveUp();
        reject(error);
      },
    );
  });
}

/** What postgres.js hands back for a question: a promise that runs when awaited. */
type Pending = PromiseLike<unknown> & { then: PromiseLike<unknown>["then"] };

/**
 * Put the limit on one pending question. postgres.js runs a question when its
 * `then` is first called, so that is where the clock starts; the object
 * itself is handed back, because the caller may still call `.values()` on it
 * before awaiting. Awaited twice, it is still one question and one clock.
 */
function limitQuery<Q extends Pending>(query: Q, ms: number, giveUp: () => void): Q {
  const run = query.then.bind(query) as (
    ok: (value: unknown) => void,
    no: (error: unknown) => void,
  ) => unknown;
  let limited: Promise<unknown> | undefined;
  query.then = ((onFulfilled: never, onRejected: never) =>
    (limited ??= withLimit(run, ms, giveUp)).then(onFulfilled, onRejected)) as Q["then"];
  return query;
}

type AnyFunction = (...args: unknown[]) => unknown;

/**
 * The same client, with the limit on every question asked through it.
 *
 * Three doors are watched, which are the three the query builder uses
 * (`drizzle-orm/postgres-js/session.js`): `unsafe` (every question),
 * `begin` (a transaction: the limit is on the whole of it, and the client
 * handed to its body is wrapped the same way) and `savepoint`. Everything
 * else on the client (`options`, `end`) is the client's own.
 */
export function withTimeLimit<C extends object>(client: C, ms: number, giveUp: () => void): C {
  return new Proxy(client, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop);
      if (typeof value !== "function") return value;
      const call = value as AnyFunction;

      if (prop === "unsafe")
        return (...args: unknown[]) =>
          limitQuery(call.apply(target, args) as Pending, ms, giveUp);

      if (prop === "begin" || prop === "savepoint")
        return (...args: unknown[]) => {
          const body = args.pop() as (tx: object) => unknown;
          const inside = (tx: object) => body(withTimeLimit(tx, ms, giveUp));
          const pending = () => call.apply(target, [...args, inside]) as PromiseLike<unknown>;
          // A savepoint lives inside a transaction, which already has its clock.
          if (prop === "savepoint") return pending();
          return withLimit((ok, no) => pending().then(ok, no), ms, giveUp);
        };

      return value;
    },
  });
}
