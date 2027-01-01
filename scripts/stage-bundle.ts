/**
 * Put the course content where the deployed worker can reach it.
 *
 * A Cloudflare worker has no disk. What it has is a read-only virtual
 * filesystem holding the files that were uploaded with it, rooted at the
 * bundle folder — so `process.cwd()` inside the worker is the folder that
 * `main` sits in, which is `.open-next/`. The loaders read
 * `join(process.cwd(), "courses", ...)`, so the text files have to end up at
 * `.open-next/courses/`. `find_additional_modules` in `wrangler.jsonc` then
 * uploads everything under there that the `rules` globs name.
 *
 * The PDFs do not go with them. Nothing on the server ever opens them, and
 * the ten PDFs are eleven megabytes, so they go to `.open-next/assets/`
 * instead, which Cloudflare serves from its own static-asset store at no cost
 * to the worker.
 * The consequence is written down in the README: a PDF served from assets is
 * public, which every file here is, and the file route no longer sees the
 * request.
 *
 * Neither do the question YAML, the chapter markdown or the card files. They
 * are the sources `scripts/compile-content.ts` reads, and the worker reads
 * `compiled/` instead. (Staging both once put the bundle at 3,411 KiB gzipped,
 * over the free plan's old 3,072 KiB limit. The limit that applies now is
 * Cloudflare's 64 MiB uncompressed (9 Oct 2026: 12,889 KiB, gzip 2,814), so
 * size is no longer the reason; shipping files nothing reads still is.) So
 * the rule is: the
 * three folders the compile replaces stay behind; everything else the loaders
 * open at request time travels (the manifest, the products, `sizes.json`).
 *
 * The consequence is that `compiled/` is not a cache in the deployed worker,
 * it is the content — there is nothing to fall back to. Which is why this
 * script refuses to stage a course that has not been compiled.
 *
 * Last, it writes the worker's entry, `.open-next/obr-worker.js` (the
 * `main` in `wrangler.jsonc`): the OpenNext worker with the edge copy of the
 * public reading pages in front of it (`src/lib/edge-cache.ts`, F4-07). The
 * entry is written here, not kept in the repo, because three of its values
 * belong to this one build: Next's build id (new on every build, so a deploy
 * never serves an older deploy's page), the site address the build used, and
 * the course ids. It sits in `.open-next/` beside `worker.js` because the
 * folder `main` sits in is the worker's filesystem root, where the content
 * loaders look for `courses/`.
 *
 * Runs after `opennextjs-cloudflare build` and before the deploy.
 */

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { loadEnvConfig } from "@next/env";

const root = process.cwd();
const courses = join(root, "courses");
const out = join(root, ".open-next");

if (!existsSync(join(out, "worker.js"))) {
  console.error("No .open-next/worker.js — run `opennextjs-cloudflare build` first.");
  process.exit(1);
}

/** The folders `compiled/` stands in for — see the note at the top. */
const COMPILED_AWAY = new Set(["chapters", "questions", "cards"]);

/** The folder that stands in for them, which must always travel. */
const COMPILED_DIR = "compiled";

// 0. Nothing ships uncompiled: in the worker there is no source to fall back
//    to, so a missing `compiled/` is a course that renders empty.
for (const course of readdirSync(courses)) {
  if (!existsSync(join(courses, course, "manifest.yaml"))) continue;
  if (existsSync(join(courses, course, "compiled", "manifest.json"))) continue;
  console.error(
    `No courses/${course}/compiled/ — run \`npm run compile-content\` first.`,
  );
  process.exit(1);
}

// 1. The text content, minus the PDFs and minus the sources the compile
//    replaces, next to the worker.
const text = join(out, "courses");
rmSync(text, { recursive: true, force: true });
cpSync(courses, text, {
  recursive: true,
  filter: (src) => {
    if (src.endsWith(".pdf")) return false;
    const rel = relative(courses, src).split(sep);
    // `<course>/<folder>` and everything under it.
    if (rel.length >= 2 && COMPILED_AWAY.has(rel[1])) return false;
    // `<course>/<locale>/chapters` and everything under it: a translated
    // chapter is a source the compile replaces, exactly like an English one.
    // NOT `<course>/compiled/chapters`, which is what replaces them and is
    // the only chapter text the worker has. `audio.yaml` and the manifest sit
    // at `<course>/` and travel as before.
    return !(rel.length >= 3 && rel[1] !== COMPILED_DIR && rel[2] === "chapters");
  },
});

// 2. The PDFs into the static assets, under the same URL the file route uses,
//    so a link that worked in development still works in production.
let pdfs = 0;
//    Wipe first, the same as the content above: copying alone would leave a
//    renamed or withdrawn PDF behind from an earlier build, still public at
//    its old URL.
rmSync(join(out, "assets", "files"), { recursive: true, force: true });
for (const course of readdirSync(courses)) {
  const from = join(courses, course, "files");
  if (!existsSync(from)) continue;
  const to = join(out, "assets", "files", course);
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    // PDFs and nothing else. `sizes.json` sits in the same folder and belongs
    // on the worker's side, where the downloads page reads it; served from
    // assets it would be a public file that is not a file of the set (the
    // file route's `isAllowedFile` refuses it for the same reason).
    if (!name.endsWith(".pdf")) continue;
    cpSync(join(from, name), join(to, name));
    pdfs++;
  }
}

const count = (dir: string): number =>
  readdirSync(dir, { withFileTypes: true }).reduce(
    (n, e) => n + (e.isDirectory() ? count(join(dir, e.name)) : 1),
    0,
  );

console.log(`staged ${count(text)} content files and ${pdfs} PDFs into .open-next/`);

// 3. The worker's entry, with this build's values baked in.
//
//    The build id: the one the server half of this build carries. Next makes
//    a new one on every build (`next.config.ts` sets no `generateBuildId`).
const buildIdFile = join(out, "server-functions", "default", ".next", "BUILD_ID");
if (!existsSync(buildIdFile)) {
  console.error("No build id in .open-next/ — run `opennextjs-cloudflare build` first.");
  process.exit(1);
}
const buildId = readFileSync(buildIdFile, "utf8").trim();
//    The site address exactly as `next build` saw it: the shell's value first,
//    then the env files, Next's own order (`loadEnvConfig` is the function
//    Next itself calls). It is a public value; nothing else is read from them.
loadEnvConfig(root, false);
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "";
const courseIds = readdirSync(courses).filter((c) => existsSync(join(courses, c, "manifest.yaml")));
const entry = `// Written by scripts/stage-bundle.ts for one build. Do not edit: the rules
// are in src/lib/edge-cache.ts.
import worker from "./worker.js";
import { wrapWorker } from "../src/lib/edge-cache.ts";
export * from "./worker.js";
export default wrapWorker(worker, ${JSON.stringify({ buildId, siteUrl, courses: courseIds })});
`;
writeFileSync(join(out, "obr-worker.js"), entry);
console.log(`wrote .open-next/obr-worker.js (build ${buildId}, site ${siteUrl || "unset: edge copy off"})`);
