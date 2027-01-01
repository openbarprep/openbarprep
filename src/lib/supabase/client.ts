"use client";

import { createBrowserClient } from "@supabase/ssr";

/**
 * Supabase client for Client Components. Unused: every Supabase call runs on
 * the server, and the sign-in cookie is `httpOnly` (see `cookie-options.ts`),
 * so this client could not see the session. Kept for reference.
 */
export const supabaseBrowser = () =>
  createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
