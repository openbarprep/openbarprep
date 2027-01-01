"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useShell } from "./ShellState";
import { courseHref, isCurrent, studyAidLinks, type StudyPath } from "@/lib/nav";
import { t } from "@/lib/messages";
import { Mark } from "@/components/site/Mark";

const ITEMS: { path: StudyPath; label: string; short: string }[] = [
  { path: "today", label: t("nav.today"), short: "T" },
  { path: "chapters", label: t("nav.chapters"), short: "C" },
  { path: "practice", label: t("nav.practice"), short: "P" },
  { path: "exams", label: t("nav.exams"), short: "E" },
  { path: "progress", label: t("nav.progress"), short: "Pr" },
];

/** The middleware's own protected group (see `src/lib/supabase/middleware.ts`),
 * minus `start`, which never appears in this nav. A signed-out
 * reader who clicks one of these does not get the page itself —
 * B5 in the pre-beta audit — so these three wear the "account" tag when
 * signed out and the rest do not. Exams is no longer one of them (F3-20 in
 * the October audit): its list opens for a visitor and says itself, in a
 * sentence, what an account is for there. */
const ACCOUNT_ONLY = new Set<StudyPath>(["today", "progress", "settings"]);

/**
 * Whether Next may load a nav link's page in advance (F4-10 in the October
 * audit). For a signed-out reader the three account pages answer with a
 * redirect (to `/account`), so loading them in advance was three worker requests
 * on every page view that could never be used. Signed in, they are the pages
 * a reader moves between most, so the advance load stays (Next's default).
 * `false` turns it off; `undefined` leaves Next's default alone.
 */
export function navPrefetch(signedIn: boolean, path: StudyPath): false | undefined {
  return !signedIn && ACCOUNT_ONLY.has(path) ? false : undefined;
}

/**
 * The phone bar's tabs. Signed out, the pages a visitor can open come first
 * and the two locked ones last (W12 in the December audit): the first thing
 * in the bar was a lock. The order within each half stays.
 */
function tabs(signedIn: boolean) {
  if (signedIn) return ITEMS;
  const locked = (it: { path: StudyPath }) => ACCOUNT_ONLY.has(it.path);
  return [...ITEMS.filter((it) => !locked(it)), ...ITEMS.filter(locked)];
}

/** The small mono tag itself, next to a nav label. Plain text and not
 * `aria-hidden`: it is part of the link's own name ("Today account"), the
 * same way a screen reader would read "Today, account" off two words on the
 * page, so the warning reaches a screen reader too and not only a sighted
 * reader. */
function AccountTag() {
  return (
    <span className="ml-1.5 font-mono text-10 uppercase tracking-[.1em] text-g600">
      {t("nav.accountTag")}
    </span>
  );
}

