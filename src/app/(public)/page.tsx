/**
 * The house front page.
 *
 * It sits inside the public frame, so the top bar and the footer are the
 * layout's; this file is only the page.
 *
 * Three things on it. The hero: what this is, how big it is, and the ways in.
 * Beside it ONE REAL QUESTION, the same card a section ends with, so a visitor
 * meets the thing itself on the first screen (the owner's pick, version B,
 * December 2026; before it the right half of a laptop's first screen was
 * empty). Under both the LEDGER: the whole course, on the page, in the chapter
 * map's own row grammar (mono numeral, hairline, the subject's band held at
 * the right), every row a link into the chapter it names. A front page that
 * says "24 chapters" and then stops is a claim; a front page that lists them
 * is the thing itself, and a reader can start from any one of them without
 * signing anything.
 *
 * Nothing here is retyped: the chapters, the subjects, the bands and every
 * count come off the course folder, and so does the question. When the counts
 * change, this page changes. It is a server component; the card is the one
 * part that ships JavaScript.
 *
 * It is one of the pages whose signed-out copy Cloudflare keeps
 * (`edge-cache.ts`), so for a visitor it must stay the same for everyone: it
 * reads no database, and it asks who is signed in only when the browser
 * carries a sign-in cookie, which is never answered from that copy.
 */

import Link from "next/link";
import { cookies } from "next/headers";
import { recordAttemptAction } from "@/app/(study)/[course]/actions";
import { InlineQuestions } from "@/components/practice/InlineQuestions";
import { SubjectGroup } from "@/components/map/SubjectGroup";
import { listCourses, loadManifest } from "@/lib/content/course";
import { getExams } from "@/lib/content/exams";
import { describePage } from "@/lib/content/descriptions";
import { courseCounts, courseHoldings } from "@/lib/content/facts";
import { getChapterList, getQuestionsByTier } from "@/lib/content/loaders";
import { chapterNo } from "@/lib/content/questions";
import { t } from "@/lib/messages";
import { courseHref } from "@/lib/nav";
import { currentUser, hasSupabaseSession } from "@/lib/supabase/server";

/**
 * The question on the first screen: bank question 569, chapter 13, Rule
 * 3.3(a)(3), as the file wrote it. A short one on purpose: with it the whole
 * card fits the first screen of a small laptop.
 */
const SAMPLE = "bank-0569";

export function generateMetadata() {
  const course = listCourses()[0];
  return {
    // The whole tab, not "… · Open Bar Prep" with the name added twice.
    title: { absolute: t("meta.homeTitle") },
    ...(course && { description: describePage("meta.home", courseCounts(course)) }),
  };
}

/** Small counts read as words in a sentence, and as figures in the register. */
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven"];
const word = (n: number) => WORDS[n] ?? String(n);

/**
 * The three places a question lives, counted where they live, beside "Every
 * chapter". The line under the title gives one number, 842 practice
 * questions; this one gives its parts, and the exams' own questions beside
 * them, so a reader can check it.
 */
function register(course: string): string {
  const holdings = courseHoldings(course);
  const count = (noun: string) =>
    holdings.find((h) => h.noun === noun)?.count ?? 0;
  const exams = getExams(course);
  const inExams = exams.reduce((n, e) => n + e.count, 0);
  return [
    `${count("chapter-end questions")} chapter questions`,
    `${count("practice bank questions")} in the bank`,
    `${inExams} in ${word(exams.length)} exams`,
  ].join(" · ");
}

export default async function Home() {
  // The house runs one course. The front page is that course's front page,
  // so it reads the first one the folder holds rather than naming it.
  const course = listCourses()[0];
  const manifest = course ? loadManifest(course) : null;
  const chapters = course ? getChapterList(course) : [];
  const byNo = new Map(chapters.map((c) => [c.no, c]));
  const counts = course ? courseCounts(course) : null;
  const sample = course
    ? getQuestionsByTier(course, "bank").find((q) => q.id === SAMPLE)
    : undefined;
  // The card works for everyone; an account only decides where the answer is
  // kept. `currentUser` is cached, so this shares the frame's one round trip.
  const user = hasSupabaseSession(await cookies()) ? await currentUser() : null;

  return (
    <div className="pubwrap">
      <div className="homehero">
        <div className="homehero-text">
          <p className="label">Open Bar Prep</p>
          <h1 className="pubh1">The MPRE, Complete.</h1>
          {counts && (
            // Each dot travels with the words before it; on a phone the three
            // stand side by side, each number over its words, with no dots.
            <p className="homefacts">
              <span className="nodot">
                <b>{counts.chapters}</b> {t("nav.chapters").toLowerCase()}
                <i aria-hidden="true">·</i>
              </span>{" "}
              <span className="nodot">
                <b>{counts.questions}</b> {t("home.questions")}
                <i aria-hidden="true">·</i>
              </span>{" "}
              <span className="nodot">
                <b>{counts.exams}</b> {t("home.exams")}
              </span>
            </p>
          )}
          <p className="publead">{t("home.lead")}</p>
          <div className="pubacts">
            <Link href="/mpre/chapters" className="pubbtn">{t("home.start")}</Link>
            <Link href="/mpre/downloads" className="pubbtn pubbtn-quiet">{t("home.pdfs")}</Link>
          </div>
          {course && (
            <p className="homego">
              <span className="homego-lab">{t("home.straightTo")}</span>{" "}
              <Link href={courseHref(course, "practice")} className="tap">{t("nav.practice")}</Link>{" "}
              <Link href={`${courseHref(course, "practice")}/cards`} className="tap">{t("home.flashcards")}</Link>{" "}
              <Link href={courseHref(course, "exams")} className="tap">{t("nav.exams")}</Link>
            </p>
          )}
          <p className="pubnote">{t("home.note")}</p>
        </div>

        {course && sample && (
          <section className="hometry" aria-labelledby="try-h">
            <div className="hometry-head">
              <h2 id="try-h" className="label">{t("home.tryOne")}</h2>
              <span className="label">{t("home.noAccount")}</span>
            </div>
            <InlineQuestions
              course={course}
              questions={[sample]}
              signedIn={!!user}
              onRecord={user ? recordAttemptAction : undefined}
              place={`${t("home.chapter")} ${chapterNo(sample.chapter)}`}
              after={
                <Link href={courseHref(course, "practice")} className="pubbtn pubbtn-quiet">
                  {t("home.more")}
                </Link>
              }
            />
          </section>
        )}
      </div>

      {course && manifest && chapters.length > 0 && (
        <section className="publedger" aria-labelledby="ledger-h">
          <div className="maphead">
            <h2 id="ledger-h">Every chapter</h2>
            <p className="mstat">{register(course)}</p>
          </div>
          {manifest.subjects.map((subject) => (
            <SubjectGroup
              key={subject.name}
              course={course}
              name={subject.name}
              band={subject.band}
              chapters={subject.chapters.flatMap((no) => byNo.get(no) ?? [])}
              level={3}
            />
          ))}
        </section>
      )}
    </div>
  );
}
