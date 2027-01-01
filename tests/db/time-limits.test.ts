/**
 * Time limits on the database client (December audit, BE-13): 5 seconds to
 * connect, 10 seconds for one question.
 *
 * The limit on a question is a timer in this process, not a database setting
 * (`src/lib/db/limits.ts` says why), so it can be tested with no database at
 * all. What stands in for one here is a few lines on a local socket that
 * speak just enough of the Postgres protocol for the real client library
 * (postgres.js) and the real query builder (drizzle) to connect and ask:
 *
 * - `answers`: says "ready" to every connection and answers every question
 *   at once, except one that holds a word on its `never` list, which it
 *   never answers (the slow or stuck database);
 * - `silent`: accepts the connection and never says anything (the database
 *   that cannot be reached past the socket).
 *
 * The limiter is tested with short limits, so the file runs in about a
 * second; the real numbers and their place in `getDb()` are pinned at the
 * end.
 */
import net from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import { sql } from "drizzle-orm";
import {
  CONNECT_LIMIT_SECONDS,
  QUERY_LIMIT_MS,
  QueryTimeoutError,
  withTimeLimit,
} from "@/lib/db/limits";

/* ── a stand-in for Postgres ───────────────────────────────────────────── */

const int32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeInt32BE(n);
  return b;
};
/** One protocol message: a letter, the length, the body. */
const message = (type: string, body: Buffer) =>
  Buffer.concat([Buffer.from(type), int32(body.length + 4), body]);
/** "Ready for the next question." */
const ready = () => message("Z", Buffer.from("I"));
/** "Done", with no rows. */
const done = () => message("C", Buffer.from("SELECT 0\0"));
/** The answers to the steps after "parse": describe, bind, run, "that is all". */
const STEPS: Record<string, () => Buffer> = {
  D: () => Buffer.concat([message("t", Buffer.alloc(2)), message("n", Buffer.alloc(0))]),
  B: () => message("2", Buffer.alloc(0)),
  E: done,
  S: ready,
};

type Fake = { url: string; questions: string[]; close: () => Promise<void> };

async function fakePostgres(kind: "answers" | "silent", never: string[] = []): Promise<Fake> {
  const sockets = new Set<net.Socket>();
  const questions: string[] = [];
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    if (kind === "silent") return;

    let started = false;
    let stuck = false;
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (!started) {
          // The opening message has no letter: a length, then the settings.
          if (buffer.length < 4 || buffer.length < buffer.readInt32BE(0)) return;
          buffer = buffer.subarray(buffer.readInt32BE(0));
          started = true;
          // "You are in" (no password asked), then "ready".
          socket.write(Buffer.concat([message("R", int32(0)), ready()]));
          continue;
        }
        if (buffer.length < 5 || buffer.length < 1 + buffer.readInt32BE(1)) return;
        const type = String.fromCharCode(buffer[0]);
        const end = 1 + buffer.readInt32BE(1);
        const body = buffer.subarray(5, end).toString("utf8");
        buffer = buffer.subarray(end);
        if (type === "Q") {
          // A question sent whole (every question the site's code asks here).
          const question = body.replace(/\0$/, "").trim();
          questions.push(question);
          if (never.some((word) => question.includes(word))) continue;
          socket.write(Buffer.concat([done(), ready()]));
        } else if (type === "P") {
          // A question sent in steps, which is how the library sends its own
          // "commit": parse, describe, bind, run, then "that is all".
          const question = body.split("\0")[1] ?? "";
          questions.push(question);
          stuck = never.some((word) => question.includes(word));
          if (!stuck) socket.write(message("1", Buffer.alloc(0)));
        } else if (!stuck && type in STEPS) {
          socket.write(STEPS[type]());
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as net.AddressInfo;
  return {
    url: `postgresql://reader:not-a-real-password@127.0.0.1:${port}/db`,
    questions,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

/** Everything a test opened, closed after it. */
const opened: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of opened.splice(0).reverse()) await close().catch(() => {});
});

async function open(kind: "answers" | "silent", never: string[] = []) {
  const fake = await fakePostgres(kind, never);
  opened.push(fake.close);
  return fake;
}

/** A real postgres.js client, with the options the site uses. */
function client(url: string, connectSeconds = 5) {
  const made = postgres(url, {
    prepare: false,
    fetch_types: false,
    max: 1,
    connect_timeout: connectSeconds,
  });
  opened.push(() => made.end({ timeout: 0 }));
  return made;
}

/** How long a promise took to fail, and with what. */
async function failure(run: () => PromiseLike<unknown>) {
  const from = Date.now();
  try {
    await run();
  } catch (error) {
    return { error: error as Error & { code?: string }, ms: Date.now() - from };
  }
  throw new Error("expected a failure, got an answer");
}

const LIMIT = 150;

/* ── the limiter, on the real client library ───────────────────────────── */

