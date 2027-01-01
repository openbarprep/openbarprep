import { createServerClient } from "@supabase/ssr";
import { authCookieOptions } from "./cookie-options";
import { hasSupabaseSession } from "./session-cookie";
import { safeNext } from "@/lib/safe-next";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Routes that need a signed-in user, now that every study URL carries the
 * course: `/mpre/today`, `/mpre/progress`. `start` is here for the same
 * reason Today is: it is the form that writes a plan, and a plan is written
 * against an account. `chapters` is deliberately absent —
 * the course text stays readable without an account — and so is `practice`,
 * which phase 3 opens to visitors: a round, a mixed set and the cards all run
 * signed out, and nothing is saved. `practice/misses` is public too: the page
 * has a signed-out screen of its own that says what a miss is and offers an
 * account, which is a better answer to a visitor than a sign-in redirect.
 *
 * The first segment is the course id and is not checked here; an id that does
 * not exist is the layout's 404, not a sign-in redirect. The trailing
 * `(/|$)` is what keeps `/mpre/settings-help` public.
 *
 * The old course-less paths (`/today`, `/chapters` …) are redirect pages and
 * stay public: what they redirect to is protected, and that redirect target
 * is what a visitor is asked for an account for.
 *
 * `exams` is protected BELOW the list and not the list itself (F3-20 in the
 * October audit): `/mpre/exams` renders for a visitor, with the four papers
 * and one line about the account and the free PDF, while a paper
 * (`/mpre/exams/1`) and its results (`/mpre/exams/1/results`) still need an
 * account — a sitting is a row and a clock, and neither has anywhere to live
 * without one. Hence `exams\/` with the slash and no `$`.
 *
 * The five words `start`, `today`, `exams`, `progress` and `settings` are
 * reserved as second-segment path words: no first segment (course id or
 * otherwise) may reuse one of them for an unprotected route, or that route
 * would accidentally match this pattern and demand an account.
 */
const PROTECTED =
  /^\/[^/]+\/((start|today|progress|settings)(\/|$)|exams\/)/;

function needsAuth(path: string) {
  return PROTECTED.test(path);
}

/**
 * Headers safe to copy from `carry` onto the redirect one at a time with
 * `.set()`. Deliberately excludes `set-cookie` (multi-valued — `.set()`
 * replaces instead of appending, so copying it in a loop drops every cleared
 * cookie but the last) and `location` (the redirect sets its own) and any
 * Next-internal `x-middleware-*` header.
 */
const CARRY_HEADERS = ["cache-control", "pragma", "expires", "vary"] as const;

/**
 * Redirect to a page of ours (`to`), remembering where the visitor was headed.
 * The query string goes with the path (F3-18): `/mpre/exams/1/results?session=…`
 * has to come back as itself, not as the newest results. It goes through
 * `safeNext` here as well as on the page it lands on, so nothing but a path on this site
 * is ever written into the link.
 * Anything Supabase wrote on `carry` (usually clearing an expired session) is
 * copied over: cookies via the cookies API (so every cleared cookie survives
 * as its own `Set-Cookie`), and only the allowlisted cache headers — most
 * importantly `Cache-Control`, so a redirect that clears a session is never
 * handed to a CDN as cacheable. `set-cookie` and `location` are never copied
 * through the header loop.
 */
function redirectWithNext(to: string, req: NextRequest, carry?: NextResponse) {
  const path = req.nextUrl.pathname;
  const url = req.nextUrl.clone();
  url.pathname = to;
  url.search = "";
  url.searchParams.set("next", safeNext(path + req.nextUrl.search, path));
  const res = NextResponse.redirect(url);
  carry?.cookies.getAll().forEach((c) => res.cookies.set(c));
  for (const name of CARRY_HEADERS) {
    const v = carry?.headers.get(name);
    if (v !== null && v !== undefined) res.headers.set(name, v);
  }
  return res;
}

/** To sign-in: for a browser that has been signed in before. */
export function toSignIn(req: NextRequest, carry?: NextResponse) {
  return redirectWithNext("/sign-in", req, carry);
}

/**
 * To `/account`, the page that says what the asked-for page is for and offers
 * a free account first and sign-in second (W2 in the December audit). For a
 * visitor, who used to meet a bare sign-in form.
 */
export function toAccountDoor(req: NextRequest, carry?: NextResponse) {
  return redirectWithNext("/account", req, carry);
}

/**
 * Refreshes the Supabase session cookie on every request and guards the
 * protected routes. With no Supabase keys configured, every visitor counts as
 * signed out: public paths pass through, protected paths are turned away.
 *
 * Nobody without a verified user gets past a protected path. The sign-in
 * cookie decides only WHERE they are sent: a browser that carries one belongs
 * to a reader who has an account (the session ran out, or Supabase is not
 * answering), so it goes to sign-in as before and is not told to create one.
 */
export async function updateSession(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  // Asked now, before the library can clear a dead session's cookies.
  const turnAway = hasSupabaseSession(req.cookies) ? toSignIn : toAccountDoor;

  if (!supabaseUrl || !supabaseKey) {
    return needsAuth(path)
      ? turnAway(req)
      : NextResponse.next({ request: req });
  }

  let res = NextResponse.next({ request: req });

  const sb = createServerClient(supabaseUrl, supabaseKey, {
    cookieOptions: authCookieOptions(),
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (all, headers) => {
        all.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        all.forEach(({ name, value, options }) =>
          res.cookies.set(name, value, options),
        );
        // A response that sets auth cookies must never be cached by a CDN.
        Object.entries(headers ?? {}).forEach(([k, v]) => res.headers.set(k, v));
      },
    },
  });

  const {
    data: { user },
  } = await sb.auth.getUser();

  if (needsAuth(path) && !user) return turnAway(req, res);

  return res;
}
