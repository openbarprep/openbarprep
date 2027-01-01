import { NextResponse, type NextRequest } from "next/server";
import { toCanonicalHost } from "@/lib/canonical-host";
import { updateSession } from "@/lib/supabase/middleware";
import { withSecurityHeaders } from "@/lib/security-headers";

/** The health address. Exact: `/api/healthy` and `/api/health/x` are not it. */
const HEALTH_PATH = "/api/health";

/**
 * Next.js 16 calls this file by a new name, `proxy.ts`, and prints a
 * "deprecated" note for `middleware.ts` on every build. It stays
 * `middleware.ts` on purpose (1 Nov 2026): Next.js 16 runs `middleware.ts`
 * the way 15 did (the edge runtime), while `proxy.ts` always runs as Node.js
 * code, and the Cloudflare adapter (1.20.15) warns that Node.js middleware
 * "is experimental in cloudflare, and not officially maintained by OpenNext
 * maintainers". Rename when the adapter supports `proxy.ts` fully, or
 * before Next.js removes the old name.
 *
 * www and workers.dev go to the public address first (see canonical-host.ts).
 *
 * The health address (`/api/health`, for the uptime checker) goes straight
 * through, first: no redirect to another host, no look for a session, so no
 * call to the sign-in service and no cookie set or cleared on its answer.
 */
export async function middleware(req: NextRequest) {
  if (req.nextUrl.pathname === HEALTH_PATH) return NextResponse.next();

  const elsewhere = toCanonicalHost(req);
  if (elsewhere) return withSecurityHeaders(elsewhere);

  const res = await updateSession(req);
  // A redirect the middleware answers with itself never reaches the
  // `headers()` list in next.config.ts on Cloudflare, so it carries the list
  // from here. Pages that pass through get it there; adding it twice to them
  // would only risk doubled values.
  return res.status >= 300 && res.status < 400 ? withSecurityHeaders(res) : res;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|files/|.*\\.(?:svg|png|jpg|pdf)$).*)",
  ],
};
