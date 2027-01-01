/**
 * Stage 8 B, E4 (October audit F5-04): the limited database user.
 *
 * Migration 0007 adds `obr_app`, a login role that can reach the `app`
 * tables and nothing else, and `app.delete_auth_user`, the one locked door
 * into `auth` the app still needs. Nothing here touches a database: the
 * migration is read as text, and the account delete is run against a
 * stand-in client that records what it was asked to do.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { drizzleRepo } from "@/lib/study/repo-drizzle";

const root = join(__dirname, "..", "..");
type Journal = { entries: { idx: number; tag: string }[] };
const journal: Journal = JSON.parse(
  readFileSync(join(root, "drizzle", "meta", "_journal.json"), "utf8"),
);
const tag = journal.entries.find((e) => /app_role/.test(e.tag))?.tag;
const raw = tag ? readFileSync(join(root, "drizzle", `${tag}.sql`), "utf8") : "";
/** The statements without their comments, so a comment cannot pass or fail a rule. */
const sql = raw.replace(/--[^\n]*/g, "");

const USER_TABLES = [
  "profiles",
  "enrollments",
  "read_progress",
  "question_attempts",
  "sessions",
  "card_reviews",
  "plan_progress",
  "entitlements",
];

/**
 * Check round 1, finding 7. The table list above is typed by hand, so it
 * cannot notice a table added later. A new `app` table gets obr_app's table
 * rights from the default privileges in 0007, but NOT a row-level policy, and
 * with RLS on obr_app would then see none of its rows. These checks build the
 * list from drizzle's latest snapshot (what the schema really has) and look
 * through every migration, in journal order, for an obr_app grant and an
 * obr_app policy on each table.
 */
type Migration = { tag: string; sql: string };
type Gap = { table: string; missing: ("grant" | "policy")[] };

const metaDir = join(root, "drizzle", "meta");

/** The `app` tables in the newest `NNNN_snapshot.json`. */
function latestSnapshot(): { file: string; tables: string[] } {
  const files = readdirSync(metaDir)
    .map((f) => ({ f, n: f.match(/^(\d+)_snapshot\.json$/)?.[1] }))
    .filter((x): x is { f: string; n: string } => x.n !== undefined)
    .sort((a, b) => Number(a.n) - Number(b.n));
  const file = files.at(-1)!.f;
  const snap: { tables: Record<string, { schema: string; name: string }> } = JSON.parse(
    readFileSync(join(metaDir, file), "utf8"),
  );
  const tables = Object.values(snap.tables)
    .filter((t) => t.schema === "app")
    .map((t) => t.name);
  return { file, tables };
}

/** Every migration in journal order, comments removed. */
function allMigrations(): Migration[] {
  return [...journal.entries]
    .sort((a, b) => a.idx - b.idx)
    .map((e) => ({
      tag: e.tag,
      sql: readFileSync(join(root, "drizzle", `${e.tag}.sql`), "utf8").replace(/--[^\n]*/g, ""),
    }));
}

/** `app.x`, `"app"."x"` or `app."x"` -> `x`; anything outside `app` -> null. */
function appName(ref: string): string | null {
  const m = ref.trim().match(/^"?app"?\."?(\w+)"?$/);
  return m ? m[1] : null;
}

/**
 * For each table, is there (a) a grant that reaches obr_app and includes
 * SELECT, and (b) a policy TO obr_app? Order counts: a grant on a named table
 * or ALL TABLES must come after the table exists; default privileges count
 * only for tables created after them.
 */
