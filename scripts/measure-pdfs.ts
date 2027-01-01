import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Writes each PDF's size beside the PDFs, in `courses/mpre/files/sizes.json`.
 * Run `npm run measure-pdfs` after new PDFs are put there.
 *
 * The PDFs never reach the worker: `scripts/stage-bundle.ts` puts them in
 * Cloudflare's asset store. So the Downloads page cannot measure them where
 * it is drawn, and reads this file instead (`fileSizes()` in
 * `src/lib/files.ts`). `tests/content/pdf-sizes.test.ts` fails when the file
 * and the PDFs do not agree.
 */
const files = join(process.cwd(), "courses", "mpre", "files");
const sizes: Record<string, number> = {};
for (const f of readdirSync(files).sort())
  if (f.endsWith(".pdf")) sizes[f] = statSync(join(files, f)).size;
writeFileSync(join(files, "sizes.json"), `${JSON.stringify(sizes, null, 2)}\n`);
console.log(`measured ${Object.keys(sizes).length} PDFs`);