describe("the limit on one question", () => {
  it("a question answered in time comes back as it always did", async () => {
    const fake = await open("answers");
    const giveUp = vi.fn();
    const limited = withTimeLimit(client(fake.url), LIMIT, giveUp);

    expect(await limited.unsafe("select 1")).toEqual([]);
    // The form the query builder uses for most reads.
    expect(await limited.unsafe("select 2").values()).toEqual([]);
    expect(fake.questions).toEqual(["select 1", "select 2"]);
    // The clock was stopped: nothing fires after the limit has passed.
    await new Promise((resolve) => setTimeout(resolve, LIMIT * 2));
    expect(giveUp).not.toHaveBeenCalled();
  });

  it("a question that gets no answer is rejected at the limit, not left hanging", async () => {
    const fake = await open("answers", ["pg_sleep"]);
    const giveUp = vi.fn();
    const limited = withTimeLimit(client(fake.url), LIMIT, giveUp);

    const { error, ms } = await failure(() => limited.unsafe("select pg_sleep(60)"));
    expect(error).toBeInstanceOf(QueryTimeoutError);
    expect(error.name).toBe("QueryTimeoutError");
    expect(error.code).toBe("QUERY_TIMEOUT");
    expect(error.message).toBe("no answer from the database within 0.15 seconds");
    expect(ms).toBeGreaterThanOrEqual(LIMIT - 20);
    expect(ms).toBeLessThan(LIMIT + 1500);
    // The database did get the question: this was a slow answer, not a lost one.
    expect(fake.questions).toEqual(["select pg_sleep(60)"]);
    expect(giveUp).toHaveBeenCalledTimes(1);
  });

  it("awaited twice, it is still one question and one clock", async () => {
    const fake = await open("answers", ["pg_sleep"]);
    const giveUp = vi.fn();
    const limited = withTimeLimit(client(fake.url), LIMIT, giveUp);

    const question = limited.unsafe("select pg_sleep(60)").values();
    const both = await Promise.allSettled([question, question]);
    expect(both.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(fake.questions).toHaveLength(1);
    expect(giveUp).toHaveBeenCalledTimes(1);
  });

  it("the database's own refusal still arrives as itself", async () => {
    const fake = await open("answers");
    const giveUp = vi.fn();
    const made = client(fake.url);
    const limited = withTimeLimit(made, LIMIT, giveUp);
    await limited.unsafe("select 1");
    await made.end({ timeout: 0 });

    const { error } = await failure(() => limited.unsafe("select 1"));
    expect(error).not.toBeInstanceOf(QueryTimeoutError);
    expect(error.code).toBe("CONNECTION_ENDED");
    expect(giveUp).not.toHaveBeenCalled();
  });
});

describe("the limit on a transaction", () => {
  it("a transaction that goes through is untouched", async () => {
    const fake = await open("answers");
    const limited = withTimeLimit(client(fake.url), LIMIT, vi.fn());
    const result = await limited.begin(async (tx) => {
      await tx.unsafe("select 1");
      return "kept";
    });
    expect(result).toBe("kept");
    expect(fake.questions).toEqual(["begin", "select 1", "commit"]);
  });

  it("a question inside it is held to the limit", async () => {
    const fake = await open("answers", ["pg_sleep"]);
    const made = client(fake.url);
    // What the worker does when a limit is reached: close the client.
    const giveUp = vi.fn(() => void made.end({ timeout: 0 }).catch(() => {}));
    const limited = withTimeLimit(made, LIMIT, giveUp);

    const { error, ms } = await failure(() =>
      limited.begin(async (tx) => {
        await tx.unsafe("select pg_sleep(60)");
      }),
    );
    expect(ms).toBeLessThan(LIMIT + 1500);
    expect(giveUp).toHaveBeenCalled();
    // Never committed.
    expect(fake.questions).not.toContain("commit");
    expect(error).toBeInstanceOf(Error);
  });

  it("and so are its first and last words, which the library sends itself", async () => {
    for (const stuck of ["begin", "commit"]) {
      const fake = await open("answers", [stuck]);
      const giveUp = vi.fn();
      const limited = withTimeLimit(client(fake.url), LIMIT, giveUp);
      const { error, ms } = await failure(() =>
        limited.begin(async (tx) => {
          await tx.unsafe("select 1");
        }),
      );
      expect(error, stuck).toBeInstanceOf(QueryTimeoutError);
      expect(ms, stuck).toBeLessThan(LIMIT + 1500);
      expect(giveUp, stuck).toHaveBeenCalledTimes(1);
    }
  });
});

describe("the limit on connecting", () => {
  it("a database that never says ready fails at the connect limit, and is given up on", async () => {
    const fake = await open("silent");
    const giveUp = vi.fn();
    // A fifth of a second to connect, and a question limit far beyond it:
    // what ends this wait is the connect limit.
    const limited = withTimeLimit(client(fake.url, 0.2), 30_000, giveUp);

    const { error, ms } = await failure(() => limited.unsafe("select 1"));
    expect(error.code).toBe("CONNECT_TIMEOUT");
    expect(ms).toBeGreaterThanOrEqual(150);
    expect(ms).toBeLessThan(2000);
    expect(giveUp).toHaveBeenCalledTimes(1);
  });
});

/* ── where the limits sit in `getDb()` ─────────────────────────────────── */

const cloudflare = vi.hoisted(() => ({ env: null as unknown }));
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: () => {
    if (cloudflare.env === null) throw new Error("no cloudflare context");
    return { env: cloudflare.env };
  },
}));

