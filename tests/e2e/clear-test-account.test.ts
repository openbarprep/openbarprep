/**
 * The guards on clearing the test account before the account tests run
 * (`e2e/clear-test-account.ts`; December audit, report 02 row 137).
 *
 * The rows are deleted from the real database, where real readers' rows sit
 * in the same tables, so what is held here is everything that decides whose
 * rows go and which:
 *
 * - only the one user whose address equals `E2E_EMAIL`; no user, or more
 *   than one, is a refusal;
 * - exactly three statements, in one transaction: one look in
 *   `app.profiles`, then a delete in `app.question_attempts` and one in
 *   `app.sessions`, each by that one user id. No other table, ever;
 * - nothing is deleted when the database does not know the id exactly once,
 *   or when the id is not an id;
 * - what is printed is two counts.
 *
 * There is no database here. The real query builder (drizzle) runs over a
 * stand-in for the client library that writes down each statement and its
 * values as they would be sent, so the SQL below is the SQL.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import {
  NEEDED,
  Refused,
  clearPracticeRows,
  clearedLine,
  missingSettings,
  testUserId,
} from "../../e2e/clear-test-account";

const ID = "8a3e2f4c-1b2d-4e5f-9a6b-7c8d9e0f1a2b";
const OTHER = "11111111-1111-4111-8111-111111111111";
const ADDRESS = "tester@example.com";

/* ── which account ─────────────────────────────────────────────────────── */

describe("testUserId: only the one account whose address equals E2E_EMAIL", () => {
  it("gives the id of the one user with that address", () => {
    expect(testUserId(ADDRESS, [{ id: ID, email: ADDRESS }])).toBe(ID);
  });

  it("reads the address the way the sign-in service stores it: capitals and outer spaces aside", () => {
    expect(testUserId("  Tester@Example.com ", [{ id: ID, email: ADDRESS }])).toBe(ID);
  });

  it("refuses when E2E_EMAIL is unset or blank", () => {
    expect(() => testUserId(undefined, [{ id: ID, email: ADDRESS }])).toThrow(Refused);
    expect(() => testUserId("   ", [{ id: ID, email: "   " }])).toThrow(Refused);
  });

  it("refuses when the address matches no user", () => {
    expect(() => testUserId(ADDRESS, [])).toThrow("No user matches E2E_EMAIL.");
    expect(() => testUserId(ADDRESS, [{ id: OTHER, email: "someone@example.com" }])).toThrow(
      "No user matches E2E_EMAIL.",
    );
    expect(() => testUserId(ADDRESS, [{ id: OTHER, email: null }])).toThrow(Refused);
    // A longer address that only starts or ends the same is another person.
    expect(() => testUserId(ADDRESS, [{ id: OTHER, email: `x${ADDRESS}` }])).toThrow(Refused);
    expect(() => testUserId(ADDRESS, [{ id: OTHER, email: `${ADDRESS}.org` }])).toThrow(Refused);
  });

  it("refuses when the address matches more than one user", () => {
    expect(() =>
      testUserId(ADDRESS, [
        { id: ID, email: ADDRESS },
        { id: OTHER, email: ADDRESS.toUpperCase() },
      ]),
    ).toThrow("More than one user matches E2E_EMAIL.");
  });

  it("never picks a user with another address, even beside the right one", () => {
    expect(
      testUserId(ADDRESS, [
        { id: OTHER, email: "someone@example.com" },
        { id: ID, email: ADDRESS },
      ]),
    ).toBe(ID);
  });

  it("refuses a match with no id, or with something that is not an id", () => {
    for (const id of [undefined, null, "", "*", "1 or 1=1", `${ID} or true`]) {
      expect(() => testUserId(ADDRESS, [{ id, email: ADDRESS }])).toThrow(Refused);
    }
  });

  it("says no without repeating the address or an id", () => {
    const tries: (() => unknown)[] = [
      () => testUserId(ADDRESS, []),
      () => testUserId(ADDRESS, [{ id: OTHER, email: "someone@example.com" }]),
      () => testUserId(ADDRESS, [{ id: ID, email: ADDRESS }, { id: OTHER, email: ADDRESS }]),
      () => testUserId(ADDRESS, [{ id: "not-an-id", email: ADDRESS }]),
    ];
    for (const attempt of tries) {
      let message = "";
      try {
        attempt();
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message).toMatch(/Nothing was removed\.$/);
      expect(message).not.toContain("@");
      expect(message).not.toContain(ID);
      expect(message).not.toContain(OTHER);
      expect(message).not.toContain("not-an-id");
    }
  });
});

