/**
 * The public frame's bar and footer, drawn from what they are handed.
 *
 * `PublicFrame` (an async server component) works out who is signed in and
 * hands that here. The 404 and the error page cannot use it: the 404 is kept
 * free of any session read (see `not-found.tsx`), and the error page is a
 * client component that cannot render an async one at all. They used to copy
 * the bar out by hand, and the copies drifted: the 404's menu had lost
 * Downloads (F2-11) and the error page had no bar or footer at all (F2-22).
 * Now all three draw this one, so the menu is the same everywhere.
 *
 * Nothing in here touches the server, so a client component can render it.
 */

import Link from "next/link";
import { PublicThemeSwitch } from "@/components/shell/ThemeSwitch";
import type { Theme } from "@/lib/theme";
import { t } from "@/lib/messages";
import { FooterLinks } from "./FooterLinks";

export type PublicCourse = { id: string; name: string } | null;

export function PublicChrome({
  course,
  initials = null,
  theme,
  children,
}: {
  course: PublicCourse;
  /** The signed-in reader's two letters, or null for a visitor. */
  initials?: string | null;
  /** The theme the server read off the cookie, when it read one. */
  theme?: Theme;
  children: React.ReactNode;
}) {
  return (
    <div className="pub">
      <header className="pubbar">
        <div className="pubbar-in">
          <Link href="/" className="pubmark tap">
            Open Bar Prep
          </Link>
          <nav className="pubnav" aria-label={t("public.siteNav")}>
            {course ? <Link href={`/${course.id}`} className="tap">{course.name}</Link> : null}
            {course ? (
              <Link href={`/${course.id}/downloads`} className="tap">{t("public.downloads")}</Link>
            ) : null}
            <Link href="/about" className="tap">{t("public.about")}</Link>
            {/* Signed in: the way back into the course, and the account box
                the study header wears. Signed out: the word that starts one. */}
            {initials && course ? (
              <>
                <Link href={`/${course.id}/today`} className="tap">{t("nav.today")}</Link>
                <Link
                  href={`/${course.id}/settings`}
                  className="pubnav-you tap"
                  aria-label={`${t("header.account")} ${initials}`}
                >
                  {initials}
                </Link>
              </>
            ) : (
              <Link href="/sign-in" className="tap">{t("header.signIn")}</Link>
            )}
          </nav>
          {/* The course header's switch, here too (F2-25): the house pages
              followed the reader's choice but offered no way to change it. */}
          <PublicThemeSwitch initial={theme} className="pubtheme tap" />
        </div>
      </header>

      <main id="main" className="pubmain">{children}</main>

      <footer className="pubfoot">
        <div className="pubfoot-in">
          <span className="nodot pubfoot-item">
            <span className="pubfoot-house">Open Bar Prep</span>
            <span className="pubfoot-sep" aria-hidden>
              ·
            </span>
          </span>
          <FooterLinks />
          <span className="pubfoot-free">
            {t("public.free")}. {t("public.independent")}
          </span>
        </div>
      </footer>
    </div>
  );
}
