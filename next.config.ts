import path from "node:path";
import type { NextConfig } from "next";
import { SECURITY_HEADERS } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // A build writes to its own folder so it never clobbers the dev server's
  // `.next` while someone has the site open on localhost.
  // (The Cloudflare adapter reads `.next` by name and ignores this, so the
  // dev server is stopped for a deploy build instead.)
  distDir: process.env.NEXT_DIST_DIR || ".next",

  // The site folder is the project root for file tracing (and, from it,
  // Turbopack's root). Without this Next guesses from the lockfiles it finds
  // and can pick a stray one in a folder above this, with a warning on every
  // build.
  outputFileTracingRoot: path.join(__dirname),

  // Workers have no image optimizer.
  images: { unoptimized: true },

  // No "x-powered-by: Next.js": no reason to tell anyone what runs the site.
  poweredByHeader: false,

  // `next dev` started by an AI agent writes an `AGENTS.md` into the site
  // folder (Next 16). This project does not want the
  // extra file.
  agentRules: false,

  // Security headers on everything the worker answers. The fixed files get
  // the same list from `public/_headers`; see `src/lib/security-headers.ts`.
  async headers() {
    return [{ source: "/:path*", headers: [...SECURITY_HEADERS] }];
  },

  // The content loaders read `courses/` at request time through
  // `join(process.cwd(), "courses", ...)`, and the tracer already follows that
  // — a build with no `outputFileTracingIncludes` at all traces the same 116
  // files, so the include that used to sit here was a no-op and its comment
  // ("name them here or they are absent") was wrong. What the deployed worker
  // actually reads is staged by `scripts/stage-bundle.ts` into
  // `.open-next/courses/`; the trace only fills the standalone server folder.
  //
  // So the only thing worth saying here is what to leave out. The ten PDFs are
  // 11 MB that nothing on the server ever opens: they are served from static
  // assets, and the staging step strips them from the worker's copy anyway.
  outputFileTracingExcludes: {
    "/**": ["./courses/**/*.pdf"],
  },
};

export default nextConfig;