/* ── which rows ────────────────────────────────────────────────────────── */

type Sent = { query: string; params: unknown[] };
type Answer = { rows?: unknown[][]; count?: number };

/**
 * A stand-in for the client library (postgres.js), with the three things the
 * query builder uses on it: `unsafe` (every statement), `begin` (a
 * transaction) and `options`. Each statement is written down and answered by
 * `answer`: rows for a select, a count for a delete.
 */
function fakeDatabase(answer: (query: string) => Answer) {
  const sent: Sent[] = [];
  const transactions = { opened: 0, kept: 0, undone: 0 };
  const client = {
    options: { parsers: {}, serializers: {} },
    unsafe(query: string, params: unknown[] = []) {
      sent.push({ query, params });
      const { rows = [], count = rows.length } = answer(query);
      const result = Object.assign([...rows], { count });
      return Object.assign(Promise.resolve(result), {
        values: () => Promise.resolve(result),
      });
    },
    async begin(body: (tx: unknown) => unknown) {
      transactions.opened++;
      try {
        const out = await body(client);
        transactions.kept++;
        return out;
      } catch (e) {
        transactions.undone++;
        throw e;
      }
    },
  };
  return { db: drizzle(client as never), sent, transactions };
}

/** A database that knows the account `known` times and holds some rows of its. */
const withAccount = (known: number) =>
  fakeDatabase((query) =>
    query.startsWith("select")
      ? { rows: Array.from({ length: known }, () => [ID]) }
      : { count: query.includes('"question_attempts"') ? 412 : 37 },
  );

describe("clearPracticeRows: only that user's saved answers and sittings", () => {
  it("sends three statements, each for that one user id, in one transaction", async () => {
    const { db, sent, transactions } = withAccount(1);
    await clearPracticeRows(db, ID);

    expect(sent.map((s) => s.query)).toEqual([
      'select "user_id" from "app"."profiles" where "app"."profiles"."user_id" = $1',
      'delete from "app"."question_attempts" where "app"."question_attempts"."user_id" = $1',
      'delete from "app"."sessions" where "app"."sessions"."user_id" = $1',
    ]);
    for (const s of sent) expect(s.params).toEqual([ID]);
    expect(transactions).toEqual({ opened: 1, kept: 1, undone: 0 });
  });

  it("gives back how many rows went", async () => {
    const { db } = withAccount(1);
    expect(await clearPracticeRows(db, ID)).toEqual({ answers: 412, sittings: 37 });
  });

  it("never deletes without a user id, and never outside the two tables", async () => {
    const { db, sent } = withAccount(1);
    await clearPracticeRows(db, ID);

    const deletes = sent.filter((s) => /^\s*delete\b/i.test(s.query));
    expect(deletes).toHaveLength(2);
    for (const d of deletes) {
      expect(d.query).toMatch(
        /^delete from "app"\."(question_attempts|sessions)" where "app"\."\1"\."user_id" = \$1$/,
      );
    }
    // The account, its plan, its settings, its free course, its cards and
    // what it has read are never written to; `auth` is never named at all.
    const all = sent.map((s) => s.query).join("\n");
    for (const name of [
      "enrollments",
      "plan_progress",
      "entitlements",
      "card_reviews",
      "read_progress",
      "corrections",
      "auth",
      "delete_auth_user",
    ]) {
      expect(all).not.toContain(name);
    }
    expect(all).not.toMatch(/\b(update|insert|drop|truncate|alter)\b/i);
    expect(sent.filter((s) => s.query.includes('"profiles"'))).toHaveLength(1);
    expect(sent.find((s) => s.query.includes('"profiles"'))!.query).toMatch(/^select /);
  });

  it("removes nothing when the database does not know the id", async () => {
    const { db, sent, transactions } = withAccount(0);
    await expect(clearPracticeRows(db, ID)).rejects.toThrow(Refused);
    expect(sent).toHaveLength(1);
    expect(sent[0].query).toMatch(/^select /);
    expect(transactions).toEqual({ opened: 1, kept: 0, undone: 1 });
  });

  it("removes nothing when the database knows the id more than once", async () => {
    const { db, sent, transactions } = withAccount(2);
    await expect(clearPracticeRows(db, ID)).rejects.toThrow(/holds 2 accounts .* not 1/);
    expect(sent.filter((s) => /delete/i.test(s.query))).toHaveLength(0);
    expect(transactions.undone).toBe(1);
  });

  it("asks the database nothing at all for something that is not an id", async () => {
    for (const bad of ["", "*", "%", "1 or 1=1", `${ID}'; --`, ` ${ID}`, ADDRESS]) {
      const { db, sent, transactions } = withAccount(1);
      await expect(clearPracticeRows(db, bad)).rejects.toThrow(Refused);
      expect(sent).toHaveLength(0);
      expect(transactions.opened).toBe(0);
    }
  });

  it("refuses without repeating the id", async () => {
    const { db } = withAccount(0);
    const message = await clearPracticeRows(db, ID).then(
      () => "",
      (e: Error) => e.message,
    );
    expect(message).toMatch(/Nothing was removed\.$/);
    expect(message).not.toContain(ID);
  });
});

