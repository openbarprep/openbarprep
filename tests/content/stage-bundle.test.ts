/**
 * What travels in the worker bundle, and what stays behind.
 *
 * This is the one script whose mistakes cannot be seen anywhere but a deploy:
 * the worker has no disk and no sources to fall back to, so a compiled file
 * left out of the bundle is a course that renders empty in production and
 * renders perfectly everywhere else. The rule has three parts and all three
 * are cheap to get wrong — the sources the compile replaces stay behind, a
 * locale's chapters stay behind with them, and `compiled/` must ALWAYS travel,
 * including the `compiled/chapters/` folder whose name is the same word as the
 * source folder next to it.
 *
 * Run over a course folder built here, in a project copy, so nothing touches
 * the real `courses/` or the real `.open-next/`.
 */

import { afterAll, beforeAll, describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A project copy with one two-locale course in it, already "compiled". */
function project(): string {
  const cwd = mkdtempSync(join(tmpdir(), "obr-stage-"));
  for (const f of ["package.json", "tsconfig.json"]) {
    cpSync(join(process.cwd(), f), join(cwd, f));
  }
  cpSync(join(process.cwd(), "scripts"), join(cwd, "scripts"), { recursive: true });
  symlinkSync(join(process.cwd(), "node_modules"), join(cwd, "node_modules"));

  mkdirSync(join(cwd, ".open-next"), { recursive: true });
  writeFileSync(join(cwd, ".open-next", "worker.js"), "// stub\n");
  // The server half's build id, which the worker entry is keyed on (F4-07).
  mkdirSync(join(cwd, ".open-next", "server-functions", "default", ".next"), { recursive: true });
  writeFileSync(join(cwd, ".open-next", "server-functions", "default", ".next", "BUILD_ID"), "build-abc123\n");

  const course = join(cwd, "courses", "mpre");
  const file = (...parts: string[]) => {
    const path = join(course, ...parts);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, "x");
  };

  file("manifest.yaml");
  file("audio.yaml");
  file("products", "about.md");
  file("files", "01-BOOK.pdf");
  file("files", "sizes.json");
  // The sources the compile replaces, English and French.
  file("chapters", "09-ch07.md");
  file("questions", "bank", "round-01-a.yaml");
  file("cards", "03-ch01.yaml");
  file("fr", "chapters", "09-ch07.md");
  // What replaces them.
  file("compiled", "manifest.json");
  file("compiled", "chapters", "07.json");
  file("compiled", "chapters", "index.json");
  file("compiled", "fr", "chapters", "07.json");

  return cwd;
}

describe("stage-bundle", () => {
  let cwd = "";

  beforeAll(() => {
    cwd = project();
    execFileSync("npx", ["tsx", "scripts/stage-bundle.ts"], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, NEXT_PUBLIC_SITE_URL: "https://site.example" },
    });
  }, 60_000);

  afterAll(() => {
    if (cwd) rmSync(cwd, { recursive: true, force: true });
  });

  const staged = (...parts: string[]) =>
    existsSync(join(cwd, ".open-next", "courses", "mpre", ...parts));

  it("stages the files the loaders open at request time", () => {
    expect(staged("manifest.yaml")).toBe(true);
    expect(staged("products", "about.md")).toBe(true);
    expect(staged("files", "sizes.json")).toBe(true);
  });

  // Two switches in series, and this is the one that has to be on the worker:
  // the manifest says a course ships audio, this file says which sections.
  it("stages audio.yaml", () => {
    expect(staged("audio.yaml")).toBe(true);
  });

  it("stages every compiled file, chapters included", () => {
    expect(staged("compiled", "manifest.json")).toBe(true);
    expect(staged("compiled", "chapters", "07.json")).toBe(true);
    expect(staged("compiled", "chapters", "index.json")).toBe(true);
    expect(staged("compiled", "fr", "chapters", "07.json")).toBe(true);
  });

  it("leaves behind the sources the compile replaces", () => {
    expect(staged("chapters", "09-ch07.md")).toBe(false);
    expect(staged("questions", "bank", "round-01-a.yaml")).toBe(false);
    expect(staged("cards", "03-ch01.yaml")).toBe(false);
  });

  it("leaves a locale's chapters behind with them", () => {
    expect(staged("fr", "chapters", "09-ch07.md")).toBe(false);
  });

  it("sends the PDFs to the asset store instead", () => {
    expect(staged("files", "01-BOOK.pdf")).toBe(false);
    expect(
      existsSync(join(cwd, ".open-next", "assets", "files", "mpre", "01-BOOK.pdf")),
    ).toBe(true);
  });

  // F4-07: the worker's entry, written for this one build.
  it("writes the worker entry with this build's id, site address and courses", () => {
    const entry = readFileSync(join(cwd, ".open-next", "obr-worker.js"), "utf8");
    expect(entry).toContain('import worker from "./worker.js";');
    expect(entry).toContain('import { wrapWorker } from "../src/lib/edge-cache.ts";');
    expect(entry).toContain('export * from "./worker.js";');
    expect(entry).toContain(
      'wrapWorker(worker, {"buildId":"build-abc123","siteUrl":"https://site.example","courses":["mpre"]})',
    );
  });
});

describe("stage-bundle without a build id", () => {
  it("stops, rather than write an entry keyed on nothing", () => {
    const cwd = project();
    try {
      rmSync(join(cwd, ".open-next", "server-functions"), { recursive: true, force: true });
      let failed = false;
      try {
        execFileSync("npx", ["tsx", "scripts/stage-bundle.ts"], { cwd, encoding: "utf8", stdio: "pipe" });
      } catch {
        failed = true;
      }
      expect(failed).toBe(true);
      expect(existsSync(join(cwd, ".open-next", "obr-worker.js"))).toBe(false);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }, 60_000);
});
