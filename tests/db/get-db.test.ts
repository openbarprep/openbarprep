import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { getDb as GetDb } from "@/lib/db";

/** Where `getDb()` parks the development client. Deleting it is how a test
 * starts from a process that has never opened one. */
type DevGlobal = typeof globalThis & {
  __openbarreviewDb?: { url: string; db: ReturnType<typeof GetDb> };
};

function forgetDevClient() {
  delete (globalThis as DevGlobal).__openbarreviewDb;
}

const cloudflare = vi.hoisted(() => ({ env: null as unknown }));

// The deployed worker reaches the database through a Hyperdrive binding, which
// exists only there. Standing in for it here is the whole point of these tests:
// the binding decides which of the two lifetimes `getDb()` uses.
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: () => {
    if (cloudflare.env === null) throw new Error("no cloudflare context");
    return { env: cloudflare.env };
  },
}));

describe("getDb with DATABASE_URL unset", () => {
  let saved: string | undefined;

  beforeEach(() => {
    cloudflare.env = null;
    saved = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    forgetDevClient();
    vi.resetModules();
  });

  afterEach(() => {
    if (saved === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
  });

  // The build imports this module (through any route that touches the database)
  // with no DATABASE_URL set. Importing must stay free; only a real query may
  // complain about the missing connection string.
  it("imports without throwing", async () => {
    const mod = await import("@/lib/db");
    expect(typeof mod.getDb).toBe("function");
  });

  it("throws only when called", async () => {
    const { getDb } = await import("@/lib/db");
    expect(() => getDb()).toThrow("DATABASE_URL missing");
  });
});

describe("getDb and the connection's lifetime", () => {
  let saved: string | undefined;

  beforeEach(() => {
    cloudflare.env = null;
    saved = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://u:p@localhost:5432/db";
    forgetDevClient();
    vi.resetModules();
  });

  afterEach(() => {
    if (saved === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
  });

  // Off Workers there is one process and one client, as there always was,
  // with the pool size it always had.
  it("reuses one client, pooled at 5, when this is not a worker", async () => {
    const { getDb } = await import("@/lib/db");
    expect(getDb()).toBe(getDb());
    expect(getDb().$client.options.max).toBe(5);
  });

  // On Workers it must not: a socket opened during one request may not be
  // written to during the next. A module-level client is exactly the bug that
  // hung every database request on the deployed worker — the runtime threw
  // "Cannot perform I/O on behalf of a different request", postgres.js never
  // settled the promise, and Cloudflare killed the request. Two separate
  // requests must therefore never be handed the same client.
  //
  // What this pins and what it does not: vitest runs outside any React render,
  // so `cache()` memoises nothing here and every call builds a client. That is
  // the safe direction — a fresh client is never a stale one — and it is all
  // this asserts. The sharing *within* one render is React's behaviour, not
  // this module's, and is deliberately not claimed by a test that could not
  // tell the difference.
  it("builds a separate client per call outside a render, never one shared", async () => {
    cloudflare.env = {
      HYPERDRIVE: { connectionString: "postgresql://u:p@localhost:5432/db" },
    };
    const { getDb } = await import("@/lib/db");
    expect(getDb()).not.toBe(getDb());
  });

  // A pool of one, because a request may hold more than one client: `cache()`
  // is only guaranteed inside a render, so a Server Action that reaches
  // `getDb()` twice opens two. Cloudflare allows six outbound connections per
  // request, and at the old `max: 5` three such clients would be over it —
  // the connection that tipped past six would simply never open. The queries
  // are sequential, so one is enough. `prepare`/`fetch_types` are here too
  // because the pooler needs them off and a client built without them fails
  // at the first query, not at construction.
  it("opens the Workers client with max 1, prepare off, fetch_types off", async () => {
    cloudflare.env = {
      HYPERDRIVE: { connectionString: "postgresql://u:p@localhost:5432/db" },
    };
    const { getDb } = await import("@/lib/db");
    const options = getDb().$client.options;
    expect(options.max).toBe(1);
    expect(options.prepare).toBe(false);
    expect(options.fetch_types).toBe(false);
  });

  // On Workers `getDb()` answers one question — "is this a worker?" — and then
  // always builds per request. It must not fall through to the module-level
  // client when the binding is missing: that client is the hang, and a worker
  // whose binding had gone would go straight back to it.
  it("stays per-request on Workers with no binding, using DATABASE_URL", async () => {
    cloudflare.env = {};
    const { getDb } = await import("@/lib/db");
    const first = getDb();
    expect(getDb()).not.toBe(first);
    expect(first.$client.options.max).toBe(1);
  });

  // And with neither, it says so rather than hanging or reaching for the
  // module-level client.
  it("throws on Workers with neither a binding nor DATABASE_URL", async () => {
    cloudflare.env = {};
    delete process.env.DATABASE_URL;
    const { getDb } = await import("@/lib/db");
    expect(() => getDb()).toThrow(/neither a HYPERDRIVE binding nor DATABASE_URL/);
  });

  // And the binding wins over the environment variable, or the deployed worker
  // would quietly go back to opening its own sockets to Supabase.
  it("prefers the Hyperdrive binding over DATABASE_URL", async () => {
    const { getDb } = await import("@/lib/db");
    const viaEnv = getDb();
    vi.resetModules();
    cloudflare.env = {
      HYPERDRIVE: { connectionString: "postgresql://u:p@localhost:5432/db" },
    };
    const { getDb: getDbOnWorkers } = await import("@/lib/db");
    expect(getDbOnWorkers()).not.toBe(viaEnv);
  });
});

/**
 * `next dev` recompiles this module on every edit, and a client parked in a
 * module-level `let` goes with the old copy while its sockets stay open.
 * `vi.resetModules()` plus a second import is that reload: the module is a new
 * one, the `let` in it is null, and only something outside the module can
 * carry the client across.
 */
describe("getDb under a development hot reload", () => {
  let saved: string | undefined;

  beforeEach(() => {
    cloudflare.env = null;
    saved = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://u:p@localhost:5432/db";
    forgetDevClient();
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    forgetDevClient();
    if (saved === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved;
  });

  it("hands the same client to a re-evaluated module in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const first = (await import("@/lib/db")).getDb();
    vi.resetModules();
    const second = (await import("@/lib/db")).getDb();
    expect(second).toBe(first);
  });

  // In production the module is evaluated once, so the module-level client is
  // already a singleton and nothing is parked on `globalThis` — a global that
  // outlives nothing is a global for nothing.
  it("parks nothing on globalThis in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { getDb } = await import("@/lib/db");
    expect(getDb()).toBe(getDb());
    expect((globalThis as DevGlobal).__openbarreviewDb).toBeUndefined();
  });

  // The other thing that happens during development is editing `.env.local`,
  // and `globalThis` outlives that too. A client kept under no key at all
  // would go on talking to the old database until the server was restarted —
  // which is a worse bug than the leak this cache exists to fix, because it is
  // silent. So the string it was built for is kept with it, and a string that
  // no longer matches is not a hit.
  it("rebuilds when DATABASE_URL changed under the reload", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const first = (await import("@/lib/db")).getDb();

    process.env.DATABASE_URL = "postgresql://u:p@localhost:5432/other";
    vi.resetModules();
    const second = (await import("@/lib/db")).getDb();

    expect(second).not.toBe(first);
    expect(second.$client.options.database).toBe("other");
    // And the new one is what is parked, so the third call is not a third
    // client.
    expect((await import("@/lib/db")).getDb()).toBe(second);
  });
});
