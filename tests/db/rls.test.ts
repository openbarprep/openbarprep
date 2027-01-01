import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..");
const drizzleDir = join(root, "drizzle");

type Journal = { entries: { idx: number; tag: string }[] };
const journal: Journal = JSON.parse(readFileSync(join(drizzleDir, "meta", "_journal.json"), "utf8"));

type Snapshot = {
  tables: Record<string, { schema: string; columns: Record<string, unknown> }>;
};
// The newest snapshot, not a name typed once and left behind: drizzle-kit
// writes one snapshot per migration, and a table added or changed after
// `0001` would be invisible to this file's derived table lists if it kept
// reading that one by name.
const latestIdx = Math.max(...journal.entries.map((e) => e.idx));
const snapshotName = `${String(latestIdx).padStart(4, "0")}_snapshot.json`;
const snapshot: Snapshot = JSON.parse(
  readFileSync(join(drizzleDir, "meta", snapshotName), "utf8")
);

// Derived from the snapshot, not hand-typed: every table drizzle-kit recorded
// in the `app` schema, and the subset of those that carry a `user_id` column.
const APP_TABLES = Object.entries(snapshot.tables)
  .filter(([, t]) => t.schema === "app")
  .map(([name]) => name.replace(/^app\./, ""));

const USER_TABLES = Object.entries(snapshot.tables)
  .filter(([, t]) => t.schema === "app" && Object.keys(t.columns).includes("user_id"))
  .map(([name]) => name.replace(/^app\./, ""));

describe("journal", () => {
  it("lists the migrations in order: init, rls, the unique pair, the trigger fix", () => {
    expect(journal.entries.length).toBeGreaterThanOrEqual(4);
    expect(journal.entries[0].idx).toBe(0);
    expect(journal.entries[0].tag).toMatch(/init/);
    expect(journal.entries[1].idx).toBe(1);
    expect(journal.entries[1].tag).toMatch(/rls/);
    expect(journal.entries[2].idx).toBe(2);
    expect(journal.entries[2].tag).toMatch(/entitlements_unique/);
    expect(journal.entries[3].idx).toBe(3);
    expect(journal.entries[3].tag).toMatch(/signup_trigger_conflict/);
    // idx and file order agree, so "the latest migration" means what it says.
    journal.entries.forEach((e, i) => expect(e.idx).toBe(i));
  });

  it("names a migration file that exists for every entry", () => {
    for (const e of journal.entries) {
      expect(existsSync(join(drizzleDir, `${e.tag}.sql`)), e.tag).toBe(true);
    }
  });
});

describe("sign-up trigger survives a repeat entitlement", () => {
  const uniqueTag = journal.entries.find((e) => /entitlements_unique/.test(e.tag))!.tag;
  const uniqueSql = readFileSync(join(drizzleDir, `${uniqueTag}.sql`), "utf8");

  // Named, not assumed: "the last entry in the journal" stops being this
  // migration the day an unrelated one is appended after it.
  const triggerTag = journal.entries.find((e) => /signup_trigger_conflict/.test(e.tag))!.tag;
  const latestSql = readFileSync(join(drizzleDir, `${triggerTag}.sql`), "utf8");

  it("adds the unique (user_id, course_id) pair to entitlements", () => {
    expect(uniqueSql).toMatch(
      /ALTER TABLE "app"\."entitlements" ADD CONSTRAINT "[^"]+" UNIQUE\("user_id","course_id"\)/
    );
  });

  it("re-creates handle_new_user with ON CONFLICT on the entitlements insert", () => {
    expect(latestSql).toMatch(/CREATE OR REPLACE FUNCTION app\.handle_new_user\(\)/);
    expect(latestSql).toMatch(
      /INSERT INTO app\.entitlements \(user_id, course_id, source\) VALUES \(NEW\.id, 'mpre', 'free'\) ON CONFLICT \(user_id, course_id\) DO NOTHING/
    );
    // The profile insert is still there: this replaces the function whole.
    expect(latestSql).toMatch(
      /INSERT INTO app\.profiles \(user_id\) VALUES \(NEW\.id\) ON CONFLICT DO NOTHING/
    );
  });

  it("deletes no user rows either", () => {
    for (const sql of [uniqueSql, latestSql]) {
      for (const forbidden of [/\bDROP\s+TABLE\b/i, /\bTRUNCATE\b/i, /\bDELETE\s+FROM\b/i]) {
        expect(sql).not.toMatch(forbidden);
      }
    }
  });
});