function obrAppGaps(tables: string[], migrations: Migration[]): Gap[] {
  // One long text with each migration's start, so "before" and "after" are positions.
  const text = migrations.map((m) => m.sql).join("\n;\n");
  const created = new Map<string, number>();
  for (const m of text.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?("?app"?\."?\w+"?)/gi)) {
    const name = appName(m[1]);
    if (name && !created.has(name)) created.set(name, m.index!);
  }
  const reachesObrApp = (grantees: string) => /\bobr_app\b/.test(grantees);
  const hasSelect = (privs: string) => /\b(SELECT|ALL)\b/i.test(privs);

  const granted = new Set<string>();
  for (const m of text.matchAll(/(?<!PRIVILEGES[\s\S]{0,80})\bGRANT\s+([^;]*?)\s+ON\s+([^;]*?)\s+TO\s+([^;]*);/gi)) {
    const [, privs, target, grantees] = m;
    if (!reachesObrApp(grantees) || !hasSelect(privs)) continue;
    if (/^ALL TABLES IN SCHEMA "?app"?$/i.test(target.trim())) {
      for (const t of tables) if ((created.get(t) ?? Infinity) < m.index!) granted.add(t);
      continue;
    }
    if (/^(SCHEMA|ALL|FUNCTION|SEQUENCE)\b/i.test(target.trim())) continue;
    for (const ref of target.replace(/^TABLE\s+/i, "").split(",")) {
      const name = appName(ref);
      if (name && (created.get(name) ?? Infinity) < m.index!) granted.add(name);
    }
  }
  for (const m of text.matchAll(
    /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA "?app"?\s+GRANT\s+([^;]*?)\s+ON TABLES TO ([^;]*);/gi,
  )) {
    if (!reachesObrApp(m[2]) || !hasSelect(m[1])) continue;
    for (const t of tables) if ((created.get(t) ?? -1) > m.index!) granted.add(t);
  }

  const policed = new Set<string>();
  for (const m of text.matchAll(/CREATE POLICY\s+\S+\s+ON\s+("?app"?\."?\w+"?)[^;]*?\bTO\s+[^;]*?\bobr_app\b/gi)) {
    const name = appName(m[1]);
    if (name) policed.add(name);
  }
  // The loop form: DO $$ ... FOREACH t IN ARRAY ARRAY['a','b'] ... CREATE POLICY ... ON app.%I ... TO obr_app ... $$;
  for (const block of text.matchAll(/DO \$\$[\s\S]*?\$\$;/g)) {
    const body = block[0];
    if (!/CREATE POLICY[^']*ON app\.%I[^']*\bTO obr_app\b/.test(body)) continue;
    const list = body.match(/FOREACH \w+ IN ARRAY ARRAY\[([^\]]+)\]/);
    for (const n of list?.[1].split(",") ?? []) policed.add(n.trim().replace(/^'|'$/g, ""));
  }

  return tables
    .map((table) => ({
      table,
      missing: [
        ...(granted.has(table) ? [] : (["grant"] as const)),
        ...(policed.has(table) ? [] : (["policy"] as const)),
      ],
    }))
    .filter((g) => g.missing.length > 0);
}

describe("every app table in the latest snapshot is open to obr_app", () => {
  const { file, tables } = latestSnapshot();
  const migrations = allMigrations();

  it("reads the newest snapshot, the one that matches the last journal entry", () => {
    const last = Math.max(...journal.entries.map((e) => e.idx));
    expect(file).toBe(`${String(last).padStart(4, "0")}_snapshot.json`);
    expect(tables.length).toBeGreaterThan(0);
  });

  it("has an obr_app grant and an obr_app policy for every app table", () => {
    // A table listed here was added without the obr_app_all policy (and/or
    // grant) its migration needs; see the header of 0007_app_role.sql.
    expect(obrAppGaps(tables, migrations)).toEqual([]);
  });

  // The two checks below prove the check above can fail. Both run in memory:
  // no file is changed.
  it("reports a table that no migration grants or polices", () => {
    expect(obrAppGaps([...tables, "fake_table"], migrations)).toEqual([
      { table: "fake_table", missing: ["grant", "policy"] },
    ]);
  });

  it("reports a table added after 0007 that has the default grant but no policy", () => {
    const later: Migration = {
      tag: "9999_later",
      sql: 'CREATE TABLE "app"."later_table" ("id" uuid PRIMARY KEY NOT NULL);\nALTER TABLE app.later_table ENABLE ROW LEVEL SECURITY;',
    };
    expect(obrAppGaps([...tables, "later_table"], [...migrations, later])).toEqual([
      { table: "later_table", missing: ["policy"] },
    ]);
    const fixed: Migration = {
      ...later,
      sql: `${later.sql}\nCREATE POLICY obr_app_all ON app.later_table FOR ALL TO obr_app USING (true) WITH CHECK (true);`,
    };
    expect(obrAppGaps([...tables, "later_table"], [...migrations, fixed])).toEqual([]);
  });
});