describe("getDb() and the limits", () => {
  const saved = process.env.DATABASE_URL;
  afterEach(() => {
    cloudflare.env = null;
    if (saved === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
    delete (globalThis as { __openbarreviewDb?: unknown }).__openbarreviewDb;
    vi.doUnmock("@/lib/db/limits");
    vi.resetModules();
  });

  /** What the query builder's own error is wrapped around. */
  const causeOf = (error: unknown) => (error as { cause?: unknown }).cause;
  /** The limit's error, by its marks: each fresh copy of the module has its own class. */
  const TIMED_OUT = {
    name: "QueryTimeoutError",
    code: "QUERY_TIMEOUT",
    message: "no answer from the database within 0.15 seconds",
  };

  /** `getDb` with the question limit shortened, so the test need not wait 10 seconds. */
  async function getDbWithShortLimit() {
    vi.resetModules();
    vi.doMock("@/lib/db/limits", async (original) => ({
      ...(await original<typeof import("@/lib/db/limits")>()),
      QUERY_LIMIT_MS: LIMIT,
    }));
    return (await import("@/lib/db")).getDb;
  }

  it("the numbers: 5 seconds to connect, 10 seconds for one question", () => {
    expect(CONNECT_LIMIT_SECONDS).toBe(5);
    expect(QUERY_LIMIT_MS).toBe(10_000);
  });

  it("both clients are opened with the connect limit", async () => {
    vi.resetModules();
    process.env.DATABASE_URL = "postgresql://u:p@localhost:5432/db";
    const { getDb } = await import("@/lib/db");
    // Off the worker, then on it. Neither connects: nothing is asked.
    expect(getDb().$client.options.connect_timeout).toBe(5);
    cloudflare.env = { HYPERDRIVE: { connectionString: "postgresql://u:p@localhost:5432/db" } };
    expect(getDb().$client.options.connect_timeout).toBe(5);
  });

  it("on the worker: a slow question fails at the limit, and the rest of the visit's fail at once", async () => {
    const fake = await open("answers", ["pg_sleep"]);
    const getDb = await getDbWithShortLimit();
    cloudflare.env = { HYPERDRIVE: { connectionString: fake.url } };
    const db = getDb();
    opened.push(() => db.$client.end({ timeout: 0 }));

    // The query builder wraps what the client throws; the limit is its cause.
    const slow = await failure(() => db.execute(sql`select pg_sleep(60)`));
    expect(causeOf(slow.error)).toMatchObject(TIMED_OUT);
    expect(slow.ms).toBeGreaterThanOrEqual(LIMIT - 20);
    expect(slow.ms).toBeLessThan(LIMIT + 1500);

    // The client belonged to this one visit and is closed: no second wait.
    const next = await failure(() => db.execute(sql`select 1`));
    expect(causeOf(next.error)).toMatchObject({ code: "CONNECTION_ENDED" });
    expect(next.ms).toBeLessThan(100);
    expect(fake.questions).toEqual(["select pg_sleep(60)"]);
  });

  it("on the worker: a question answered in time, and a transaction, still work", async () => {
    const fake = await open("answers");
    const getDb = await getDbWithShortLimit();
    cloudflare.env = { HYPERDRIVE: { connectionString: fake.url } };
    const db = getDb();
    opened.push(() => db.$client.end({ timeout: 0 }));

    await db.execute(sql`select 1`);
    await db.transaction(async (tx) => {
      await tx.execute(sql`select 2`);
    });
    expect(fake.questions).toEqual(["select 1", "begin", "select 2", "commit"]);
  });

  it("off the worker: the shared client is left open, and answers the next visit", async () => {
    const fake = await open("answers", ["pg_sleep"]);
    const getDb = await getDbWithShortLimit();
    process.env.DATABASE_URL = fake.url;
    const db = getDb();
    opened.push(() => db.$client.end({ timeout: 0 }));
    // Five connections, as always: the stuck one keeps one of them busy.
    expect(db.$client.options.max).toBe(5);

    const slow = await failure(() => db.execute(sql`select pg_sleep(60)`));
    expect(causeOf(slow.error)).toMatchObject(TIMED_OUT);
    await db.execute(sql`select 1`);
    expect(fake.questions).toEqual(["select pg_sleep(60)", "select 1"]);
  });
});
