/**
 * The section screen — the one page of this site that matters.
 *
 * Everything above the blocks tells the reader where they are (breadcrumb,
 * band, title); the blocks are the book, unedited; everything below tells them
 * where to go. The rail on the right names the rule boxes on the page and
 * carries the mnemonic while the reader scrolls; below 1180px the same content
 * folds into a closed `On this page` block under the title, because a rail
 * that stacks on top of a phone screen is just a second thing to scroll past.
 * A screen with no rule box and no mnemonic gets no rail in either place.
 *
 * Server component throughout: the page reads the course folder and prints it.
 */

import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { InlineQuestions } from "@/components/practice/InlineQuestions";
import { AudioPlayer } from "@/components/reader/AudioPlayer";
import { Blocks } from "@/components/reader/Blocks";
import { Breadcrumb } from "@/components/reader/Breadcrumb";
import { NotesSwitch } from "@/components/reader/NotesSwitch";
import { GroupSubsections } from "@/components/reader/GroupSubsections";
import { Rail, hasRailContent } from "@/components/reader/Rail";
import { ReadBeacon } from "@/components/reader/ReadBeacon";
import { SectionFooter } from "@/components/reader/SectionFooter";
import { getAudio } from "@/lib/content/audio";
import { listCourses } from "@/lib/content/course";
import { screenRuleLinks } from "@/lib/content/rule-links";
import {
  getChapter,
  getChapterList,
  getMnemonic,
  getNeighbours,
  getQuestions,
  getRuleTitles,
  getScreen,
  getShortChapter,
} from "@/lib/content/loaders";
import {
  GROUP_LEAD_THIN_WORDS,
  groupOf,
  screenWordCount,
  shortGroupTitle,
} from "@/lib/content/sections";
import { NOTES_COOKIE, notesView } from "@/lib/content/view";
import { getDb } from "@/lib/db";
import { latestAttempts } from "@/lib/study/attempts";
import { drizzleRepo } from "@/lib/study/repo";
import { currentUser, hasSupabaseSession } from "@/lib/supabase/server";
import { markReadAction, recordAttemptAction } from "../../../actions";
import { logError } from "@/lib/log";
import { describeSection } from "@/lib/content/descriptions";

type Params = { course: string; n: string; section: string };

/**
 * Every section screen of every course. The layout above reads cookies, so
 * these pages render per request anyway; the list is kept because it is the
 * honest answer to "what URLs exist" and it costs one pass over the folder.
 */
export function generateStaticParams() {
  return listCourses().flatMap((course) =>
    getChapterList(course).flatMap(({ no }) => {
      const chapter = getChapter(course, no);
      if (!chapter) return [];
      return chapter.screens
        .filter((s) => s.kind === "section")
        .map((s) => ({ course, n: String(no), section: s.id }));
    }),
  );
}

/** `7.1 The Duty — Broad and Lasting (Rule 1.6) · Chapter 7`. */
export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course, n, section } = await params;
  const no = Number(n);
  // The words under a search result are the short text's: that is what a
  // visitor who follows it reads first.
  const found = Number.isInteger(no) ? getScreen(course, no, section, "short") : null;
  if (!found) return { title: "Not found" };
  const title = getChapter(course, no)?.title ?? "";
  return {
    title: `${found.screen.id} ${found.screen.title} · Chapter ${no}`,
    description: describeSection(found.screen, { no, title }),
  };
}

