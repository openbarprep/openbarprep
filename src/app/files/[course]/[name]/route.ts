/**
 * The file route: every PDF in the set, under `next dev` and `next start`.
 * Every file is free and needs no account, so the only check is the name: it
 * must be one of the PDFs in the course's own folder. On the live site
 * Cloudflare serves the same addresses from its asset store before the worker
 * is asked (`scripts/stage-bundle.ts` says why).
 */

import { createReadStream, readdirSync, statSync } from "node:fs";
import { Readable } from "node:stream";
import { coursePath, listCourses } from "@/lib/content/course";
import { isAllowedFile } from "@/lib/files";

const notFound = () => new Response("Not found", { status: 404 });

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ course: string; name: string }> },
) {
  const { course, name } = await params;
  if (!listCourses().includes(course)) return notFound();

  let allowed: string[];
  try {
    allowed = readdirSync(coursePath(course, "files"));
  } catch {
    return notFound();
  }
  if (!isAllowedFile(name, allowed)) return notFound();

  // Streamed, not read whole: a 30 MB book should not sit in memory once per
  // reader. The size still comes from `statSync`, so `Content-Length` is
  // exact and the browser can draw a progress bar.
  const path = coursePath(course, "files", name);
  let size: number;
  let body: ReadableStream;
  try {
    size = statSync(path).size;
    body = Readable.toWeb(createReadStream(path)) as ReadableStream;
  } catch {
    return notFound();
  }

  return new Response(body, {
    headers: {
      "Content-Type": "application/pdf",
      // Inline: a reader who clicks a row gets the PDF in the browser's own
      // viewer and can still save it from there.
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "public, max-age=3600",
      "Content-Length": String(size),
    },
  });
}