/**
 * Check round 1, finding 12, widened after check round 2, note 6.
 *
 * Postgres lets PUBLIC run a new function or procedure, and a per-schema
 * `ALTER DEFAULT PRIVILEGES ... IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS FROM
 * PUBLIC` cannot change that (Postgres's ALTER DEFAULT PRIVILEGES page: it
 * "has no effect"). So: every function or procedure a migration creates must
 * be revoked from PUBLIC after it is created, and never granted back to
 * PUBLIC. In any schema, not only `app`: obr_app may use `public` too, and a
 * SECURITY DEFINER function there would run with its owner's rights. A name
 * with no schema lands in `public`.
 *
 * The migrations are read in order, as Postgres runs them:
 *  - CREATE [OR REPLACE] FUNCTION | PROCEDURE opens a routine to PUBLIC, also
 *    inside a DO block's string, whatever its body (`AS $$...$$`,
 *    `BEGIN ATOMIC ... END`, `RETURN ...`). A CREATE OR REPLACE counts as new:
 *    stricter than Postgres, which keeps the old rights, but it also covers a
 *    new overload made under an old name.
 *  - REVOKE ALL | EXECUTE ON FUNCTION | PROCEDURE | ROUTINE x(...) FROM a list
 *    that names PUBLIC shuts it, as does ON ALL FUNCTIONS | PROCEDURES |
 *    ROUTINES IN SCHEMA s. The same GRANT ... TO a list naming PUBLIC opens it
 *    again. `REVOKE GRANT OPTION FOR` shuts nothing.
 *  - DROP FUNCTION | PROCEDURE | ROUTINE forgets it.
 * Trigger functions are left out: Postgres will not let anyone call one
 * directly. Overloads of one name are not told apart.
 */
const ROUTINE_NAME = String.raw`"?\w+"?(?:\s*\.\s*"?\w+"?)?`;
const CREATE_ROUTINE = new RegExp(
  String.raw`\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\s+(${ROUTINE_NAME})\s*\(`,
  "gi",
);
/** Where a routine's header ends and its body begins. */
const BODY_START = /\bAS\b|\bBEGIN\s+ATOMIC\b|\bRETURN\b|;/i;
const CHANGE_RIGHTS =
  /\b(REVOKE|GRANT)\s+(?:ALL(?:\s+PRIVILEGES)?|EXECUTE)\s+ON\s+(?:(?:FUNCTION|PROCEDURE|ROUTINE)\s+([^;]*?)|ALL\s+(?:FUNCTIONS|PROCEDURES|ROUTINES)\s+IN\s+SCHEMA\s+([^;]*?))\s+(?:FROM|TO)\s+([^;]*)/gi;
const DROP_ROUTINE = /\bDROP\s+(?:FUNCTION|PROCEDURE|ROUTINE)\s+(?:IF\s+EXISTS\s+)?([^;]*)/gi;

