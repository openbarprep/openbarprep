/**
 * A swallowed error leaves one line in the logs (December audit, BE-15).
 *
 * The study actions and pages catch a failed save or read and carry on, which
 * is right for the reader and used to be silent for us. Two things are held
 * here:
 *
 * - an action whose database call throws still answers `{ ok: false }`, and
 *   writes exactly one line: the tag, the action's own name, the error's name
 *   and message, with the reader's id and address scrubbed out;
 * - no `catch` under `src/app/(study)` or on the corrections page drops its
 *   error unlogged. A new silent catch fails this test, so the next one is
 *   written with its log line or not at all.
 *
 * Supabase and the database are never called: they are stubbed, the way
 * `exam-actions-fresh.test.ts` stubs them.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOG_TAG } from "@/lib/log";

const USER_ID = "8a3e2f4c-1b2d-4e5f-9a6b-7c8d9e0f1a2b";
const EMAIL = "reader@example.com";

let user: { id: string; email: string } | null = null;
let dbError: Error | null = null;

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/supabase/server", () => ({
  currentUser: async () => user,
  supabaseServer: async () => ({}),
}));
vi.mock("@/lib/db", () => ({
  getDb: () => {
    if (dbError) throw dbError;
    return {};
  },
}));

const { setDisplayNameAction, startExamAction, tickRowAction } = await import(
  "@/app/(study)/[course]/actions"
);

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  user = { id: USER_ID, email: EMAIL };
  dbError = null;
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("an action whose database call throws", () => {
  it("answers as before, and writes one line with the action's name", async () => {
    dbError = Object.assign(new Error('relation "app.profiles" does not exist'), {
      name: "PostgresError",
    });
    expect(await setDisplayNameAction(form({ displayName: "Maya" }))).toEqual({
      ok: false,
      reason: "save",
    });
    expect(logged.mock.calls).toEqual([
      [`${LOG_TAG} action=setDisplayName name=PostgresError message=relation "app.profiles" does not exist`],
    ]);
  });

  it("keeps the reader's id, address and typing out of the line", async () => {
    dbError = new Error(
      `update for user ${USER_ID} (${EMAIL}) failed: invalid input syntax for type text: "Maya"`,
    );
    await setDisplayNameAction(form({ displayName: "Maya" }));
    expect(logged).toHaveBeenCalledTimes(1);
    const line = String(logged.mock.calls[0][0]);
    expect(line.startsWith(`${LOG_TAG} action=setDisplayName name=Error message=`)).toBe(true);
    for (const secret of [USER_ID, EMAIL, "Maya"]) expect(line).not.toContain(secret);
  });

  it("names each action by its own name", async () => {
    dbError = new Error("connection refused");
    expect(await startExamAction({ course: "mpre", n: 1 })).toEqual({ ok: false, reason: "start" });
    expect(
      await tickRowAction({ course: "mpre", plan: "no-such-plan", day: 1, row: 0 }),
    ).toEqual({ ok: false, reason: "plan" });
    // The refused tick never reached the database, so it wrote nothing.
    expect(logged.mock.calls).toEqual([
      [`${LOG_TAG} action=startExam name=Error message=connection refused`],
    ]);
  });

  it("writes nothing when nothing went wrong", async () => {
    user = null;
    expect(await setDisplayNameAction(form({ displayName: "Maya" }))).toEqual({
      ok: false,
      needsAccount: true,
    });
    expect(logged).not.toHaveBeenCalled();
  });
});

/** Every .ts/.tsx file under a directory, recursively. */
function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return walk(path);
    return /\.tsx?$/.test(e.name) ? [path] : [];
  });
}

describe("no catch on the study side drops its error unlogged", () => {
  const files = [...walk("src/app/(study)"), "src/app/(public)/corrections/page.tsx"];

  it("reads the study actions among the files", () => {
    expect(files).toContain(join("src/app/(study)/[course]", "actions.ts"));
  });

  it.each(files)("%s", (file) => {
    const source = readFileSync(file, "utf8");
    // A `catch` clause, or a `.catch(` handler, in code. Comments that talk
    // about catching have no `{` or `(` right after the word.
    const clauses = [...source.matchAll(/\bcatch\s*(\([^)]*\))?\s*\{|\.catch\(/g)];
    for (const clause of clauses) {
      const after = source.slice(clause.index!, clause.index! + 160);
      expect(after, `${file}: a catch that does not log`).toMatch(
        /^(catch \(e\) \{\s*logError\("[A-Za-z.]+", e\);|\.catch\(\(e\) => \{\s*logError\("[A-Za-z.]+", e\);)/,
      );
    }
  });

  it("finds the seventeen in the study actions", () => {
    const source = readFileSync("src/app/(study)/[course]/actions.ts", "utf8");
    expect(source.match(/logError\("/g)).toHaveLength(17);
  });
});
