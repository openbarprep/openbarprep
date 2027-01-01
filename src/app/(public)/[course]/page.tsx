/**
 * The course page: what this course is, what is in it, how to work it, and
 * the letter that opens the book.
 *
 * Everything on it is read from the course folder — the manifest for the
 * name, `FACTS.json` for the ten products, and the front matter for the two
 * prose sections, rendered as written. Nothing is retyped here.
 */

import Link from "next/link";
import { notFound } from "next/navigation";
import { listCourses, loadManifest } from "@/lib/content/course";
import { getFacts } from "@/lib/content/facts";
import { getProductMd } from "@/lib/content/loaders";
import { productHref } from "@/lib/content/products";
import { courseHref } from "@/lib/nav";
import { t } from "@/lib/messages";
import { DefList } from "@/components/reader/Blocks";
import { Markdown } from "@/lib/content/markdown";

type Params = { course: string };

export function generateStaticParams() {
  return listCourses().map((course) => ({ course }));
}

/** The product names are filed in lower case; a list item opens upper case. */
function sentence(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  // A word that is not a course is the site-wide 404, and its tab should say
  // so: `{}` here left it the bare house name (F2-11).
  if (!listCourses().includes(course)) return { title: "Not found" };
  return { title: loadManifest(course).name, description: t("meta.course") };
}

export default async function CoursePage({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();

  const manifest = loadManifest(course);
  const facts = getFacts(course);
  // FACTS names the course the same way the manifest does unless it carries a
  // tagline of its own; when it does not, the edition is the line to print.
  const lead = facts.course !== manifest.name ? facts.course : manifest.edition;

  return (
    <div className="pubwrap">
      <section className="pubhero">
        <p className="label">A course from Open Bar Prep</p>
        <h1 className="pubh1">{manifest.name}</h1>
        <p className="pubhero-line">{lead}</p>
        <div className="pubacts">
          <Link href={`/${course}/chapters`} className="pubbtn">
            Start reading
          </Link>
          {/* W3 in the December audit: this page had no way to the questions. */}
          <Link href={`/${course}/practice/rounds/1`} className="pubbtn pubbtn-quiet">
            Try a practice question
          </Link>
          <Link href={`/${course}/downloads`} className="pubbtn pubbtn-quiet">
            Download the PDFs
          </Link>
        </div>
        <p className="corr-lead">
          <Link href={courseHref(course, "practice")} className="tap">{t("nav.practice")}</Link>{" "}
          <span aria-hidden="true">·</span>{" "}
          <Link href={`${courseHref(course, "practice")}/cards`} className="tap">Flashcards</Link>{" "}
          <span aria-hidden="true">·</span>{" "}
          <Link href={courseHref(course, "exams")} className="tap">{t("nav.exams")}</Link>{" "}
          <span aria-hidden="true">·</span>{" "}
          <Link href={productHref(course, "exam-dates")} className="tap">{t("studyAids.examDates")}</Link>
        </p>
        <p className="pubnote">Reading needs no account. An account keeps your progress.</p>
      </section>

      <section className="pubsec">
        <h2 className="pubsec-h">What is inside</h2>
        <ol className="plist">
          {facts.products.map((p) => (
            <li key={p.file} className="prow">
              <span className="prow-no">{String(p.n).padStart(2, "0")}</span>
              <span className="prow-name">{sentence(p.name)}</span>
              <span className="prow-desc">{sentence(p.desc)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="pubsec pubsec-prose">
        <h2 className="pubsec-h">How to use this course</h2>
        <div className="reader">
          {/* "How to read a page" is a list of labels and what each one does —
              the rule box's row grammar, written as bullets. It is drawn as
              rows. */}
          <DefList md={getProductMd(course, "how-to-use")} shiftHeadings={1} />
        </div>
      </section>

      <section className="pubsec pubsec-prose">
        <h2 className="pubsec-h">A letter from the editor</h2>
        <div className="reader">
          <Markdown md={getProductMd(course, "letter")} shiftHeadings={1} />
        </div>
      </section>
    </div>
  );
}
