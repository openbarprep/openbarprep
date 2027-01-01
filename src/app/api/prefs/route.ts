import { NextResponse } from "next/server";
import { cookies } from "next/headers";

const ALLOWED: Record<string, string[]> = { "obr-shell": ["collapsed", "expanded"], "obr-theme": ["light", "dark"], "obr-notes": ["short", "full"] };

export async function POST(req: Request) {
  // Same-origin only. The cookies this sets are SameSite=Lax, which a
  // cross-site form post can still reach, so a page on another site could
  // flip a reader's theme or collapse their sidebar. Browsers send `origin`
  // on every POST; a request whose origin is not ours is refused. A missing
  // origin (a same-origin fetch in some browsers, or a curl) is allowed
  // through — there is nothing to disagree with.
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const { key, value } = (body ?? {}) as { key?: unknown; value?: unknown };
  if (typeof key !== "string" || !Object.hasOwn(ALLOWED, key)) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (typeof value !== "string" || !ALLOWED[key].includes(value)) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  (await cookies()).set(key, value, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  return NextResponse.json({ ok: true });
}
