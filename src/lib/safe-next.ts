/** The base the path is measured against. Never a real host we talk to. */
const REF = "https://ref.invalid";

/** Control characters, and the backslash. See the note below. */
const REFUSED = /[\u0000-\u001f\u007f\\]/;

/**
 * Where to send someone after they sign in or follow an emailed link.
 * `next` reaches us through the query string, so a stranger can set it: only
 * a path on this site is allowed, never a URL to another host.
 *
 * The value is parsed rather than pattern-matched, because the URL parser is
 * the thing that will eventually read it and it is looser than it looks: it
 * reads a backslash as a slash and drops tabs, newlines and carriage returns
 * before it parses, so `/\evil.example` and `/<tab>/evil.example` both reach
 * another host while starting with a single slash. Those characters are
 * refused outright, and then anything that does not resolve back to our own
 * base is refused too.
 */
// The fallback is the site's one course.
export function safeNext(next: string | null | undefined, fallback = "/mpre/today") {
  try {
    if (!next) return fallback;
    if (REFUSED.test(next)) return fallback;
    const u = new URL(next, REF);
    if (u.origin !== REF) return fallback;
    const path = u.pathname + u.search + u.hash;
    // Defensive: a path of ours always starts with exactly one slash.
    if (!path.startsWith("/") || path.startsWith("//")) return fallback;
    return path;
  } catch {
    return fallback;
  }
}

/**
 * `href` with `?next=` added, so a reader who moves between the sign-in,
 * sign-up and reset pages still comes back to where they started (F3-18).
 * Nothing is added when `next` is empty or is not a path on this site: the
 * page it lands on runs `safeNext` again anyway, and a link that carries a
 * value that will be refused is a link that says more than it does.
 */
export function withNext(href: string, next: string | null | undefined): string {
  const safe = safeNext(next, "");
  return safe ? `${href}?next=${encodeURIComponent(safe)}` : href;
}
