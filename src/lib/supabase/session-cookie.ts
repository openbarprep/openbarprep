/** The part of Next's cookie store this file needs: the names on it. */
type CookieNames = { getAll: () => { name: string }[] };

/**
 * True when the request carries a Supabase auth cookie. The library names
 * them `sb-<project ref>-auth-token`, and splits a long one into
 * `sb-<ref>-auth-token.0`, `.1` and so on.
 *
 * A public page can ask this first and skip `currentUser()` entirely when the
 * answer is no: with no cookie there is nothing to verify, and `getUser()`
 * would otherwise spend a round trip to the auth server proving it.
 */
export function hasSupabaseSession(store: CookieNames): boolean {
  return store
    .getAll()
    .some(
      (c) =>
        c.name.startsWith("sb-") &&
        (c.name.endsWith("-auth-token") || c.name.includes("-auth-token.")),
    );
}
