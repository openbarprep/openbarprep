/**
 * No value sent with a question is ever in a database error
 * (`src/lib/db/safe-errors.ts`).
 *
 * The real query builder (drizzle) runs over a stand-in for the client
 * library (postgres.js) that refuses every statement, the way a database
 * error reaches the site. What comes out must keep the question and the
 * database's own error, and hold none of the values: not in the message,
 * not in `params`, not in the stack, not in what `console.error` would print.
 */
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { PgPreparedQuery } from "drizzle-orm/pg-core";
import { and, eq, sql } from "drizzle-orm";
import { pgSchema, text, uuid } from "drizzle-orm/pg-core";
import {
  VALUES_REMOVED,
  keepValuesOutOfErrors,
  leavingTransaction,
  withCleanTransactions,
  withoutValues,
} from "@/lib/db/safe-errors";
import { errorLine } from "@/lib/log";

const USER = "6f1c2a9e-3b7d-4e21-9a55-0c8d7e1f2b34";
const SECRET_ANSWER = "a value no log may hold";

const app = pgSchema("app");
const attempts = app.table("question_attempts", {
  userId: uuid("user_id").notNull(),
  course: text("course").notNull(),
  note: text("note"),
});

/**
 * The database's own error, as postgres.js throws it: the values hang on it
 * as hidden fields that cannot be deleted (`postgres/src/connection.js`), and
 * the database quotes them in `detail` and `where`.
 */
class PostgresError extends Error {
  name = "PostgresError";
  code = "57014";
  severity = "ERROR";
  table_name = "question_attempts";
  detail = `Failing row contains (${USER}, null, ${SECRET_ANSWER}).`;
  where = `unnamed portal parameter $1 = '${USER}'`;
  constructor(message: string) {
    super(message);
    Object.defineProperties(this, {
      query: { value: `select '${SECRET_ANSWER}'`, enumerable: false },
      parameters: { value: [USER, SECRET_ANSWER], enumerable: false },
      args: { value: [USER, SECRET_ANSWER], enumerable: false },
    });
  }
}

/** A client library stand-in that refuses every statement. */
function refusingDb() {
  const client = {
    options: { parsers: {}, serializers: {} },
    unsafe() {
      const failed = Promise.reject(new PostgresError("canceling statement due to statement timeout"));
      failed.catch(() => {});
      return Object.assign(failed, { values: () => failed });
    },
    async begin(body: (tx: unknown) => unknown) {
      return body(client);
    },
  };
  return drizzle(client as never);
}

async function caught(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (e) {
    return e;
  }
  throw new Error("expected the question to fail");
}

function expectNoValues(e: unknown) {
  expect(e).toBeInstanceOf(DrizzleQueryError);
  const err = e as DrizzleQueryError;
  for (const text of [
    err.message,
    String(err.stack),
    inspect(err, { depth: 6 }),
    // Hidden fields too: the client library hangs the values on its error there.
    inspect(err, { depth: 6, showHidden: true }),
    JSON.stringify(err),
    JSON.stringify(err.params),
    String((err.cause as Error | undefined)?.stack),
  ]) {
    expect(text).not.toContain(USER);
    expect(text).not.toContain(SECRET_ANSWER);
  }
  expect(err.params).toEqual([]);
  expect(err.message).toContain(`params: ${VALUES_REMOVED}`);
  expect(err.message.startsWith("Failed query: ")).toBe(true);
  // The question stays, with its places for values.
  expect(err.query).toContain("question_attempts");
  expect(err.message).toContain("$1");
  // Behind it: a clean copy of the database's own error. Same class, its
  // name, its code and the table's name; none of the fields that hold values.
  const cause = err.cause as unknown as Record<string, unknown>;
  expect(cause).toBeInstanceOf(PostgresError);
  expect(cause.name).toBe("PostgresError");
  expect(cause.code).toBe("57014");
  expect(cause.table_name).toBe("question_attempts");
  expect(cause.message).toBe("canceling statement due to statement timeout");
  for (const field of ["detail", "where", "query", "parameters", "args"]) expect(cause[field], field).toBeUndefined();
}