/** `app.x`, `"app"."x"`, `x` -> `app.x`, `app.x`, `public.x`. */
function routineKey(ref: string): string {
  const parts = ref.replace(/["\s]/g, "").toLowerCase().split(".");
  return parts.length === 2 ? parts.join(".") : `public.${parts[0]}`;
}

/** `app.f(int, numeric(10,2)), g` -> the names, argument lists dropped. */
function routineNames(list: string): string[] {
  let flat = list.replace(/\b(?:CASCADE|RESTRICT)\b/gi, "");
  while (/\([^()]*\)/.test(flat)) flat = flat.replace(/\([^()]*\)/g, "");
  return flat
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "")
    .map(routineKey);
}

function routinesOpenToPublic(migrations: Migration[]): string[] {
  const known = new Map<string, { open: boolean; tag: string }>();
  for (const m of migrations) {
    const text = m.sql.replace(/\/\*[\s\S]*?\*\//g, " ");
    const steps: { at: number; run: () => void }[] = [];
    for (const c of text.matchAll(CREATE_ROUTINE)) {
      const after = text.slice(c.index + c[0].length);
      const end = after.search(BODY_START);
      const header = end === -1 ? after : after.slice(0, end);
      if (/\bRETURNS\s+(?:event_)?trigger\b/i.test(header)) continue;
      const key = routineKey(c[1]);
      steps.push({ at: c.index, run: () => known.set(key, { open: true, tag: m.tag }) });
    }
    for (const c of text.matchAll(CHANGE_RIGHTS)) {
      const [, verb, list, schemas, grantees] = c;
      if (!/\bPUBLIC\b/i.test(grantees)) continue;
      const open = verb.toUpperCase() === "GRANT";
      steps.push({
        at: c.index,
        run: () => {
          const keys =
            list !== undefined
              ? routineNames(list)
              : [...known.keys()].filter((k) =>
                  schemas!.split(",").some((s) => k.startsWith(`${s.replace(/["\s]/g, "").toLowerCase()}.`)),
                );
          for (const k of keys) {
            if (open || known.has(k)) known.set(k, { open, tag: m.tag });
          }
        },
      });
    }
    for (const c of text.matchAll(DROP_ROUTINE)) {
      steps.push({ at: c.index, run: () => routineNames(c[1]).forEach((k) => known.delete(k)) });
    }
    steps.sort((a, b) => a.at - b.at).forEach((s) => s.run());
  }
  return [...known].filter(([, r]) => r.open).map(([k, r]) => `${r.tag}: ${k}`);
}

describe("every callable function or procedure a migration makes is shut to PUBLIC", () => {
  const migrations = allMigrations();
  const later = (sql: string): Migration => ({ tag: "9999_later", sql });

  it("finds app.delete_auth_user and finds it revoked", () => {
    expect(migrations.some((m) => /FUNCTION app\.delete_auth_user/.test(m.sql))).toBe(true);
    expect(routinesOpenToPublic(migrations)).toEqual([]);
  });

  it("reports a later function that is not revoked from PUBLIC (in memory)", () => {
    const open = later(
      "CREATE OR REPLACE FUNCTION app.later_fn(x int) RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ select x $$;",
    );
    expect(routinesOpenToPublic([...migrations, open])).toEqual(["9999_later: app.later_fn"]);
    const fixed = later(`${open.sql}\nREVOKE ALL ON FUNCTION app.later_fn(int) FROM PUBLIC, anon, authenticated, service_role;`);
    expect(routinesOpenToPublic([...migrations, fixed])).toEqual([]);
  });

  // Check round 2, note 6: the forms the first version of this test missed,
  // and a few more. Each must be reported.
  it.each([
    ["a procedure", "CREATE PROCEDURE app.p1(x int) LANGUAGE sql SECURITY DEFINER AS $$ delete from auth.users $$;", "app.p1"],
    ["a BEGIN ATOMIC body", "CREATE FUNCTION app.f2(x int) RETURNS int LANGUAGE sql SECURITY DEFINER BEGIN ATOMIC SELECT x; END;", "app.f2"],
    ["a RETURN body", "CREATE FUNCTION app.f5(x int) RETURNS int LANGUAGE sql RETURN x + 1;", "app.f5"],
    ["one made inside a DO block", "DO $$ BEGIN EXECUTE 'CREATE FUNCTION app.f3() RETURNS int LANGUAGE sql SECURITY DEFINER AS ''select 1'''; END $$;", "app.f3"],
    ["one revoked, then granted back to PUBLIC", "CREATE FUNCTION app.f4() RETURNS int LANGUAGE sql AS $$ select 1 $$; REVOKE ALL ON FUNCTION app.f4() FROM PUBLIC; GRANT EXECUTE ON FUNCTION app.f4() TO obr_app, PUBLIC;", "app.f4"],
    ["one in public, named in full", "CREATE FUNCTION public.f6() RETURNS void LANGUAGE sql SECURITY DEFINER AS $$ delete from auth.users $$;", "public.f6"],
    ["one with no schema (so in public)", "CREATE OR REPLACE FUNCTION f7() RETURNS int LANGUAGE sql AS $$ select 1 $$;", "public.f7"],
    ["a quoted name", 'CREATE FUNCTION "app"."f8"() RETURNS int LANGUAGE sql AS $$ select 1 $$;', "app.f8"],
    ["one made again after its revoke", "CREATE FUNCTION app.f9() RETURNS int LANGUAGE sql AS $$ select 1 $$; REVOKE ALL ON FUNCTION app.f9() FROM PUBLIC; CREATE OR REPLACE FUNCTION app.f9() RETURNS int LANGUAGE sql AS $$ select 2 $$;", "app.f9"],
    ["one behind only a per-schema default revoke", "ALTER DEFAULT PRIVILEGES IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC; CREATE FUNCTION app.f10() RETURNS int LANGUAGE sql AS $$ select 1 $$;", "app.f10"],
    ["one with only its grant option revoked", "CREATE FUNCTION app.f11() RETURNS int LANGUAGE sql AS $$ select 1 $$; REVOKE GRANT OPTION FOR EXECUTE ON FUNCTION app.f11() FROM PUBLIC;", "app.f11"],
    ["one revoked from the API roles but not PUBLIC", "CREATE FUNCTION app.f12() RETURNS int LANGUAGE sql AS $$ select 1 $$; REVOKE ALL ON FUNCTION app.f12() FROM anon, authenticated;", "app.f12"],
  ])("reports %s (in memory)", (_, sql, name) => {
    expect(routinesOpenToPublic([...migrations, later(sql)])).toEqual([`9999_later: ${name}`]);
  });

  it.each([
    ["a procedure revoked as a PROCEDURE", "CREATE PROCEDURE app.p1(x int) LANGUAGE sql AS $$ select 1 $$; REVOKE ALL ON PROCEDURE app.p1(int) FROM PUBLIC;"],
    ["a function revoked as a ROUTINE", "CREATE FUNCTION app.f2(x int) RETURNS int LANGUAGE sql BEGIN ATOMIC SELECT x; END; REVOKE EXECUTE ON ROUTINE app.f2(int) FROM PUBLIC;"],
    ["a revoke for the whole schema, after the create", "CREATE FUNCTION app.f3() RETURNS int LANGUAGE sql AS $$ select 1 $$; REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;"],
    ["a revoke with nested argument types", "CREATE FUNCTION app.f4(a numeric(10,2), b text) RETURNS int LANGUAGE sql AS $$ select 1 $$; REVOKE ALL PRIVILEGES ON FUNCTION app.f4(numeric(10,2), text) FROM PUBLIC CASCADE;"],
    ["a function dropped again", "CREATE FUNCTION app.f5() RETURNS int LANGUAGE sql AS $$ select 1 $$; DROP FUNCTION IF EXISTS app.f5() CASCADE;"],
    ["a trigger function", "CREATE FUNCTION app.f6() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;"],
  ])("lets %s pass (in memory)", (_, sql) => {
    expect(routinesOpenToPublic([...migrations, later(sql)])).toEqual([]);
  });
});

describe("migration 0007: the obr_app role", () => {
  it("is in the journal, after 0006", () => {
    expect(tag).toBe("0007_app_role");
    expect(journal.entries.find((e) => e.tag === tag)?.idx).toBe(7);
  });

  it("creates the role only if it is missing, with LOGIN and no powers", () => {
    expect(sql).toMatch(/IF NOT EXISTS \(SELECT 1 FROM pg_catalog\.pg_roles WHERE rolname = 'obr_app'\)/);
    expect(sql).toMatch(/CREATE ROLE obr_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;/);
  });

  it("carries no password (the owner sets it himself)", () => {
    expect(sql).not.toMatch(/PASSWORD/i);
  });

  it("grants on schema app only, never auth, public, storage or another schema", () => {
    const grants = [...sql.matchAll(/\bGRANT\b[\s\S]*?;/g)].map((m) => m[0]);
    expect(grants.length).toBeGreaterThan(0);
    for (const g of grants) {
      expect(g).not.toMatch(/\b(auth|public|storage|extensions|graphql|realtime|vault)\./i);
      expect(g).not.toMatch(/SCHEMA\s+(?!app\b)\w+/i);
    }
    expect(sql).toMatch(/GRANT USAGE ON SCHEMA app TO obr_app;/);
  });

  it("gives read and write on the eight user tables, and only read on corrections", () => {
    const grant = sql.match(/GRANT SELECT, INSERT, UPDATE, DELETE ON([\s\S]*?)TO obr_app;/);
    expect(grant).not.toBeNull();
    const tables = grant![1].split(",").map((s) => s.trim().replace(/^app\./, ""));
    expect(new Set(tables)).toEqual(new Set(USER_TABLES));
    expect(sql).toMatch(/GRANT SELECT ON app\.corrections TO obr_app;/);
    expect(sql).not.toMatch(/(INSERT|UPDATE|DELETE)[^;]*app\.corrections/);
  });

  it("covers future app tables with default privileges set for postgres", () => {
    expect(sql).toMatch(
      /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA app\s+GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO obr_app;/,
    );
  });

  it("lets obr_app through row-level security on every user table, and read corrections", () => {
    const list = sql.match(/FOREACH t IN ARRAY ARRAY\[([^\]]+)\]/);
    expect(list).not.toBeNull();
    const tables = list![1].split(",").map((s) => s.trim().replace(/^'|'$/g, ""));
    expect(new Set(tables)).toEqual(new Set(USER_TABLES));
    expect(sql).toContain("DROP POLICY IF EXISTS obr_app_all ON app.%I");
    expect(sql).toContain(
      "CREATE POLICY obr_app_all ON app.%I FOR ALL TO obr_app USING (true) WITH CHECK (true)",
    );
    expect(sql).toMatch(/CREATE POLICY obr_app_read ON app\.corrections FOR SELECT TO obr_app USING \(true\);/);
    // Scoped to obr_app: the anon and authenticated policies from 0001 stay as they were.
    expect(sql).not.toMatch(/CREATE POLICY[^;]*TO (anon|authenticated|public)/i);
  });

  it("deletes no user rows and drops no table", () => {
    // The function body's delete is the one allowed, and it is checked below.
    const outsideFunction = sql.replace(/AS \$\$[\s\S]*?\$\$;/, "");
    for (const forbidden of [/\bDROP\s+TABLE\b/i, /\bTRUNCATE\b/i, /\bDELETE\s+FROM\b/i]) {
      expect(outsideFunction).not.toMatch(forbidden);
    }
  });
});

describe("migration 0007: app.delete_auth_user", () => {
  const fn = sql.match(/CREATE OR REPLACE FUNCTION app\.delete_auth_user\(target uuid\)([\s\S]*?)\$\$;/)?.[0] ?? "";

  it("is a SECURITY DEFINER function with an empty search_path", () => {
    expect(fn).toContain("SECURITY DEFINER");
    expect(fn).toContain("SET search_path = ''");
  });

  // Check round 1, finding 11: a bare call cannot remove an account whose
  // profile row is still there; the app clears that row first.
  it("refuses while the reader's app.profiles row still exists, before any delete", () => {
    expect(fn).toMatch(
      /IF EXISTS \(SELECT 1 FROM app\.profiles WHERE user_id = target\) THEN\s+RAISE EXCEPTION '[^']+';\s+END IF;/,
    );
    expect(fn.indexOf("RAISE EXCEPTION")).toBeLessThan(fn.indexOf("DELETE FROM auth.users"));
  });

  it("deletes exactly one named row, with fully named objects", () => {
    expect(fn).toMatch(/DELETE FROM auth\.users WHERE id = target;/);
    expect(fn.match(/DELETE FROM/g)).toHaveLength(1);
  });

  it("belongs to postgres, is closed to everyone, and opens only to obr_app", () => {
    expect(sql).toMatch(/ALTER FUNCTION app\.delete_auth_user\(uuid\) OWNER TO postgres;/);
    expect(sql).toMatch(
      /REVOKE ALL ON FUNCTION app\.delete_auth_user\(uuid\) FROM PUBLIC, anon, authenticated, service_role;/,
    );
    const executeGrants = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION app\.delete_auth_user\(uuid\) TO ([^;]+);/g)];
    expect(executeGrants.map((m) => m[1].trim())).toEqual(["obr_app"]);
    // The revoke comes before the grant, or the grant would be undone.
    expect(sql.indexOf("REVOKE ALL ON FUNCTION")).toBeLessThan(sql.indexOf("GRANT EXECUTE ON FUNCTION"));
  });
});