export function Sidebar({ course, signedIn }: { course: string; signedIn: boolean }) {
  const { collapsed, toggleCollapsed } = useShell();
  const path = usePathname();
  const settingsHref = courseHref(course, "settings");
  const settingsCurrent = isCurrent(path, settingsHref);
  // Below 1024px the five words move to a bar along the bottom (the mockup's
  // Mobile tab): a 224px rail beside a 390px screen leaves no reading column
  // at all.
  return (
    <>
      <BottomNav course={course} signedIn={signedIn} />
    <aside
      id="study-sidebar"
      aria-label={t("shell.sidebar")}
      className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-g200 bg-paper lg:flex ${collapsed ? "w-14" : "w-56"}`}
    >
      <div className={`flex h-16 items-center justify-between pl-4 ${collapsed ? "pr-2" : "pr-4"}`}>
        {collapsed ? (
          <Link href="/" aria-label={t("shell.home")}>
            <Mark size={16} className="block" />
          </Link>
        ) : (
          // One line (F1-09 in the October audit): over two lines the last
          // word sat alone, and a page capture read the name as one run-on word.
          <Link href="/" className="whitespace-nowrap font-display text-17 font-semibold leading-tight">
            Open Bar Prep
          </Link>
        )}
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? t("shell.expand") : t("shell.collapse")}
          aria-expanded={!collapsed}
          aria-controls="study-sidebar"
          className="font-mono text-12 text-g600 hover:text-ink"
        >
          {collapsed ? "»" : "«"}
        </button>
      </div>
      {/* The name belongs on the nav, not the aside: "the Study navigation"
          is the list of five destinations, and that is what a screen reader
          user jumps to with the landmark. */}
      <nav aria-label={t("shell.studyNav")} className="mt-6 flex flex-1 flex-col">
        {ITEMS.map((it) => {
          const href = courseHref(course, it.path);
          const current = isCurrent(path, href);
          const tagged = !signedIn && ACCOUNT_ONLY.has(it.path);
          return (
            <Link
              key={href}
              href={href}
              prefetch={navPrefetch(signedIn, it.path)}
              aria-current={current ? "page" : undefined}
              className={`relative flex items-center px-4 py-2 text-15 ${current ? "text-ink" : "text-g600 hover:text-ink"}`}
            >
              {current && <span aria-hidden className="absolute left-0 top-1 h-[calc(100%-8px)] w-[3px] bg-sig" />}
              {collapsed ? (
                <>
                  <span className="sr-only">
                    {it.label}
                    {tagged ? `, ${t("nav.accountTag")}` : ""}
                  </span>
                  <span aria-hidden="true" className="font-mono text-12">
                    {it.short}
                  </span>
                </>
              ) : (
                <>
                  <span>{it.label}</span>
                  {tagged && <AccountTag />}
                </>
              )}
            </Link>
          );
        })}
      </nav>
      {/* Strategy, schedules, the exam dates, the one-sheet, the review
          sheet, the rule index: finished documents that used to be reachable only from
          a small grey link on Downloads (B2 in the pre-beta audit). Skipped
          when the rail is collapsed to its 56px icon strip — there is no
          room there for more labels, and the group is one click away
          again the moment the reader expands it. */}
      {!collapsed && (
        <nav aria-label={t("studyAids.title")} className="flex flex-col border-t border-g200 px-4 pb-3 pt-4">
          <p className="label mb-2">{t("studyAids.title")}</p>
          {studyAidLinks(course).map(({ href, label }) => {
            const current = isCurrent(path, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={current ? "page" : undefined}
                className={`py-1 text-13 ${current ? "text-ink" : "text-g600 hover:text-ink"}`}
              >
                {label}
              </Link>
            );
          })}
        </nav>
      )}
      <div className="border-t border-g200 p-4">
        <Link
          href={settingsHref}
          prefetch={navPrefetch(signedIn, "settings")}
          aria-current={settingsCurrent ? "page" : undefined}
          className={`relative flex items-center text-15 ${settingsCurrent ? "text-ink" : "text-g600 hover:text-ink"}`}
        >
          {settingsCurrent && (
            <span aria-hidden className="absolute -left-4 top-0 h-full w-[3px] bg-sig" />
          )}
          {collapsed ? (
            <>
              <span className="sr-only">
                {t("nav.settings")}
                {!signedIn ? `, ${t("nav.accountTag")}` : ""}
              </span>
              <span aria-hidden="true" className="font-mono text-12">
                S
              </span>
            </>
          ) : (
            <>
              <span>{t("nav.settings")}</span>
              {!signedIn && <AccountTag />}
            </>
          )}
        </Link>
      </div>
    </aside>
    </>
  );
}

/**
 * The same five destinations along the bottom of a phone. Settings was a
 * sixth tab until 7 Nov 2026: six labels in a 375px row ran into each other
 * ("PROGRESS SETTINGS"). Settings is the account box in the header now, at
 * every width, and a signed-out reader has no Settings to reach.
 *
 * Its own name: two navs called "Study" in one page is two landmarks a screen
 * reader cannot tell apart, and this one is the small-screen copy.
 */
function BottomNav({ course, signedIn }: { course: string; signedIn: boolean }) {
  const path = usePathname();
  return (
    <nav aria-label={t("shell.studyNavMobile")} className="mnav">
      {tabs(signedIn).map((it) => {
        const href = courseHref(course, it.path);
        const current = isCurrent(path, href);
        const tagged = !signedIn && ACCOUNT_ONLY.has(it.path);
        return (
          <Link
            key={href}
            href={href}
            prefetch={navPrefetch(signedIn, it.path)}
            aria-current={current ? "page" : undefined}
          >
            <span>{it.label}</span>
            {/* Same warning as the desktop sidebar (B5), in a 48px-tall tab.
                It was the word "account" at 7px under the label, too small
                to read (F2-12); it is now a small lock, and the word is
                still there for a screen reader ("Today account", as the
                desktop sidebar reads). */}
            {tagged && (
              <>
                <svg
                  className="mnav-lock"
                  aria-hidden="true"
                  focusable="false"
                  viewBox="0 0 10 12"
                  width="9"
                  height="11"
                >
                  <path d="M2.5 5.5V3.5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.3" />
                  <rect x="1" y="5.5" width="8" height="6" rx="1" fill="currentColor" />
                </svg>
                <span className="sr-only">{t("nav.accountTag")}</span>
              </>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