describe("the query builder's errors hold no values", () => {
  it("is in place, and calling it again changes nothing", () => {
    expect(keepValuesOutOfErrors()).toBe(true);
    const once = (PgPreparedQuery.prototype as unknown as { queryWithCache: unknown }).queryWithCache;
    expect(keepValuesOutOfErrors()).toBe(true);
    expect((PgPreparedQuery.prototype as unknown as { queryWithCache: unknown }).queryWithCache).toBe(once);
  });

  it("a select", async () => {
    keepValuesOutOfErrors();
    const db = refusingDb();
    expectNoValues(
      await caught(() =>
        db.select().from(attempts).where(and(eq(attempts.userId, USER), eq(attempts.course, "mpre"))),
      ),
    );
  });

  it("an insert", async () => {
    keepValuesOutOfErrors();
    const db = refusingDb();
    expectNoValues(
      await caught(() => db.insert(attempts).values({ userId: USER, course: "mpre", note: SECRET_ANSWER })),
    );
  });

  it("raw SQL with a value, and a question inside a transaction", async () => {
    keepValuesOutOfErrors();
    const db = refusingDb();
    expectNoValues(
      await caught(() => db.execute(sql`select * from app.question_attempts where user_id = ${USER}`)),
    );
    expectNoValues(
      await caught(() =>
        db.transaction((tx) => tx.update(attempts).set({ note: SECRET_ANSWER }).where(eq(attempts.userId, USER))),
      ),
    );
  });

  it("the log line still names the database's own error", async () => {
    keepValuesOutOfErrors();
    const db = refusingDb();
    const e = await caught(() => db.select().from(attempts).where(eq(attempts.userId, USER)));
    expect(errorLine("page.misses", e)).toBe(
      "[obr-error] action=page.misses name=PostgresError code=57014 message=canceling statement due to statement timeout",
    );
  });
});

describe("what stands behind the wrapper", () => {
  it("a database message that quotes a value is cleaned, in the message and in the stack", () => {
    const cause = new PostgresError(`invalid input syntax for type uuid: "${SECRET_ANSWER}"`);
    const e = withoutValues(new DrizzleQueryError("select $1", [USER], cause)) as DrizzleQueryError;
    const behind = e.cause as Error;
    expect(behind.message).toBe("invalid input syntax for type uuid: [removed]");
    expect(String(behind.stack)).not.toContain(SECRET_ANSWER);
    expect(inspect(e, { depth: 6, showHidden: true })).not.toContain(SECRET_ANSWER);
    expect(errorLine("page.misses", e)).toBe(
      "[obr-error] action=page.misses name=PostgresError code=57014 message=invalid input syntax for type uuid: [removed]",
    );
  });

  it("an error behind the error behind it is cleaned too, a few deep", () => {
    const inner = new PostgresError(`bad "${SECRET_ANSWER}"`);
    const outer = new Error(`could not save for ${USER}`, { cause: inner });
    const e = withoutValues(new DrizzleQueryError("select $1", [USER], outer)) as DrizzleQueryError;
    expect(inspect(e, { depth: 8, showHidden: true })).not.toContain(SECRET_ANSWER);
    expect(inspect(e, { depth: 8, showHidden: true })).not.toContain(USER);
    expect(((e.cause as Error).cause as Error).name).toBe("PostgresError");
  });

  it("a thrown text is cleaned, a thrown object keeps only its name, message and code", () => {
    const text = withoutValues(
      new DrizzleQueryError("select $1", [USER], `refused "${SECRET_ANSWER}"` as never),
    ) as DrizzleQueryError;
    expect(text.cause).toBe("refused [removed]");
    const thing = withoutValues(
      new DrizzleQueryError("select $1", [USER], { message: "no", code: "X1", body: SECRET_ANSWER } as never),
    ) as DrizzleQueryError;
    expect(thing.cause).toEqual({ name: "Error", message: "no", code: "X1" });
  });

  it("the site's own time-limit error comes through as itself", async () => {
    const { QueryTimeoutError } = await import("@/lib/db/limits");
    const e = withoutValues(
      new DrizzleQueryError("select $1", [USER], new QueryTimeoutError(10_000)),
    ) as DrizzleQueryError;
    expect(e.cause).toBeInstanceOf(QueryTimeoutError);
    expect((e.cause as Error).name).toBe("QueryTimeoutError");
    expect((e.cause as unknown as { code: string }).code).toBe("QUERY_TIMEOUT");
    expect(errorLine("page.misses", e)).toBe(
      "[obr-error] action=page.misses name=QueryTimeoutError code=QUERY_TIMEOUT message=no answer from the database within 10 seconds",
    );
  });
});

