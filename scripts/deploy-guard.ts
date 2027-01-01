/**
 * The guard `npm run deploy` runs before anything is built (December audit,
 * BE-18).
 *
 * Until now a deploy shipped whatever was in the folder: any branch, edits
 * that were never committed, code no test had run on, built by whichever
 * Node the shell found first. (Plain `node` can be an old version;
 * `package.json` asks for 24, and npm only warns.) So the deploy
 * stops unless:
 *
 * 1. Node is 24 or newer;
 * 2. the branch is `main`;
 * 3. the folder is clean: nothing changed, nothing staged, and no new file
 *    that git is not told to ignore (a stray file under `src/` or `courses/`
 *    would be built and uploaded like any other);
 * 4. `npm run clean:types` clears stale `.next/types` and `.next-build/types`
 *    left behind by an earlier branch build;
 * 5. `npx tsc --noEmit` passes;
 * 6. `npm test` passes.
 *
 * The first three take no time and are reported together, so one run names
 * everything there is to put right. The last three run in order only once the
 * first three hold; the first of them to fail stops the deploy.
 *
 * Not checked: that `main` here is the `main` on GitHub. That needs the
 * network and a login, and a deploy should not depend on GitHub being up.
 * Pull before deploying.
 *
 * `npm run deploy` runs it through `scripts/deploy-guard-run.ts`, which only
 * calls `main()`: no "is this file the one being run?" test that could miss
 * and let a deploy through without the guard. Only `npm run deploy` runs this. `npm run preview` serves a branch on this
 * machine on purpose.
 */
import { spawnSync } from "node:child_process";

/** The oldest Node a deploy may run on: the one `package.json` asks for. */
export const NODE_MAJOR = 24;

/** The one branch a deploy goes from. */
export const DEPLOY_BRANCH = "main";

/** How many changed files a refusal lists before it says "and N more". */
const LISTED = 5;

/** Why this Node cannot deploy, or null if it can. `version` is `process.version`. */
export function rejectNode(version: string): string | null {
  const major = Number(/^v?(\d+)\./.exec(version.trim())?.[1]);
  if (!Number.isInteger(major))
    return `Node's version could not be read. A deploy needs Node ${NODE_MAJOR} or newer.`;
  if (major < NODE_MAJOR)
    return `Node is ${version.trim()}. A deploy needs Node ${NODE_MAJOR} or newer.`;
  return null;
}

/**
 * Why this branch cannot deploy, or null if it can. `branch` is what
 * `git rev-parse --abbrev-ref HEAD` printed, or null when git gave no answer.
 * Git prints `HEAD` when no branch is checked out at all.
 */
export function rejectBranch(branch: string | null): string | null {
  const name = branch?.trim();
  if (!name) return `Git could not say which branch this is. A deploy goes from ${DEPLOY_BRANCH}.`;
  if (name === "HEAD")
    return `No branch is checked out (a loose commit). A deploy goes from ${DEPLOY_BRANCH}.`;
  if (name !== DEPLOY_BRANCH)
    return `The branch is ${name}. A deploy goes from ${DEPLOY_BRANCH}.`;
  return null;
}

/**
 * Why the folder cannot deploy, or null if it is clean. `status` is what
 * `git status --porcelain` printed (one line per changed, staged or new
 * file; nothing at all for a clean folder), or null when git gave no answer.
 */
export function rejectTree(status: string | null): string | null {
  if (status === null) return "Git could not say whether the folder is clean.";
  const changed = status.split("\n").filter((line) => line.trim() !== "");
  if (changed.length === 0) return null;
  const shown = changed.slice(0, LISTED).map((line) => line.trim().replace(/\s+/, " "));
  const more = changed.length > LISTED ? `, and ${changed.length - LISTED} more` : "";
  return (
    `The folder is not clean: ${changed.length} ${changed.length === 1 ? "file is" : "files are"} ` +
    `changed or new (${shown.join("; ")}${more}). Commit them or put them away (git stash -u).`
  );
}

/** The checks that run after the quick git/Node checks, in order. */
export const CHECKS = [
  { name: "clearing stale build types", command: "npm", args: ["run", "clean:types"] },
  { name: "the type check", command: "npx", args: ["tsc", "--noEmit"] },
  { name: "the unit tests", command: "npm", args: ["test"] },
] as const;

/** Everything the guard asks of the machine, so a test can answer for it. */
export type Tools = {
  /** `process.version`. */
  nodeVersion: string;
  /** What a git command printed, or null if it failed. */
  git(args: string[]): string | null;
  /** Run a command with its output on screen. True when it ended with 0. */
  run(command: string, args: readonly string[]): boolean;
  /** Print a line of progress. */
  say(line: string): void;
};

/**
 * The whole decision: every reason the deploy must stop, or an empty list to
 * go on. The checks that take time are not started while a quick one fails,
 * and the unit tests are not started when the type check fails.
 */
export function guard(tools: Tools): string[] {
  const quick = [
    rejectNode(tools.nodeVersion),
    rejectBranch(tools.git(["rev-parse", "--abbrev-ref", "HEAD"])),
    rejectTree(tools.git(["status", "--porcelain"])),
  ].filter((why): why is string => why !== null);
  if (quick.length > 0) return quick;

  for (const check of CHECKS) {
    const line = `${check.command} ${check.args.join(" ")}`;
    tools.say(`Deploy guard: ${check.name} (${line})`);
    if (!tools.run(check.command, check.args))
      return [`${check.name[0].toUpperCase()}${check.name.slice(1)} did not pass (${line}).`];
  }
  return [];
}

export function main(): void {
  const why = guard({
    nodeVersion: process.version,
    git(args) {
      const out = spawnSync("git", args, { encoding: "utf8" });
      return out.status === 0 ? out.stdout : null;
    },
    run(command, args) {
      return spawnSync(command, [...args], { stdio: "inherit" }).status === 0;
    },
    say: (line) => console.log(line),
  });

  if (why.length > 0) {
    console.error(
      `\nThe deploy stopped before anything was built:\n` +
        why.map((line) => `  - ${line}`).join("\n") +
        `\nNothing was built or uploaded.\n`,
    );
    process.exit(1);
  }
  console.log(
    `Deploy guard: Node ${process.version}, branch ${DEPLOY_BRANCH}, folder clean, ` +
      `stale build types cleared, type check and unit tests passed.`,
  );
}
