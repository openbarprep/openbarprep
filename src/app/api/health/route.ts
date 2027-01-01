/**
 * `GET /api/health`: 200 and the word `ok` when the database answers, 503
 * and `database unreachable` when it does not (December audit, BE-14).
 *
 * For an uptime checker, which also keeps a free database awake. It needs no
 * sign-in, reads no cookie and sets none, and the middleware lets it through
 * without looking for a session (`src/middleware.ts`). The answer is
 * remembered for 30 seconds inside the running worker, so a flood of visits
 * cannot reach the database (`src/lib/health.ts`).
 *
 * Never cached: not by a browser, not by Cloudflare. A remembered "ok" from
 * an hour ago is the one answer a health address must never give. The edge
 * copy of the reading pages does not keep it either (it is not on that
 * list), and `robots.txt` keeps crawlers off `/api`.
 *
 * `x-obr-health` says which kind of answer this is: `asked` (this visit
 * asked the database) or `remembered` (an answer at most 30 seconds old).
 */

import { databaseAnswers } from "@/lib/health";

// Never worked out at build time: the answer is about this minute.
export const dynamic = "force-dynamic";

export async function GET() {
  const { ok, asked } = await databaseAnswers();
  return new Response(ok ? "ok" : "database unreachable", {
    status: ok ? 200 : 503,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "private, no-cache, no-store, max-age=0, must-revalidate",
      "x-obr-health": asked ? "asked" : "remembered",
    },
  });
}
