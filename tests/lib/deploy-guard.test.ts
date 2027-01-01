import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CHECKS,
  guard,
  rejectBranch,
  rejectNode,
  rejectTree,
  type Tools,
} from "../../scripts/deploy-guard";

/**
 * The guard `npm run deploy` runs before anything is built (December audit,
 * BE-18): Node 24 or newer, the branch `main`, a clean folder, clearing stale
 * build types (`npm run clean:types`), then the type check and the unit tests.
 * Its decisions are tested here with the machine answered for; the script
 * itself was run by hand on a branch and on a folder with changes (the build
 * report has the output).
 */

/** A machine where everything is as a deploy needs it, unless told otherwise. */
function machine(over: {
  node?: string;
  branch?: string | null;
  status?: string | null;
  failing?: string[];
}) {
  const ran: string[] = [];
  const said: string[] = [];
  const tools: Tools = {
    nodeVersion: over.node ?? "v24.22.3",
    git(args) {
      if (args[0] === "rev-parse") return over.branch === undefined ? "main\n" : over.branch;
      if (args[0] === "status") return over.status === undefined ? "" : over.status;
      throw new Error(`the guard asked git something new: ${args.join(" ")}`);
    },
    run(command, args) {
      const line = `${command} ${args.join(" ")}`;
      ran.push(line);
      return !(over.failing ?? []).includes(line);
    },
    say: (line) => said.push(line),
  };
  return { tools, ran, said };
}

describe("deploy guard: Node", () => {
  it("takes Node 24 and newer", () => {
    for (const v of ["v24.0.0", "v24.22.3", "v25.1.0", "v30.0.0", "24.1.0"]) {
      expect(rejectNode(v)).toBeNull();
    }
  });

  it("refuses anything older, and says which Node it found", () => {
    for (const v of ["v18.19.1", "v20.17.0", "v22.21.0", "v23.11.1"]) {
      const why = rejectNode(v);
      expect(why).toContain(v);
      expect(why).toContain("needs Node 24 or newer");
    }
  });

  it("refuses a version it cannot read", () => {
    for (const v of ["", "latest", "v", "vtwenty.4"]) expect(rejectNode(v)).not.toBeNull();
  });
});

describe("deploy guard: the branch", () => {
  it("takes main and nothing else", () => {
    expect(rejectBranch("main\n")).toBeNull();
    expect(rejectBranch("main")).toBeNull();
    for (const name of ["stage-1-safe", "master", "Main", "main-2", "feature/main"]) {
      expect(rejectBranch(`${name}\n`)).toContain(`The branch is ${name}.`);
    }
  });

  it("refuses when no branch is checked out, or git gave no answer", () => {
    expect(rejectBranch("HEAD\n")).toContain("No branch is checked out");
    expect(rejectBranch(null)).toContain("Git could not say");
    expect(rejectBranch("")).toContain("Git could not say");
  });
});

describe("deploy guard: the folder", () => {
  it("takes a folder with nothing changed", () => {
    expect(rejectTree("")).toBeNull();
    expect(rejectTree("\n")).toBeNull();
  });

  it("refuses a changed file, a staged file and a new file alike", () => {
    expect(rejectTree(" M README.md\n")).toContain("1 file is changed or new (M README.md)");
    expect(rejectTree("M  src/app/robots.ts\n")).toContain("(M src/app/robots.ts)");
    expect(rejectTree("?? src/app/stray.ts\n")).toContain("(?? src/app/stray.ts)");
    expect(rejectTree(" D package-lock.json\n")).toContain("(D package-lock.json)");
  });

  it("lists the first five and counts the rest", () => {
    const status = Array.from({ length: 8 }, (_, i) => ` M file-${i}.ts`).join("\n") + "\n";
    const why = rejectTree(status)!;
    expect(why).toContain("8 files are changed or new");
    expect(why).toContain("M file-4.ts, and 3 more");
    expect(why).not.toContain("file-5.ts");
  });

  it("refuses when git gave no answer", () => {
    expect(rejectTree(null)).toContain("Git could not say");
  });
});