describe("hostile and odd things behind the wrapper never make the cleaning throw", () => {
  const cleaned = (cause: unknown) =>
    withoutValues(new DrizzleQueryError("select $1", [USER], cause as never)) as DrizzleQueryError;

  it("a cause whose class gives name and code by a getter with no setter (every DOMException)", () => {
    const e = cleaned(new DOMException("The operation was aborted", "AbortError"));
    const cause = e.cause as unknown as { name: string; message: string; code: number };
    expect(cause.name).toBe("AbortError");
    expect(cause.message).toBe("The operation was aborted");
    expect(cause.code).toBe(20);
    expect(e.cause).toBeInstanceOf(DOMException);
    expect(errorLine("page.misses", e)).toBe(
      "[obr-error] action=page.misses name=AbortError code=20 message=The operation was aborted",
    );
    class Fixed extends Error {
      get code() {
        return "E_FIXED";
      }
    }
    expect((cleaned(new Fixed("no")).cause as unknown as { code: string }).code).toBe("E_FIXED");
  });

  it("a field that throws when read, and a revoked proxy: a bare stand-in, and nothing of theirs", () => {
    const throwing = new PostgresError("x");
    Object.defineProperty(throwing, "message", {
      get() {
        throw new Error(`boom ${USER}`);
      },
    });
    const first = cleaned(throwing);
    expect(first.cause).toEqual({ name: "Error", message: "" });
    expect(inspect(first, { depth: 8, showHidden: true })).not.toContain(USER);

    const { proxy, revoke } = Proxy.revocable(new Error(USER), {});
    revoke();
    expect(cleaned(proxy).cause).toEqual({ name: "Error", message: "" });
  });

  it("a thrown function, a symbol, and numbers that are not small whole numbers", () => {
    const fn = Object.assign(function refused() {}, { detail: `Key (${USER})`, message: "reader@example.org", code: "X1" });
    expect(cleaned(fn).cause).toEqual({ name: "refused", message: "[removed]", code: "X1" });
    expect(cleaned(Symbol(USER)).cause).toBe("symbol");
    const odd = Object.assign(new PostgresError("no"), { code: Number.NaN, port: Infinity, errno: 4111111111111111 });
    const cause = cleaned(odd).cause as unknown as Record<string, unknown>;
    for (const field of ["code", "port", "errno"]) expect(cause[field], field).toBeUndefined();
    expect(cleaned(Object.assign(new Error("no"), { port: 5432, errno: -111 })).cause).toMatchObject({ port: 5432, errno: -111 });
  });

  it("the data type's name is kept under the client library's own spelling", () => {
    const cause = cleaned(Object.assign(new PostgresError("no"), { "data type_name": "citext" })).cause;
    expect((cause as unknown as Record<string, unknown>)["data type_name"]).toBe("citext");
  });

  it("a refused value with a line break, then spaces and 'at': not a frame", () => {
    const value = `not-a-uuid\n    at SECRETLINE reader@example.org ${USER}`;
    const cause = new PostgresError(`invalid input syntax for type uuid: "${value}"`);
    // Built the way an engine builds it: the whole message, then the frames.
    cause.stack = `PostgresError: ${cause.message}\n    at real (file.js:10:5)\n    at other (file.js:20:7)`;
    const e = cleaned(cause);
    const stack = String((e.cause as Error).stack);
    expect(stack).not.toContain("SECRETLINE");
    expect(stack).not.toContain(USER);
    expect(stack).toBe(
      "PostgresError: invalid input syntax for type uuid: [removed]\n    at real (file.js:10:5)\n    at other (file.js:20:7)",
    );
    expect(inspect(e, { depth: 8, showHidden: true })).not.toContain("SECRETLINE");
    // A value that even ends like a frame is gone with the message it sat in.
    const sly = new PostgresError(`bad "x\n    at ${USER} (a.js:1:2)"`);
    sly.stack = `PostgresError: ${sly.message}\n    at real (file.js:10:5)`;
    expect(String((cleaned(sly).cause as Error).stack)).not.toContain(USER);
  });
});

