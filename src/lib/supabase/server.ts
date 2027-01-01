import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { authCookieOptions } from "./cookie-options";

/**
 * Supabase client for Server Components, Route Handlers and Server Actions.
 * Reads and writes the auth cookies through Next's cookie store.
 */
export async function supabaseServer() {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    const unavailable = {
      name: "AuthRetryableFetchError",
      status: 0,
      message: "Supabase keys not configured",
    };
    const expired = {
      name: "AuthApiError",
      status: 403,
      code: "otp_expired",
      message: "Token has expired or is invalid",
    };
    return {
      auth: {
        getUser: async () => ({ data: { user: null }, error: unavailable }),
        verifyOtp: async () => ({ data: { user: null, session: null }, error: expired }),
        signInWithPassword: async () => ({ data: { user: null, session: null }, error: unavailable }),
        signUp: async () => ({ data: { user: null, session: null }, error: unavailable }),
        resend: async () => ({ data: { user: null, session: null }, error: unavailable }),
        resetPasswordForEmail: async () => ({ data: null, error: unavailable }),
        updateUser: async () => ({ data: { user: null }, error: unavailable }),
        signOut: async () => ({ error: null }),
      },
    } as unknown as ReturnType<typeof createServerClient>;
  }
  const store = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: authCookieOptions(),
      cookies: {
        getAll: () => store.getAll(),
        // Next's `cookies()` store can set cookies but has no response to
        // attach headers to, so the library's no-cache headers (see
        // middleware.ts) never reach the browser from here — only the
        // middleware run sends them. Calling `cookies()` at all still marks
        // whatever response uses this client as dynamic, so it is not
        // statically cached either way.
        setAll: (all) => {
          try {
            all.forEach(({ name, value, options }) =>
              store.set(name, value, options),
            );
          } catch {
            // Called from a Server Component, where cookies are read-only.
            // The middleware refreshes the session instead.
          }
        },
      },
    },
  );
}

// Kept in a file of its own so the middleware can ask it too.
export { hasSupabaseSession } from "./session-cookie";

/**
 * The signed-in user, or null. Verified against the auth server.
 * Wrapped in `React.cache` so multiple calls within one request (e.g. a
 * layout and a page both checking auth) share a single `getUser()` round trip.
 */
export const currentUser = cache(async () => {
  // With no keys configured there is no session to read, and the client
  // constructor throws rather than answering. The middleware already counts
  // every visitor as signed out in that case (see middleware.ts); a page
  // asking the same question gets the same answer instead of a 500.
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
    return null;
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  return data.user;
});
