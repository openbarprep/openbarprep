/**
 * The chapter map: the whole course on one screen.
 *
 * Twenty-four chapters filed under the twelve NCBE subjects, in the manifest's
 * order, each subject carrying its band. Server component: the manifest and
 * the chapter folder are read and printed, and nothing here is interactive, so
 * the rows are plain links and the page ships no client JavaScript.
 *
 * With an account each row also says how many of its ten questions are
 * answered. That is twenty-four chapters on one screen, so it is one read of
 * the attempts table for every chapter-end id in the course, bucketed back
 * into chapters here — never a query per row.
 */

import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { SubjectGroup } from "@/components/map/SubjectGroup";
import { listCourses, loadManifest } from "@/lib/content/course";
import { chapterEndIdsByChapter, getChapterList } from "@/lib/content/loaders";
import { getDb } from "@/lib/db";
import { studyAidLinks } from "@/lib/nav";
import { t } from "@/lib/messages";
import { chapterProgressAll } from "@/lib/study/attempts";
import { drizzleRepo } from "@/lib/study/repo";
import { currentUser, hasSupabaseSession } from "@/lib/supabase/server";
import { logError } from "@/lib/log";
import { describePage } from "@/lib/content/descriptions";
import { courseCounts } from "@/lib/content/facts";

type Params = { course: string };

export function generateStaticParams() {
  return listCourses().map((course) => ({ course }));
}

/** The rows carry the reader's own numbers, so the page is never static. */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ course: string }> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) return { title: "Not found" };
  return { title: "Chapters", description: describePage("meta.chapters", courseCounts(course)) };
}

/** `24 chapters · 141 sections`, counted rather than declared. */
function stat(chapters: number, sections: number) {
  const c = `${chapters} ${chapters === 1 ? "chapter" : "chapters"}`;
  const s = `${sections} ${sections === 1 ? "section" : "sections"}`;
  return `${c} · ${s}`;
}

export default async function ChapterMapPage({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();

  const chapters = getChapterList(course);
  const byNo = new Map(chapters.map((c) => [c.no, c]));
  const subjects = loadManifest(course).subjects;
  const sections = chapters.reduce((n, c) => n + c.screenCount, 0);

  // Reading needs no account, so a visitor is never asked Supabase about, and
  // a database that is not answering costs the numbers rather than the map.
  const user = hasSupabaseSession(await cookies()) ? await currentUser() : null;
  let answeredByChapter: Map<number, number> | undefined;
  if (user) {
    try {
      const progress = await chapterProgressAll(
        drizzleRepo(getDb()),
        user.id,
        course,
        chapterEndIdsByChapter(course),
      );
      answeredByChapter = new Map(
        [...progress].map(([no, p]) => [no, p.answered]),
      );
    } catch (e) {
      logError("page.chapters", e);
      answeredByChapter = undefined;
    }
  }

  return (
    <div className="mapwrap">
      <div className="maphead">
        <h1>Chapters</h1>
        <p className="mstat">{stat(chapters.length, sections)}</p>
      </div>

      {subjects.map((subject) => (
        <SubjectGroup
          key={subject.name}
          course={course}
          name={subject.name}
          band={subject.band}
          chapters={subject.chapters.flatMap((no) => byNo.get(no) ?? [])}
          answeredByChapter={answeredByChapter}
        />
      ))}

      {/* The finished study documents, reachable from the map every
          chapter list already ends at — B2 in the pre-beta audit found them
          reachable only from a small grey link on Downloads. */}
      <div className="mt-10 border-t border-g200 pt-6">
        <h2 className="label mb-3">{t("studyAids.title")}</h2>
        <ul className="flex flex-col gap-1.5 max-lg:gap-5">
          {studyAidLinks(course).map(({ href, label }) => (
            <li key={href}>
              <Link href={href} className="tap text-15 text-g700 hover:text-ink">
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
