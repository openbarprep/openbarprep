/**
 * The course folder, already parsed.
 *
 * Every isolate that served a page used to run `js-yaml` over 2.45 MB of
 * question files and the markdown parser over 614 KB of chapters before it
 * could answer: ~50 ms of CPU locally, and the live worker's first signed-in
 * render cost 790 ms. The parse is the same every time — the files do not
 * change while the server runs, or between one isolate and the next — so it is
 * done once, at build time, and the worker reads JSON.
 *
 * `scripts/compile-content.ts` writes `courses/<id>/compiled/` with the SAME
 * parsers these loaders use, so what comes back here is exactly what parsing
 * the sources would have produced. The loaders fall back to parsing sources
 * when the folder is absent, so a checkout with no compile step still runs.
 *
 * Staleness is the danger, and the answer is a hash. `compiled/manifest.json`
 * records a sha256 over the sources of each group; outside production that
 * hash is checked the first time a group is read, and a mismatch falls back to
 * parsing sources with one line on the console. In production the check is
 * skipped — the sources are not even staged into the worker — and the build
 * and CI are what guarantee the compile is current.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { coursePath, courseRoot } from "./course";
import { localeChapterDirs } from "./locale";
import { SHORT_DIR } from "./view";

/** The folder `compile-content` writes, inside each course folder. */
export const COMPILED_DIR = "compiled";

/**
 * Bumped when the shape of a compiled file changes.
 *
 * A reader running new code against an old `compiled/` folder must fall back
 * to the sources rather than read fields that are no longer there.
 */
export const COMPILED_VERSION = 1;

/**
 * The groups the compile is split into — one hash and one set of sources each.
 *
 * They are the parses that cost something. `manifest.yaml`, `FACTS.json` and
 * the product markdown are small, single files and are read as they always
 * were.
 */
export const GROUPS = ["chapter-end", "bank", "sims", "cards", "plans", "chapters"] as const;

export type CompiledGroup = (typeof GROUPS)[number];

export type CompiledManifest = {
  version: number;
  course: string;
  /** sha256 over the sources of each group, keyed by group name. */
  groups: Record<string, string>;
};

/** The file each group's data is written to, under `compiled/`. */
export const GROUP_FILE: Record<CompiledGroup, string> = {
  "chapter-end": "questions-chapter-end.json",
  bank: "questions-bank.json",
  sims: "questions-sims.json",
  cards: "cards.json",
  plans: "plans.json",
  chapters: "chapters/index.json",
};

const YAML = /\.ya?ml$/;
const CHAPTER_SOURCE = /^\d\d-ch\d\d\.md$/;
const CARD_SOURCE = /^\d\d-ch\d\d\.ya?ml$/;

/* ── the switch ────────────────────────────────────────────────────────── */

/**
 * `OBR_CONTENT_COMPILED=off` makes every loader parse sources.
 *
 * Two callers need it: `compile-content` itself, which would otherwise
 * compile from its own last output, and the test run that proves the loaders
 * still agree with a fresh parse.
 */
function envEnabled(): boolean {
  const v = process.env.OBR_CONTENT_COMPILED;
  return v !== "off" && v !== "0" && v !== "false";
}

let enabled: boolean | null = null;

/** Force compiled reads on or off for this process. */
export function setCompiledEnabled(on: boolean) {
  enabled = on;
  clearCompiledCache();
}

/** Back to what the environment says. */
export function resetCompiledEnabled() {
  enabled = null;
  clearCompiledCache();
}

function compiledEnabled(): boolean {
  return enabled ?? envEnabled();
}

/* ── the sources behind a group ────────────────────────────────────────── */

/**
 * Every file a group is compiled from, in the order the parsers read them.
 *
 * The filters are the parsers' own: a file the loaders would ignore must not
 * be able to make the compiled output look stale.
 */
export function groupSources(course: string, group: CompiledGroup): string[] {
  const inDir = (dir: string[], keep: (f: string) => boolean): string[] => {
    const path = coursePath(course, ...dir);
    if (!existsSync(path)) return [];
    return readdirSync(path)
      .filter(keep)
      .sort()
      .map((f) => coursePath(course, ...dir, f));
  };

  switch (group) {
    case "chapter-end":
    case "bank":
    case "sims":
      return inDir(["questions", group], (f) => YAML.test(f));
    case "cards":
      return inDir(["cards"], (f) => CARD_SOURCE.test(f));
    case "plans":
      return ["schedules.md", "FACTS.json"]
        .map((f) => coursePath(course, "products", f))
        .filter((p) => existsSync(p));
    case "chapters":
      // Every locale's chapters, not only English: a translated file that
      // changes has to make the compiled folder stale the same way the book
      // does. A course with no locale folder — every course today — hashes
      // exactly the files it always did. The short chapters count too: they
      // compile into the same group.
      return [
        ["chapters"],
        [SHORT_DIR, "chapters"],
        ...localeChapterDirs(course).map((l) => [l, "chapters"]),
      ].flatMap(
        (dir) => inDir(dir, (f) => CHAPTER_SOURCE.test(f)),
      );
  }
}