describe("an error leaving a transaction by the client library's own doors", () => {
  /**
   * A client library stand-in that does what postgres.js does: it keeps the
   * first refusal of a transaction and throws that raw error from `begin`
   * when the body carried on after catching it; or refuses COMMIT itself.
   */
  function transactionDb(mode: "body-catches" | "commit-refused") {
    let kept: unknown;
    const client = {
      options: { parsers: {}, serializers: {} },
      unsafe() {
        const failed =
          mode === "body-catches"
            ? Promise.reject((kept = new PostgresError("duplicate key value violates unique constraint")))
            : Promise.resolve(Object.assign([], { count: 0 }));
        failed.catch(() => {});
        return Object.assign(failed, { values: () => failed });
      },
      async begin(body: (tx: unknown) => unknown) {
        const out = await body(client);
        if (kept) throw kept;
        if (mode === "commit-refused") throw new PostgresError("insert or update violates foreign key constraint");
        return out;
      },
    };
    return drizzle(withCleanTransactions(client) as never);
  }

  for (const mode of ["body-catches", "commit-refused"] as const)
    it(`${mode}: a clean copy comes out, of the same class, with no value in it`, async () => {
      keepValuesOutOfErrors();
      const db = transactionDb(mode);
      const e = (await caught(() =>
        db.transaction(async (tx) => {
          try {
            await tx.insert(attempts).values({ userId: USER, course: "mpre", note: SECRET_ANSWER });
          } catch {
            // The body carries on.
          }
          return "done";
        }),
      )) as Record<string, unknown>;
      expect(e).toBeInstanceOf(PostgresError);
      expect(e.code).toBe("57014");
      for (const field of ["detail", "where", "query", "parameters", "args"]) expect(e[field], field).toBeUndefined();
      for (const text of [inspect(e, { depth: 8, showHidden: true }), JSON.stringify(e), String(e.stack)]) {
        expect(text).not.toContain(USER);
        expect(text).not.toContain(SECRET_ANSWER);
      }
    });

  it("hands the app's own error, and a rollback the body asked for, on untouched", () => {
    const own = new Error(`the app's own ${USER}`);
    expect(leavingTransaction(own)).toBe(own);
    expect(leavingTransaction("text")).toBe("text");
    expect(leavingTransaction(undefined)).toBe(undefined);
  });
});

describe("withoutValues", () => {
  it("a question that holds the two characters $& does not get its values back", () => {
    // Workers keep a stack's first line as it was when the error was made, so
    // there the "replace the old message" branch is the one that runs. Node
    // builds that line late; reading the stack first makes Node keep it too.
    const e = new DrizzleQueryError('select $1 as "a$&b"', [USER], new Error("x"));
    expect(String(e.stack)).toContain(USER);
    withoutValues(e);
    expect(String(e.stack)).not.toContain(USER);
    expect(e.message).toBe('Failed query: select $1 as "a$&b"\nparams: [removed]');
    expect(String(e.stack)).toContain('select $1 as "a$&b"');
  });


  it("leaves every other error alone", () => {
    const plain = new Error(`user ${USER}`);
    expect(withoutValues(plain)).toBe(plain);
    expect(plain.message).toBe(`user ${USER}`);
    expect(withoutValues("text")).toBe("text");
    expect(withoutValues(null)).toBe(null);
  });

  it("a stack that does not hold the message keeps no line at all: there is no telling where the message ends", () => {
    const e = new DrizzleQueryError("select $1", [USER], new Error("x"));
    e.stack = `Something else ${USER}\n    at one (a.js:1:1)\n${USER}\n    at two (b.js:2:2)`;
    withoutValues(e);
    expect(e.stack).toBe("Error: Failed query: select $1\nparams: [removed]");
  });
});

describe("getDb() puts it in place", () => {
  it("src/lib/db/index.ts calls it when it loads", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/lib/db/index.ts", "utf8");
    expect(source).toMatch(/^keepValuesOutOfErrors\(\);$/m);
    // And the client the query builder gets has the transaction doors cleaned, outermost.
    expect(source).toContain("drizzle(withCleanTransactions(withTimeLimit(client, QUERY_LIMIT_MS, giveUp)), { schema })");
  });
});