describe("deploy guard: the whole decision", () => {
  it("goes on when all checks hold, clearing stale build types before the type check and unit tests", () => {
    const { tools, ran, said } = machine({});
    expect(guard(tools)).toEqual([]);
    expect(ran).toEqual(["npm run clean:types", "npx tsc --noEmit", "npm test"]);
    expect(said).toHaveLength(3);
  });

  it("runs clean:types, tsc, and vitest in that exact order", () => {
    expect(CHECKS.map((c) => `${c.command} ${c.args.join(" ")}`)).toEqual([
      "npm run clean:types",
      "npx tsc --noEmit",
      "npm test",
    ]);
  });

  it("stops on an old Node without running a check", () => {
    const { tools, ran } = machine({ node: "v18.19.1" });
    expect(guard(tools)).toHaveLength(1);
    expect(ran).toEqual([]);
  });

  it("stops on another branch without running a check", () => {
    const { tools, ran } = machine({ branch: "stage-1-safe\n" });
    expect(guard(tools)).toEqual(["The branch is stage-1-safe. A deploy goes from main."]);
    expect(ran).toEqual([]);
  });

  it("stops on a folder with changes without running a check", () => {
    const { tools, ran } = machine({ status: " M README.md\n?? notes.txt\n" });
    const why = guard(tools);
    expect(why).toHaveLength(1);
    expect(why[0]).toContain("2 files are changed or new");
    expect(ran).toEqual([]);
  });

  it("names every quick reason at once", () => {
    const { tools, ran } = machine({ node: "v22.21.0", branch: "HEAD\n", status: "?? x\n" });
    expect(guard(tools)).toHaveLength(3);
    expect(ran).toEqual([]);
  });

  it("stops when clearing stale build types fails, and does not start the type check", () => {
    const { tools, ran } = machine({ failing: ["npm run clean:types"] });
    expect(guard(tools)).toEqual(["Clearing stale build types did not pass (npm run clean:types)."]);
    expect(ran).toEqual(["npm run clean:types"]);
  });

  it("stops when the type check fails, and does not start the unit tests", () => {
    const { tools, ran } = machine({ failing: ["npx tsc --noEmit"] });
    expect(guard(tools)).toEqual(["The type check did not pass (npx tsc --noEmit)."]);
    expect(ran).toEqual(["npm run clean:types", "npx tsc --noEmit"]);
  });

  it("stops when the unit tests fail", () => {
    const { tools, ran } = machine({ failing: ["npm test"] });
    expect(guard(tools)).toEqual(["The unit tests did not pass (npm test)."]);
    expect(ran).toEqual(["npm run clean:types", "npx tsc --noEmit", "npm test"]);
  });

  it("stops when git gives no answer at all", () => {
    const { tools, ran } = machine({ branch: null, status: null });
    expect(guard(tools)).toHaveLength(2);
    expect(ran).toEqual([]);
  });
});

describe("npm run deploy", () => {
  const scripts = (
    JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }
  ).scripts;

  it("runs the guard before anything is built, and keeps the two key checks where they were", () => {
    const deploy = scripts.deploy;
    const order = [
      "[ -f .env.secrets ]",
      "npm run deploy-guard",
      "npm run check-deploy-env",
      "opennextjs-cloudflare build",
      "npm run check-bundle-env",
      "npm run stage-bundle",
      "opennextjs-cloudflare deploy",
    ].map((step) => deploy.indexOf(step));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // Every step is tied to the one before it with `&&`: a failed guard
    // cannot be stepped over.
    expect(deploy).toContain("} && npm run deploy-guard && npm run check-deploy-env && ");
    expect(scripts["deploy-guard"]).toBe("tsx scripts/deploy-guard-run.ts");
    // The start file only calls the guard: nothing in it can decide not to.
    const run = readFileSync("scripts/deploy-guard-run.ts", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .trim();
    expect(run).toBe('import { main } from "./deploy-guard";\n\nmain();');
    // And the guard itself has no "am I the file being run?" test left.
    expect(readFileSync("scripts/deploy-guard.ts", "utf8")).not.toMatch(/import\.meta\.url|process\.argv\[1\]/);
  });

  it("defines clean:types to clear both .next/types and .next-build/types", () => {
    expect(scripts["clean:types"]).toContain(".next/types");
    expect(scripts["clean:types"]).toContain(".next-build/types");
  });

  it("leaves the local preview alone: a branch may be served on this machine", () => {
    expect(scripts.preview).not.toContain("deploy-guard");
  });
});
