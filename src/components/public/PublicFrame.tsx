/**
 * The public frame: the pages a visitor meets before there is any account.
 *
 * Not the study shell: no sidebar, a thin bar with the house wordmark and
 * four links, a centred column, and a small footer. The course link is built
 * from the course folder on disk rather than typed here.
 *
 * It DOES resolve the session, the same way the study layout does and for the
 * same reason: a reader who is signed in was being offered "Sign in" on every
 * house page — the corrections page, the downloads, About — as though the
 * account they were holding did not exist. The cost is bounded exactly as it
 * is over there: the cookie is a string comparison, and `currentUser()` is
 * asked only when the cookie is there, so a visitor with no account pays for
 * nothing.
 *
 * The box holds the SAME two letters the study header holds. It used to hold
 * the first two letters of the address instead, so a reader called "E2E
 * Reader" was "ER" inside the course and "E2" the moment they stepped out to
 * read a correction: two identities for one person, on one site. The owner's
 * ruling is that they agree, and the price is named here rather than hidden:
 * one profile read per signed-in view of a house page. It goes through
 * `readDisplayName()`, which is the study layout's own cached read, so it is
 * one query and not a second one, and it is asked ONLY when the cookie is
 * there. A visitor with no account still pays for nothing at all, and a
 * profile that will not read falls back to the address, as it does over
 * there.
 *
 * Reading the cookie is what makes these pages render per request rather than
 * at build time. That is the trade, and it is the right way round: a page
 * that tells a signed-in reader to sign in is wrong on every load, and the
 * pages under this frame are small.
 *
 * The footer carries Corrections beside Terms and Privacy: the Terms promise
 * a corrections page, and a promise nobody can find is not one.
 *
 * The auth pages sit in it too. A visitor who clicks "Sign in" should land on
 * the same site they were reading, not on a bare column with nothing around
 * it, so `(public)/layout.tsx` and `(auth)/layout.tsx` both render this.
 *
 * The bar and the footer are drawn by `PublicChrome`, which the 404 and the
 * error page draw too; this file only works out what to hand it.
 */

import { cookies } from "next/headers";
import { PublicChrome } from "./PublicChrome";
import { initialsFor } from "@/components/shell/initials";
import { firstCourse } from "@/lib/content/course";
import { currentUser, hasSupabaseSession } from "@/lib/supabase/server";
import { readDisplayName } from "@/app/(study)/[course]/enrollment-read";
import type { Theme } from "@/lib/theme";

/** The theme cookie's value, when it holds one of the two themes. */
function savedTheme(all: { name: string; value?: string }[]): Theme | undefined {
  const value = all.find((c) => c.name === "obr-theme")?.value;
  return value === "dark" || value === "light" ? value : undefined;
}

export async function PublicFrame({ children }: { children: React.ReactNode }) {
  const course = firstCourse();
  const store = await cookies();
  // No cookie, no session to verify: `getUser()` would spend a round trip on
  // the auth server proving what the absent cookie already said.
  const user = hasSupabaseSession(store) ? await currentUser() : null;
  // Only for a reader who is actually holding a session: `readDisplayName`
  // checks the cookie again itself and answers null without a query when
  // there is none, but a visitor should not reach it at all.
  const displayName = user ? await readDisplayName() : null;
  const initials = user ? initialsFor(displayName, user.email ?? null) : null;
  // The theme switch's first paint, off the same cookie the pre-paint script
  // reads. Absent (a first visit), the switch reads the page once it loads.
  const theme = savedTheme(store.getAll());
  return (
    <PublicChrome course={course} initials={initials} theme={theme}>
      {children}
    </PublicChrome>
  );
}
