import { DrizzleQueryError } from "drizzle-orm/errors";
import { PgPreparedQuery } from "drizzle-orm/pg-core";
import { scrub } from "../log";

/**
 * No value sent with a question is ever in a database error (December audit,
 * December 2026).
 *
 * The query builder (drizzle) wraps every database error in its own
 * `DrizzleQueryError`, whose message is the whole question followed by every
 * value sent with it: "Failed query: select ... where user_id = $1
 * params: <the user's id>,mpre". `logError` never writes that message
 * (`src/lib/log.ts` looks behind it). But an error that no page catches is
 * printed by Next.js itself, whole, and with Workers Logs on
 * (`wrangler.jsonc`, "observability") that print is kept for 7 days.
 *
 * So the values are taken out where the wrapper is made, once for every
 * question the site asks, caught or not: the message keeps the question,
 * whose values are only `$1`, `$2`... (postgres.js sends them apart), and
 * says "params: [removed]"; the `params` list is emptied; the first lines of
 * the stack, which repeat the message, are rewritten to match. The error's
 * class and its `query` are kept.
 *
 * The database's own error, the wrapper's `cause`, is not kept as it came:
 * it holds the values too. The client library (postgres.js) hangs the whole
 * list on it as hidden `parameters` and `args`, which cannot be deleted, and
 * the database quotes values in its own words (`detail`: "Failing row
 * contains (...)", "Key (user_id)=(...) already exists."; `where`; the
 * message itself for a badly shaped value). So the cause is replaced by a
 * clean copy of the same class: its name, its message through the log
 * cleaner (`src/lib/log.ts`), its stack's frames, and a short list of fields
 * that name things and hold no values (`code`, the table, the column, the
 * constraint). Every catch and `logError` read it as before; the site reads
 * nothing else off it.
 *
 * How: the one method every question goes through on its way out,
 * `PgPreparedQuery.prototype.queryWithCache` (`drizzle-orm/pg-core/
 * session.js`), is wrapped. It is the query builder's own inner method, so a
 * new version could rename it: `tests/db/safe-errors.test.ts` runs the real
 * query builder and fails if the values come back.
 */

/** What stands where the values were. */
export const VALUES_REMOVED = "[removed]";

/** The wrapper's message without its values. */
function safeMessage(query: unknown): string {
  return `Failed query: ${typeof query === "string" ? query : ""}\nparams: ${VALUES_REMOVED}`;
}

/**
 * The fields of a database or network error that name things and hold no
 * value sent with a question. `detail`, `where`, `hint`, `query`,
 * `parameters`, `args` and anything not listed here are left behind.
 */
const KEPT_FIELDS = [
  "code",
  "severity",
  "severity_local",
  "routine",
  "schema_name",
  "table_name",
  "column_name",
  "constraint_name",
  // The client library's own spelling, with a space (`postgres/src/connection.js`).
  "data type_name",
  "errno",
  "syscall",
  "address",
  "port",
] as const;

/** How a real frame ends: a place in a file, or one of the engine's own words. */
const FRAME = /^\s+at .*(:\d+:\d+\)?|<anonymous>\)?|\bnative\)?)$/;

/**
 * The lines of a stack that are frames, after its message.
 *
 * A stack opens with the whole message, and a message can have more than one
 * line: a database quotes a refused value, and a value can hold a line break
 * followed by spaces and "at ". Such a line looks like a frame. So the
 * message is found in the stack and everything up to its end is cut off
 * first; only then are the lines that end like a frame kept. When the stack
 * does not hold the message (so there is no telling where it ends), no frame
 * is kept at all.
 */
function frames(stack: unknown, message: string): string[] {
  if (typeof stack !== "string") return [];
  let rest = stack;
  if (message) {
    const at = stack.indexOf(message);
    if (at < 0) return [];
    rest = stack.slice(at + message.length);
  }
  return rest.split("\n").filter((line) => FRAME.test(line));
}

/** Set a field the way an error's own `message` and `stack` are set: there, but not listed. */
function hidden(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, writable: true, configurable: true, enumerable: false });
}

/** Set a field for all to see, whatever the object's class says about it (a getter with no setter, say). */
function shown(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, writable: true, configurable: true, enumerable: true });
}

/** Copy the fields that are kept, each a short text through the cleaner, or a small whole number. */
function keepFields(from: Record<string, unknown>, to: object): void {
  for (const key of KEPT_FIELDS) {
    const value = from[key];
    if (typeof value === "number") {
      if (Number.isInteger(value) && Math.abs(value) < 1_000_000) shown(to, key, value);
    } else if (typeof value === "string" && value.length <= 100) shown(to, key, scrub(value));
  }
}

/** What stands for a cause that could not be read at all. */
const UNREADABLE = { name: "Error", message: "" };

/**
 * A clean copy of what stands behind the wrapper. An error keeps its class
 * (so `instanceof` still answers the same) and loses everything but its
 * name, its cleaned message, its frames and the kept fields. A thrown text
 * is cleaned; a thrown function or any other object keeps a name, a message
 * and the kept fields; a symbol gives its kind and not its text; a number, a
 * yes-or-no or nothing is given back.
 *
 * Every field is set on the copy itself, never through the class: a class
 * may give `name` or `code` as a getter with no setter (every `DOMException`
 * does), and a plain assignment to such a field throws.
 */
