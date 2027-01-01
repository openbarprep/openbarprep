import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { ShellProvider } from "@/components/shell/ShellState";
import { Sidebar } from "@/components/shell/Sidebar";
import { Header } from "@/components/shell/Header";
import { StudyFooter } from "@/components/shell/StudyFooter";
import { currentUser, hasSupabaseSession } from "@/lib/supabase/server";
import { listCourses, loadManifest } from "@/lib/content/course";
import { daysBetween } from "@/lib/dates";
import { initialsFor } from "@/components/shell/initials";
import { readDisplayName, readPlanContext } from "./enrollment-read";
import { VisitorAnswersOffer } from "@/components/practice/VisitorAnswersOffer";
import { recordAttemptAction } from "./actions";

/** One entry per course folder on disk. */
export function generateStaticParams() {
  return listCourses().map((course) => ({ course }));
}

export default async function StudyLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ course: string }>;
}) {
  const { course } = await params;
  // An id with no course folder is a wrong URL, not an empty course: 404 before any
  // file is read, so a stray path can never reach the loaders.
  if (!listCourses().includes(course)) notFound();

  const c = await cookies();
  const collapsed = c.get("obr-shell")?.value === "collapsed";
  const theme = c.get("obr-theme")?.value === "dark" ? "dark" : "light";
  // These screens are reachable signed out (the middleware redirects only
  // some of them), and a visitor with no auth cookie has no session to
  // verify. Asking Supabase anyway would cost a round trip per page view for
  // every signed-out reader.
  const user = hasSupabaseSession(c) ? await currentUser() : null;
  // The box holds the reader's own initials once they have saved a name, and
  // the first two letters of their address until then. The profile it comes
  // off is the same cached row the countdown's zone comes off, so this asks
  // for nothing the page below was not already paying for.
  //
  // Both at once: they are two different tables and neither answer depends on
  // the other. Awaited one after the other, the header cost two round trips
  // on every study page for two queries that could have gone out together.
  const [displayName, plan] = user
    ? await Promise.all([readDisplayName(), readPlanContext(course)])
    : [null, { enrollment: null, today: "" } as const];
  const initials = user ? initialsFor(displayName, user.email ?? null) : null;
  const manifest = loadManifest(course);
  const courseName = manifest.name;

  // The header's countdown. Read through the same cached call Today uses, so
  // the two of them are one pair of queries and not two. A reader with no
  // date, or one whose exam has been and gone, gets no number — the header
  // says where to set one instead, which is true in both cases.
  const { enrollment, today } = plan;
  const days = enrollment?.examDate ? daysBetween(today, enrollment.examDate) : -1;
  const countdown = days >= 0 ? { label: loadManifest(course).id.toUpperCase(), days } : null;
  return (
    <ShellProvider initialCollapsed={collapsed} initialTheme={theme}>
      <div className="flex min-h-screen">
        <Sidebar course={course} signedIn={Boolean(user)} />
        {/* On small screens the column ends above the phone's tab bar (48px
            and the home indicator), so the bar covers neither the last line
            nor the footer. */}
        <div className="flex min-w-0 flex-1 flex-col pb-[calc(48px+env(safe-area-inset-bottom))] lg:pb-0">
          <Header
            course={course}
            courseName={courseName}
            countdown={countdown}
            userInitials={initials}
          />
          {/* Under 340 the side padding is 16px, as in the header, so the
              two share one left edge. */}
          <main id="main" className="flex-1 px-5 pb-10 pt-8 max-[340px]:px-4 lg:px-8 lg:pt-10">
            {/* Signed in only: the answers this browser kept from before the
                reader had an account, offered to the account once (F3-08). */}
            {user && <VisitorAnswersOffer course={course} record={recordAttemptAction} />}
            {children}
          </main>
          <StudyFooter />
        </div>
      </div>
    </ShellProvider>
  );
}
