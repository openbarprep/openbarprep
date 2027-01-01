/**
 * The chapter close: the night-before checklist, then out of the chapter.
 *
 * The same grammar as a section screen, with the checklist in place of the
 * blocks. The ticks are local to the tab and say so, plainly, under the list —
 * a checklist that quietly forgets is worse than one that admits it.
 */

import { Fragment } from "react";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Blocks } from "@/components/reader/Blocks";
import { Breadcrumb } from "@/components/reader/Breadcrumb";
import { Checklist } from "@/components/reader/Checklist";
import { NotesSwitch } from "@/components/reader/NotesSwitch";
import { SectionFooter } from "@/components/reader/SectionFooter";
import { Markdown } from "@/lib/content/markdown";
import { listCourses } from "@/lib/content/course";
import {
  getChapter,
  getChapterList,
  getChecklist,
  getNeighbours,
  getShortChapter,
} from "@/lib/content/loaders";
import { NOTES_COOKIE, notesView } from "@/lib/content/view";
import { describePage } from "@/lib/content/descriptions";

type Params = { course: string; n: string };

export function generateStaticParams() {
  return listCourses().flatMap((course) =>
    getChapterList(course)
      .filter(({ no }) => getChecklist(course, no))
      .map(({ no }) => ({ course, n: String(no) })),
  );
}

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course, n } = await params;
  const no = Number(n);
  const list = Number.isInteger(no) ? getChecklist(course, no) : null;
  if (!list) return { title: "Not found" };
  return {
    title: `Chapter ${no} · ${list.title}`,
    description: describePage("meta.close", { no, title: getChapter(course, no)?.title ?? list.title }),
  };
}

export default async function ChapterClosePage({ params }: { params: Promise<Params> }) {
  const { course, n } = await params;
  // A chapter number is digits and nothing else, written the way the chapter
  // list writes it: `/7.0` and `/7e0` both parse as 7, and `/07` is a second
  // URL for chapter 7, so all three 404 rather than serve a copy of the page.
  if (!/^\d+$/.test(n) || String(Number(n)) !== n) notFound();
  const no = Number(n);

  const chapter = getChapter(course, no);
  const view = notesView((await cookies()).get(NOTES_COOKIE)?.value);
  const hasShort = getShortChapter(course, no) !== null;
  const list = getChecklist(course, no, view);
  if (!chapter || !list) notFound();

  const chapters = `/${course}/chapters`;
  const { prev } = getNeighbours(course, no, "close");
  const next = getChapterList(course).find((c) => c.no > no) ?? null;

  return (
    <div className="chwrap">
      <Breadcrumb
        items={[
          { label: "Chapters", href: chapters },
          { label: `Chapter ${no}`, href: `${chapters}/${no}` },
          { label: "Close" },
        ]}
      />

      <p className="band">
        {chapter.topic}
        {chapter.band && <span className="band-sep"> · </span>}
        {chapter.band && `${chapter.band} of the exam`}
      </p>

      <h1 className="sec-h1">{list.title}</h1>

      <p className="label closestat">
        Chapter {no} · {list.items.length} {list.items.length === 1 ? "item" : "items"}
      </p>

      {hasShort && <NotesSwitch view={view} />}

      {list.before.length > 0 && (
        <div className="reader closeblocks">
          <Blocks blocks={list.before} />
        </div>
      )}

      {/* Keyed on the chapter twice over: `key` throws the ticks away when the
          reader walks to the next chapter's close, and `storageKey` is where
          this chapter's ticks are remembered on this device. The ticks are kept
          by position, and the short list and the full one are two lists, so
          each has a place of its own (the full list keeps the old one). */}
      <Checklist
        key={`${no}:${hasShort ? view : "full"}`}
        storageKey={`chapter-close:${course}:${no}${hasShort && view === "short" ? ":short" : ""}`}
        items={list.items.map((item, i) => (
          <Fragment key={i}>
            <Markdown md={item} />
          </Fragment>
        ))}
      />

      <p className="ticknote">Ticks are remembered on this device, not in your account.</p>

      {list.after.length > 0 && (
        <div className="reader closeblocks">
          <Blocks blocks={list.after} />
        </div>
      )}

      <SectionFooter
        label="Chapter navigation"
        count={`End of chapter ${no}`}
        nextLabel={next ? "Next chapter" : "Done"}
        neighbours={{
          prev,
          next: next
            ? { href: `${chapters}/${next.no}`, title: `${next.no} · ${next.title}` }
            : { href: chapters, title: "Back to the chapters" },
        }}
      />
    </div>
  );
}
