/**
 * The chapter landing: what this chapter is, and where to start.
 *
 * Same grammar as a section screen — breadcrumb, band, display title — then
 * the chapter's own lead paragraph where the book has one (chapters 8 and 20
 * do, chapter 7 does not), the sections in reading order, and one primary way
 * in — a filled ink band, the one control on a page of hairline rows.
 * Server component: the folder is read and printed.
 */

import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Blocks } from "@/components/reader/Blocks";
import { Breadcrumb } from "@/components/reader/Breadcrumb";
import { NotesSwitch } from "@/components/reader/NotesSwitch";
import { listCourses } from "@/lib/content/course";
import {
  chapterEndIdsByChapter,
  getChapter,
  getChapterList,
  getChapterView,
  getShortChapter,
} from "@/lib/content/loaders";
import { NOTES_COOKIE, notesView } from "@/lib/content/view";
import { getDb } from "@/lib/db";
import { chapterProgress } from "@/lib/study/attempts";
import { drizzleRepo } from "@/lib/study/repo";
import { currentUser, hasSupabaseSession } from "@/lib/supabase/server";
import { logError } from "@/lib/log";
import { describePage } from "@/lib/content/descriptions";

type Params = { course: string; n: string };

/** The line under the title is the reader's own, so the page is never
 * static. */
export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return listCourses().flatMap((course) =>
    getChapterList(course).map(({ no }) => ({ course, n: String(no) })),
  );
}

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course, n } = await params;
  const no = Number(n);
  const chapter = Number.isInteger(no) ? getChapter(course, no) : null;
  if (!chapter) return { title: "Not found" };
  const sections = chapter.screens.filter((s) => s.kind === "section").length;
  return {
    title: `Chapter ${no} · ${chapter.title}`,
    description: describePage("meta.chapter", {
      no,
      sections: `${sections} ${sections === 1 ? "section" : "sections"}`,
      title: chapter.title,
    }),
  };
}

export default async function ChapterPage({ params }: { params: Promise<Params> }) {
  const { course, n } = await params;
  // A chapter number is digits and nothing else, written the way the chapter
  // list writes it: `/7.0` and `/7e0` both parse as 7, and `/07` is a second
  // URL for chapter 7, so all three 404 rather than serve a copy of the page.
  if (!/^\d+$/.test(n) || String(Number(n)) !== n) notFound();
  const no = Number(n);

  const chapter = getChapter(course, no);
  if (!chapter) notFound();

  const jar = await cookies();
  const view = notesView(jar.get(NOTES_COOKIE)?.value);
  const lead = getChapterView(course, no, view)?.lead ?? [];
  const sections = chapter.screens.filter((s) => s.kind === "section");
  const titles = new Map(sections.map((s) => [s.id, s.title]));
  const chapters = `/${course}/chapters`;
  const base = `${chapters}/${no}`;

  // The same line the map's row carries, for the one chapter the reader is
  // standing in. No account, no numbers; a database that is not answering
  // costs the line and nothing else.
  const ids = chapterEndIdsByChapter(course).get(no) ?? [];
  const user = hasSupabaseSession(jar) ? await currentUser() : null;
  let answered: number | null = null;
  if (user && ids.length) {
    try {
      answered = (
        await chapterProgress(drizzleRepo(getDb()), user.id, course, ids)
      ).answered;
    } catch (e) {
      logError("page.chapter", e);
      answered = null;
    }
  }

  return (
    <div className="chwrap">
      <Breadcrumb
        items={[{ label: "Chapters", href: chapters }, { label: `Chapter ${no}` }]}
      />

      <p className="band">
        {chapter.topic}
        {chapter.band && <span className="band-sep"> · </span>}
        {chapter.band && `${chapter.band} of the exam`}
      </p>

      <h1 className="sec-h1">
        <span className="ch-no">Chapter {no}</span>
        <span aria-hidden="true" className="ch-dot">
          {" · "}
        </span>
        {chapter.title}
      </h1>

      {chapter.subtitle && <p className="chsub">{chapter.subtitle}</p>}

      {answered !== null && (
        <p className="chprog">
          {answered} of {ids.length} <i>answered</i>
        </p>
      )}

      {getShortChapter(course, no) && <NotesSwitch view={view} />}

      {lead.length > 0 && (
        <div className="reader chlead">
          <Blocks blocks={lead} />
        </div>
      )}

      <p className="label chsec-lab">
        {sections.length} {sections.length === 1 ? "section" : "sections"}
      </p>

      {chapter.groups.map((group) => {
        // A group of one whose screen is the H2 itself would print its title
        // twice in a row; the row says it, so the heading does not.
        const heading =
          group.screenIds.length > 1 ||
          titles.get(group.screenIds[0]) !== group.title;
        return (
          <section key={group.title} className="chgrp">
            {heading && <h2 className="chgrp-h">{group.title}</h2>}
            <ol className="chsec">
              {group.screenIds.map((id) => (
                <li key={id}>
                  <Link href={`${base}/${id}`}>
                    <span className="chsec-no">{id}</span>
                    <span className="chsec-title">{titles.get(id)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        );
      })}

      {/* The one thing to do on this page. Everything above it is a list of
          rows on hairlines, so the way in is the opposite: a filled ink band
          across the column, which no row can be mistaken for. */}
      {sections.length > 0 && (
        <Link href={`${base}/${sections[0].id}`} className="chstart">
          <span className="chstart-do">Start with {sections[0].id}</span>
          <span className="chstart-title">{titles.get(sections[0].id)}</span>
        </Link>
      )}
    </div>
  );
}