export default async function SectionPage({ params }: { params: Promise<Params> }) {
  const { course, n, section } = await params;
  // A chapter number is digits and nothing else, written the way the chapter
  // list writes it: `/7.0` and `/7e0` both parse as 7, and `/07` is a second
  // URL for chapter 7, so all three 404 rather than serve a copy of the page.
  if (!/^\d+$/.test(n) || String(Number(n)) !== n) notFound();
  const no = Number(n);

  const jar = await cookies();
  const view = notesView(jar.get(NOTES_COOKIE)?.value);
  // The full chapter is the structure; the view is only the words printed.
  const chapter = getChapter(course, no);
  const found = getScreen(course, no, section, view);
  if (!chapter || !found) notFound();

  const { screen, index, total } = found;
  const neighbours = getNeighbours(course, no, screen.id);
  const rail = { rules: getRuleTitles(screen), mnemonic: getMnemonic(screen) };
  // A rail with nothing in it is a hairline and a column of air. When the
  // screen has no rule box and no mnemonic the column is not drawn at all,
  // and the reading column takes the whole grid.
  const rails = hasRailContent(rail);
  const questions = getQuestions(course, no, screen.id);
  // Null unless the course ships audio AND `audio.yaml` names this section.
  const audio = getAudio(course, screen.id);
  // The questions work signed out; the account only decides whether the answer
  // is kept. `currentUser` is React.cache'd, so this shares the layout's one
  // round trip rather than paying for a second.
  const user = hasSupabaseSession(jar) ? await currentUser() : null;
  // What this reader already answered here, so a reload shows the marking
  // again instead of offering the question a second time. The database is
  // only asked when there is an account to ask about; a database that is not
  // answering costs the marking and not the page, and the answers still
  // record as normal once it is back.
  let initialAnswers: Record<string, { chosen: string; correct: boolean }> | undefined;
  if (user && questions.length) {
    try {
      const latest = await latestAttempts(
        drizzleRepo(getDb()),
        user.id,
        course,
        questions.map((q) => q.id),
      );
      initialAnswers = Object.fromEntries(
        Object.entries(latest).map(([id, a]) => [
          id,
          { chosen: a.chosen, correct: a.correct },
        ]),
      );
    } catch (e) {
      logError("page.section", e);
      initialAnswers = undefined;
    }
  }
  const chapters = `/${course}/chapters`;
  // The H2 the screen sits under, named in the trail only when it is a step of
  // its own: a group holding one screen is that screen, and saying so twice is
  // not a trail.
  const group = groupOf(chapter, screen.id);
  const groupCrumb =
    group && group.screenIds.length > 1
      ? [{ label: shortGroupTitle(group.title) }]
      : [];

  // B6 in the pre-beta audit: a group's own lead screen — the first id in
  // `group.screenIds`, when the group has more than one — sometimes carries
  // only a short paragraph before its first subsection (a scope note, or a
  // definition that serves the whole group rather than being a page's worth
  // of reading on its own). Under `GROUP_LEAD_THIN_WORDS` words, the way
  // into each subsection is listed here rather than left for the reader to
  // find only through Next, one click at a time.
  const isGroupLead = group !== null && group.screenIds[0] === screen.id;
  const groupSubs =
    isGroupLead && group!.screenIds.length > 1 && screenWordCount(screen) < GROUP_LEAD_THIN_WORDS
      ? group!.screenIds
          .slice(1)
          .map((id) => chapter.screens.find((s) => s.id === id))
          .filter((s): s is NonNullable<typeof s> => s !== undefined)
      : [];

  return (
    <div className={rails ? "sec-grid" : "sec-grid sec-grid-norail"}>
      <div className="sec-col sec-col-margins">
        <Breadcrumb
          items={[
            { label: "Chapters", href: chapters },
            { label: `Chapter ${no}`, href: `${chapters}/${no}` },
            ...groupCrumb,
            { label: screen.id },
          ]}
        />

        <p className="band">
          {chapter.topic}
          {chapter.band && <span className="band-sep"> · </span>}
          {chapter.band && `${chapter.band} of the exam`}
        </p>

        <h1 className="sec-h1">
          <span className="sec-no">{screen.id}</span>
          {screen.title}
        </h1>

        {getShortChapter(course, no) && <NotesSwitch view={view} />}

        {/* Under the heading, above the reading: a reader who wants to
            listen rather than read should meet the player before the text,
            not after it. */}
        {audio && <AudioPlayer src={audio} />}

        {rails && (
          <details className="sec-rail-fold">
            <summary>On this page</summary>
            <div className="srail-body">
              <Rail {...rail} heading={false} />
            </div>
          </details>
        )}

        {/* Every "Rule 1.8(a)" in the text links to the section that teaches
            the rule (Stage 7 part 1); a mention of the rule this very screen
            teaches stays plain, since it would link to itself. `sec-read`
            marks a chapter reading screen: only here does a long table
            scroll down inside its own box (reader.css). A table followed by
            a ROW EXAMPLES list opens each row's example under the row
            (Stage 7 part 2, `tappableRows`). */}
        <div className="reader sec-read">
          <Blocks
            blocks={screen.blocks}
            margins
            ruleLinks={screenRuleLinks(course, screen)}
            tappableRows
          />
        </div>

        {groupSubs.length > 0 && (
          <GroupSubsections course={course} chapterNo={no} screens={groupSubs} />
        )}

        {/* Signed in, reaching the end of the reading is what marks the
            section read (F3-14): the beacon is a mark here, after the text
            and before the questions, and it posts when it comes into view.
            Signed out there is nothing to mark it against, so the beacon is
            not rendered at all. */}
        {user && (
          <ReadBeacon
            course={course}
            chapter={no}
            section={screen.id}
            onMark={markReadAction}
          />
        )}

        {/* The questions sit at the end of the reading, where the mockup put
            them: the section is read, then answered, on one page.

            Nothing at all when the count is zero — B3 in the pre-beta audit.
            "QUESTIONS 0, No questions are attached to this section" used to
            print on every screen with none, chapter 1.1.1 (the very first
            page the course sends a reader to) among them, and it reads as
            the page having broken rather than as a section that simply has
            no questions of its own. */}
        {questions.length > 0 && (
          <section aria-label="Questions" className="qsec">
            <p className="label qsec-lab">
              Questions<span className="qp-sep"> · </span>
              {questions.length}
            </p>
            <InlineQuestions
              course={course}
              questions={questions}
              signedIn={!!user}
              initialAnswers={initialAnswers}
              onRecord={user ? recordAttemptAction : undefined}
            />
          </section>
        )}

        <SectionFooter index={index} total={total} neighbours={neighbours} />
      </div>

      {rails && (
        <aside aria-label="On this page" className="srail">
          <div className="srail-body">
            <Rail {...rail} />
          </div>
        </aside>
      )}
    </div>
  );
}
