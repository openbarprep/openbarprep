import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { isUnavailable } from "@/lib/supabase/auth-errors";
import { safeNext } from "@/lib/safe-next";

/** The new-password page: a link headed there is a reset link. */
const RESET_PAGE = "/reset/update";

/**
 * Where every emailed link lands. Two kinds arrive:
 *
 * - A sign-up confirmation link carries `token_hash` (the Supabase "Confirm
 *   signup" template adds it to this address). It is passed on, untouched,
 *   to `/auth/confirm`, which checks it only when the reader presses the
 *   button, so a mail scanner that opens the link does not use it up.
 * - A reset link (and any sign-up link sent before the template changed)
 *   carries a one-time `code`, traded here for a session cookie. That trade
 *   needs a cookie the asking browser holds, so it fails anywhere else.
 *
 * A dead link goes back to sign-in, with which kind it was, so the page can
 * say what went wrong and offer the right "send a new link" box.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const next = url.searchParams.get("next");
  const kind = safeNext(next) === RESET_PAGE ? "reset" : "signup";
  // A dead sign-up link keeps where the reader was headed, so the new link
  // the box sends goes there too. A reset link's destination is always the
  // new-password page, which the reset action adds itself.
  const keep =
    kind === "signup" && next
      ? `&next=${encodeURIComponent(safeNext(next, "/mpre/start"))}`
      : "";
  const toSignIn = (error: "link" | "unavailable") =>
    NextResponse.redirect(
      new URL(
        error === "link" ? `/sign-in?error=link&kind=${kind}${keep}` : "/sign-in?error=unavailable",
        url.origin,
      ),
    );

  // Supabase reports a dead or already-used link by sending the visitor here
  // with an error in the query string instead of a code. Answer that first,
  // so we never fall through to the code branch with nothing to exchange.
  if (url.searchParams.has("error") || url.searchParams.has("error_description"))
    return toSignIn("link");

  const tokenHash = url.searchParams.get("token_hash");
  if (tokenHash) {
    const confirm = new URL("/auth/confirm", url.origin);
    confirm.searchParams.set("token_hash", tokenHash);
    confirm.searchParams.set("type", url.searchParams.get("type") ?? "");
    if (next) confirm.searchParams.set("next", safeNext(next, "/mpre/start"));
    return NextResponse.redirect(confirm);
  }

  const code = url.searchParams.get("code");
  if (code) {
    const sb = await supabaseServer();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(safeNext(next), url.origin));
    if (isUnavailable(error)) return toSignIn("unavailable");
  }
  return toSignIn("link");
}