describe("deleteUser goes through the locked function", () => {
  const dialect = new PgDialect();

  /** A stand-in client: records each table cleared and each raw statement. */
  function recordingDb(failOnExecute = false) {
    const steps: string[] = [];
    const tx = {
      delete: (table: Parameters<typeof getTableName>[0]) => ({
        where: async () => {
          steps.push(`delete ${getTableName(table)}`);
        },
      }),
      execute: async (query: SQL) => {
        const { sql: text, params } = dialect.sqlToQuery(query);
        steps.push(`execute ${text} ${JSON.stringify(params)}`);
        if (failOnExecute) throw new Error("function app.delete_auth_user(uuid) does not exist");
      },
    };
    const db = {
      transaction: async (run: (t: typeof tx) => Promise<void>) => {
        steps.push("begin");
        await run(tx);
        steps.push("commit");
      },
    };
    return { db, steps };
  }

  const USER = "00000000-0000-0000-0000-00000000000a";

  it("clears the eight tables, then calls app.delete_auth_user, all in one transaction", async () => {
    const { db, steps } = recordingDb();
    await drizzleRepo(db as never).deleteUser(USER);
    expect(steps[0]).toBe("begin");
    expect(steps.at(-1)).toBe("commit");
    const deleted = steps.filter((s) => s.startsWith("delete ")).map((s) => s.slice(7));
    expect(new Set(deleted)).toEqual(new Set(USER_TABLES));
    expect(steps.at(-2)).toBe(`execute select app.delete_auth_user($1::uuid) ${JSON.stringify([USER])}`);
    expect(steps.join("\n")).not.toMatch(/auth\.users/);
  });

  it("clears the profiles row before calling the function (which refuses otherwise)", async () => {
    const { db, steps } = recordingDb();
    await drizzleRepo(db as never).deleteUser(USER);
    const profiles = steps.indexOf("delete profiles");
    const call = steps.findIndex((s) => s.startsWith("execute select app.delete_auth_user"));
    expect(profiles).toBeGreaterThan(0);
    expect(call).toBeGreaterThan(profiles);
  });

  it("fails as a whole when the function is missing (migration not applied)", async () => {
    const { db, steps } = recordingDb(true);
    await expect(drizzleRepo(db as never).deleteUser(USER)).rejects.toThrow(/delete_auth_user/);
    expect(steps).not.toContain("commit");
  });
});