/* ── what is printed ───────────────────────────────────────────────────── */

describe("what the clearing prints", () => {
  it("is one line of two counts", () => {
    expect(clearedLine({ answers: 412, sittings: 37 })).toBe(
      "Test account cleared: 412 saved answers and 37 sittings removed.",
    );
    expect(clearedLine({ answers: 0, sittings: 0 })).toBe(
      "Test account cleared: 0 saved answers and 0 sittings removed.",
    );
  });

  it("names the missing settings and never a value", () => {
    expect(missingSettings({})).toEqual([...NEEDED]);
    const env = Object.fromEntries(NEEDED.map((name) => [name, `value-of-${name}`]));
    expect(missingSettings(env)).toEqual([]);
    expect(missingSettings({ ...env, DATABASE_URL: "  " })).toEqual(["DATABASE_URL"]);
    expect(missingSettings({ ...env, E2E_PASSWORD: undefined })).toEqual(["E2E_PASSWORD"]);
  });

  // The setup is the only caller. Its one print is the line of counts, and
  // it never prints an error the database or the sign-in service worded.
  it("the setup prints the line of counts and nothing else", () => {
    const setup = readFileSync("e2e/clear-test-account.setup.ts", "utf8");
    const prints = setup.match(/console\.\w+\(/g) ?? [];
    expect(prints).toEqual(["console.log("]);
    expect(setup).toContain("console.log(clearedLine(");
    expect(setup).not.toMatch(/error\.message/);
  });
});

/* ── when it runs ──────────────────────────────────────────────────────── */

describe("playwright.config.ts", () => {
  const config = readFileSync("playwright.config.ts", "utf8");

  it("runs the clearing before the account tests, and only before those", () => {
    expect(config).toMatch(
      /name: "clear-test-account",\s*testMatch: \/\(\^\|\\\/\)clear-test-account\\\.setup\\\.ts\$\//,
    );
    const account = config.slice(config.indexOf('name: "account"'), config.indexOf('name: "rest"'));
    expect(account).toContain('dependencies: ["clear-test-account"]');
    const rest = config.slice(config.indexOf('name: "rest"'));
    expect(rest).not.toContain("dependencies");
  });
});