const rlsTag = journal.entries.find((e) => /rls/.test(e.tag))?.tag ?? "0001_rls";
const rlsPath = join(drizzleDir, `${rlsTag}.sql`);

describe("rls migration", () => {
  it("the migration file the journal names exists", () => {
    expect(existsSync(rlsPath)).toBe(true);
  });

  const sql = existsSync(rlsPath) ? readFileSync(rlsPath, "utf8") : "";

  const foreachList = sql.match(/FOREACH\s+t\s+IN\s+ARRAY\s+ARRAY\[([^\]]+)\]/);
  const migrationTables = foreachList
    ? foreachList[1].split(",").map((s) => s.trim().replace(/^'|'$/g, ""))
    : [];

  it("guards against a stale, hand-typed table list", () => {
    // Sanity check on the derivation itself: a table that does not exist
    // must not silently show up as "covered" anywhere.
    expect(APP_TABLES).not.toContain("ghost");
    expect(migrationTables).not.toContain("ghost");
    expect(USER_TABLES).toHaveLength(8);
  });

  it("enables row level security on every user table named in the snapshot", () => {
    expect(new Set(migrationTables)).toEqual(new Set(USER_TABLES));
    expect(sql).toMatch(/EXECUTE format\('ALTER TABLE app\.%I ENABLE ROW LEVEL SECURITY'/);
  });

  it("enables row level security on corrections too", () => {
    expect(sql).toMatch(/ALTER TABLE app\.corrections ENABLE ROW LEVEL SECURITY/);
  });

  it("covers every table in the snapshot with an ENABLE ROW LEVEL SECURITY statement", () => {
    for (const table of APP_TABLES) {
      if (USER_TABLES.includes(table)) {
        expect(migrationTables, `${table} should be in the FOREACH list`).toContain(table);
      } else {
        expect(sql).toMatch(new RegExp(`ALTER TABLE app\\.${table} ENABLE ROW LEVEL SECURITY`));
      }
    }
  });

  it("creates one (select auth.uid())-scoped policy per verb for the user tables", () => {
    for (const verb of ["select", "insert", "update", "delete"]) {
      const line = sql
        .split("\n")
        .find((l) => l.includes(`%I_${verb} ON app.%I`));
      expect(line, `CREATE POLICY %I_${verb}`).toBeDefined();
      expect(line).toContain("CREATE POLICY");
      expect(line).toContain("TO authenticated");
      expect(line).toContain("user_id = (select auth.uid())");
    }
    // insert is checked on the way in, select/delete on the way out, update both
    expect(sql).toMatch(
      /%I_insert ON app\.%I FOR INSERT TO authenticated WITH CHECK \(user_id = \(select auth\.uid\(\)\)\)/
    );
    expect(sql).toMatch(
      /%I_update ON app\.%I FOR UPDATE TO authenticated USING \(user_id = \(select auth\.uid\(\)\)\) WITH CHECK \(user_id = \(select auth\.uid\(\)\)\)/
    );
  });

  it("lets everyone read corrections and grants anon the select", () => {
    expect(sql).toMatch(/GRANT SELECT ON app\.corrections TO anon/);
    expect(sql).toMatch(/CREATE POLICY corrections_read ON app\.corrections FOR SELECT TO anon, authenticated USING \(true\)/);
  });

  it("gives each new user the free mpre entitlement on sign-up", () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION app\.handle_new_user\(\)/);
    expect(sql).toMatch(/INSERT INTO app\.entitlements \(user_id, course_id, source\) VALUES \(NEW\.id, 'mpre', 'free'\)/);
    expect(sql).toMatch(/INSERT INTO app\.profiles \(user_id\) VALUES \(NEW\.id\) ON CONFLICT DO NOTHING/);
    expect(sql).toMatch(/CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth\.users FOR EACH ROW EXECUTE FUNCTION app\.handle_new_user\(\)/);
  });

  it("deletes no user rows: no DROP TABLE, TRUNCATE or DELETE FROM anywhere", () => {
    for (const forbidden of [/\bDROP\s+TABLE\b/i, /\bTRUNCATE\b/i, /\bDELETE\s+FROM\b/i]) {
      expect(sql).not.toMatch(forbidden);
    }
  });
});