/**
 * A sha256 over a group's sources — the file names as well as the bytes, so a
 * renamed or withdrawn file is a different hash even when the text is not.
 */
export function hashGroup(course: string, group: CompiledGroup): string {
  const h = createHash("sha256");
  for (const path of groupSources(course, group)) {
    h.update(path.slice(path.lastIndexOf("/") + 1));
    h.update("\0");
    h.update(readFileSync(path));
    h.update("\0");
  }
  return h.digest("hex");
}

/* ── reading it back ───────────────────────────────────────────────────── */

/** Verdicts and parsed files, keyed on the course root so a repointed root is safe. */
const verdicts = new Map<string, boolean>();
const parsed = new Map<string, unknown>();
const said = new Set<string>();

/** Forget the staleness verdicts and everything read out of `compiled/`. */
export function clearCompiledCache() {
  verdicts.clear();
  parsed.clear();
  said.clear();
}

/** One line per reason per process — a fallback should be noticed, not shouted. */
function sayOnce(key: string, line: string) {
  if (said.has(key) || process.env.NODE_ENV === "production") return;
  said.add(key);
  console.info(`[content] ${line}`);
}

function manifestOf(course: string): CompiledManifest | null {
  const path = coursePath(course, COMPILED_DIR, "manifest.json");
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as CompiledManifest;
  } catch {
    return null;
  }
}

/**
 * Whether this group's compiled files may be trusted, worked out once.
 *
 * In production the answer is "yes if the folder is there": the sources are
 * not staged into the worker, so there is nothing to compare against, and the
 * build is where a stale compile is caught. Everywhere else the group's
 * sources are hashed and compared.
 */
function usable(course: string, group: CompiledGroup): boolean {
  const key = `${courseRoot()}::${course}::${group}`;
  const held = verdicts.get(key);
  if (held !== undefined) return held;

  const verdict = decide(course, group);
  verdicts.set(key, verdict);
  return verdict;
}

function decide(course: string, group: CompiledGroup): boolean {
  if (!compiledEnabled()) return false;

  const m = manifestOf(course);
  if (!m) {
    sayOnce(
      `missing:${course}`,
      `no compiled/ for "${course}" — parsing sources. Run \`npm run compile-content\`.`,
    );
    return false;
  }
  if (m.version !== COMPILED_VERSION) {
    sayOnce(
      `version:${course}`,
      `compiled/ for "${course}" is version ${m.version}, this build reads ` +
        `${COMPILED_VERSION} — parsing sources. Run \`npm run compile-content\`.`,
    );
    return false;
  }
  if (process.env.NODE_ENV === "production") return true;

  if (m.groups[group] !== hashGroup(course, group)) {
    sayOnce(
      `stale:${course}:${group}`,
      `compiled/ for "${course}" is stale against ${group} — parsing sources. ` +
        "Run `npm run compile-content`.",
    );
    return false;
  }
  return true;
}

/**
 * One compiled file, or null when the loader should parse sources instead.
 *
 * `file` is relative to `compiled/`; `group` is the group whose hash stands
 * behind it, which is what makes one chapter's file as safe to trust as the
 * index that lists them.
 */
export function compiledData<T>(
  course: string,
  group: CompiledGroup,
  file: string = GROUP_FILE[group],
): T | null {
  if (!usable(course, group)) return null;

  const path = coursePath(course, COMPILED_DIR, ...file.split("/"));
  const key = `${courseRoot()}::${course}::${file}`;
  if (parsed.has(key)) return parsed.get(key) as T;
  if (!existsSync(path)) return null;

  let value: T;
  try {
    value = JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (e) {
    sayOnce(
      `unreadable:${course}:${file}`,
      `compiled/${file} for "${course}" would not parse (${String(e)}) — parsing sources.`,
    );
    return null;
  }
  parsed.set(key, value);
  return value;
}
