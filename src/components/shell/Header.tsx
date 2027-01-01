"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useShell } from "./ShellState";
import { ThemeSwitch } from "./ThemeSwitch";
import { courseHref } from "@/lib/nav";
import { t } from "@/lib/messages";
import { withNext } from "@/lib/safe-next";

export function Header({
  course,
  courseName,
  countdown,
  userInitials,
}: {
  course: string;
  courseName: string;
  countdown: { label: string; days: number } | null;
  userInitials: string | null;
}) {
  const { theme, toggleTheme } = useShell();
  // The page to come back to after signing in, read here and not handed in by
  // the layout: a layout is drawn once and kept while the reader moves from
  // page to page, so its answer stayed the first page opened (W9 in the
  // December audit).
  const signInHref = withNext("/sign-in", usePathname());
  return (
    // Under 340 (the 320 of the smallest phones) the side padding and the
    // gaps tighten, so the site's name fits beside a countdown, the theme
    // control and the account box.
    <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-4 border-b border-g200 bg-paper px-5 max-[340px]:gap-2 max-[340px]:px-4 lg:px-6">
      {/* The course name is the way back to the course page from anywhere
          inside it, so it is a link and not a heading. */}
      <Link
        href={courseHref(course, "")}
        className="min-w-0 truncate font-display text-17 font-semibold"
      >
        {/* Below 1024 the side rail, which carries the site's name, is
            gone, so the header carries it instead (the phone header said
            only "MPRE", 5 Nov 2026). From 1024 the rail is back and the
            header names the course. The full course name also ran out of
            room at 390 ("The MPRE, Co…"); the site's name is shorter.

            Both names are in the markup and CSS chooses between them: a class
            toggle, not a measurement in JavaScript. A width read on the
            client would render the wrong one first and swap it after paint,
            and the server would have to guess. `hidden` is display:none, so
            only one of the two is ever in the accessibility tree. */}
        <span className="lg:hidden">Open Bar Prep</span>
        <span className="hidden lg:inline">{courseName}</span>
      </Link>
      <div className="flex items-center gap-3 max-[340px]:gap-2 sm:gap-4 lg:gap-5">
        {countdown && (
          /* Never wrapped: "MPRE · 60 days" broken over two lines on a
             phone pushed the header to 80px and squeezed the course name
             into a column. The name truncates instead; the countdown is the
             shorter and the more perishable of the two.

             At 640 and under the course label goes and the days stay
             ("60 days"): with it, "Open Bar Prep" truncated at 375 when
             signed in (7 Nov 2026). `max-[641px]` is `width < 641`. The
             label is only hidden from sight: a screen reader still hears
             "MPRE · 59 days". */
          <span className="whitespace-nowrap font-mono text-12 text-g700">
            <span className="mr-2 inline-block h-3 w-[2px] bg-sig align-middle" aria-hidden />
            <span className="max-[641px]:sr-only">{countdown.label} &middot; </span>
            {countdown.days}{" "}
            {countdown.days === 1 ? t("header.day") : t("header.days")}
          </span>
        )}
        {!countdown && userInitials && (
          /* It names a page, so it goes there (F2-05). `--g600`, like the
             rest of the header: `--g500` was 3.95:1 at 12px. Signed in only:
             a visitor has no Settings to set a date in. */
          <Link
            href={courseHref(course, "settings")}
            className="hidden font-mono text-12 text-g600 hover:text-ink sm:inline"
          >
            {t("header.noExamDate")}
          </Link>
        )}
        <ThemeSwitch
          dark={theme === "dark"}
          onToggle={toggleTheme}
          className="tap font-mono text-12 uppercase tracking-[.12em] text-g600 hover:text-ink aria-pressed:text-ink aria-pressed:underline aria-pressed:underline-offset-4"
        />
        {userInitials ? (
          /* The account box opens Settings. Phones have no Settings tab any
             more (six tabs ran their labels together at 375), so this is
             the way there at every width. */
          <Link
            href={courseHref(course, "settings")}
            aria-label={`${t("header.account")} ${userInitials}, ${t("nav.settings")}`}
            className="tap flex h-8 w-8 items-center justify-center border border-g300 font-mono text-12 hover:border-ink"
          >
            {userInitials}
          </Link>
        ) : (
          /* A question mark in a box says nothing and does nothing. The word
             does both, and brings the reader back to the page they were on. */
          <Link
            href={signInHref}
            className="tap font-mono text-12 uppercase tracking-[.12em] text-g600 hover:text-ink"
          >
            {t("header.signIn")}
          </Link>
        )}
      </div>
    </header>
  );
}