function cleanCause(cause: unknown, depth = 0): unknown {
  if (typeof cause === "string") return scrub(cause);
  if (typeof cause === "symbol") return "symbol";
  if (cause === null || (typeof cause !== "object" && typeof cause !== "function")) return cause;
  const from = cause as Record<string, unknown>;
  const rawMessage = typeof from.message === "string" ? from.message : "";
  const message = scrub(rawMessage);
  const name = typeof from.name === "string" ? scrub(from.name).slice(0, 60) || "Error" : "Error";
  if (!(cause instanceof Error)) {
    const plain: Record<string, unknown> = { name, message };
    keepFields(from, plain);
    return plain;
  }
  const copy = Object.create(Object.getPrototypeOf(cause) as object) as object;
  hidden(copy, "name", name);
  hidden(copy, "message", message);
  hidden(copy, "stack", [`${name}: ${message}`, ...frames(cause.stack, rawMessage)].join("\n"));
  keepFields(from, copy);
  if (depth < 3 && cause.cause !== undefined) hidden(copy, "cause", safely(() => cleanCause(cause.cause, depth + 1)));
  return copy;
}

/**
 * Run a cleaning step that must not throw. A cause can be anything (a field
 * that throws when read, a revoked proxy), and an error thrown from inside
 * the cleaning would take the place of the database's own error, and could
 * carry anything. What cannot be read is replaced by a bare stand-in.
 */
function safely(clean: () => unknown): unknown {
  try {
    return clean();
  } catch {
    return { ...UNREADABLE };
  }
}

/**
 * Take the values out of a query builder wrapper, in place, and give it back.
 * Anything else is given back untouched.
 */
export function withoutValues(error: unknown): unknown {
  if (!(error instanceof DrizzleQueryError)) return error;
  const before = error.message;
  const after = safeMessage(error.query);
  error.message = after;
  error.params = [];
  if (typeof error.stack === "string") {
    error.stack = error.stack.includes(before)
      ? // A function, not a text: in a replacement text "$&" means "what was
        // matched", and a question can hold those two characters, which would
        // write the old message, values and all, back in. Workers keep a
        // stack's first line as it was when the error was made, so there this
        // is the branch every database error takes.
        error.stack.replace(before, () => after)
      : // A stack that does not repeat the message as it was: keep only the
        // lines that are frames, so no copy of the values can survive.
        [`${error.name}: ${after}`, ...frames(error.stack, after)].join("\n");
  }
  if (error.cause !== undefined) error.cause = safely(() => cleanCause(error.cause)) as Error;
  return error;
}

/** The fields by which a database error that is not the wrapper is known. */
const VALUE_FIELDS = ["parameters", "args", "detail", "where", "query", "hint", "internal_query"];

/**
 * Clean an error on its way out of a transaction.
 *
 * Two roads leave a transaction without passing the query builder's wrapper.
 * The client library keeps the first refusal of a transaction for itself and
 * throws that raw error when the body carries on after catching it; and
 * COMMIT and ROLLBACK are sent by the client library, so a refusal of those
 * is never wrapped. A raw database error holds the values (`cleanCause` says
 * where). The wrapper is cleaned as always; a raw database error becomes a
 * clean copy of itself; anything else (the app's own error, a rollback asked
 * for by the body) is handed on untouched.
 */
export function leavingTransaction(error: unknown): unknown {
  try {
    if (error instanceof DrizzleQueryError) return withoutValues(error);
    if (error !== null && typeof error === "object" && VALUE_FIELDS.some((field) => Object.hasOwn(error, field)))
      return cleanCause(error);
    return error;
  } catch {
    return new Error("database error (it could not be cleaned, so it is not shown)");
  }
}

type AnyFunction = (...args: unknown[]) => unknown;

/**
 * The same client, with `leavingTransaction` on the two doors a transaction
 * leaves by: `begin` and `savepoint` (the client handed to the body is
 * wrapped the same way, for a savepoint inside it).
 */
export function withCleanTransactions<C extends object>(client: C): C {
  return new Proxy(client, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop);
      if (typeof value !== "function" || (prop !== "begin" && prop !== "savepoint")) return value;
      const call = value as AnyFunction;
      return (...args: unknown[]) => {
        const body = args.pop() as (tx: object) => unknown;
        const inside = (tx: object) => body(withCleanTransactions(tx));
        return Promise.resolve(call.apply(target, [...args, inside])).then(undefined, (error: unknown) => {
          throw leavingTransaction(error);
        });
      };
    },
  });
}

type QueryWithCache = (this: unknown, ...args: unknown[]) => Promise<unknown>;
const MARK = Symbol.for("obr.valuesKeptOutOfErrors");

/**
 * Wrap the query builder once, for the whole process. Safe to call again.
 * Says whether the wrap is in place.
 */
export function keepValuesOutOfErrors(): boolean {
  const proto = PgPreparedQuery.prototype as unknown as Record<PropertyKey, unknown>;
  if (proto[MARK]) return true;
  const original = proto.queryWithCache;
  if (typeof original !== "function") return false;
  const wrapped: QueryWithCache = async function (this: unknown, ...args: unknown[]) {
    try {
      return await (original as QueryWithCache).apply(this, args);
    } catch (e) {
      // Never the error as it came, even if the cleaning itself fails.
      let clean: unknown;
      try {
        clean = withoutValues(e);
      } catch {
        clean = new Error("database error (it could not be cleaned, so it is not shown)");
      }
      throw clean;
    }
  };
  proto.queryWithCache = wrapped;
  proto[MARK] = true;
  return true;
}
