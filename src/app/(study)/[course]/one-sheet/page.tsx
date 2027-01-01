/**
 * The one-sheet, as a page: twelve subjects in exam weight order and the 28
 * rules that carry most of the marks on practice exams. A bulleted list per subject, so it
 * takes the default body.
 *
 * With two changes to how that body is printed.
 *
 * On paper this is one sheet and the subject names are bands down it, not
 * chapter titles — so they print as running heads: sticky mono labels that
 * hold at the top of the window while their own rules go past, which is what
 * a band on a sheet does when the sheet is longer than the window.
 *
 * And it opens on its own number. `28` is the sheet, and under it the
 * heaviest of the twelve bands is drawn to its own length in a hairline of
 * amber — the one amber mark in any of the five openings. Both are read off
 * the file: the count out of the lead's own sentence, the band off the first
 * heading, which is the heaviest because the file is written in weight order.
 * A lead that stops claiming a number, or a heading that stops carrying a
 * weight, prints neither rather than printing a number nobody wrote.
 */

import { notFound } from "next/navigation";
import { ProductPage } from "@/components/products/ProductPage";
import { OneSheetOpening } from "@/components/products/Openings";
import { listCourses } from "@/lib/content/course";
import { getProductDoc, leadRuleCount, subjectBand } from "@/lib/content/products";
import { t } from "@/lib/messages";

type Params = { course: string };

export function generateStaticParams() {
  return listCourses().map((course) => ({ course }));
}

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  const { title } = getProductDoc(course, "one-sheet");
  return title ? { title, description: t("meta.oneSheet") } : { title: "Not found" };
}

export default async function OneSheetPage({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();
  const doc = getProductDoc(course, "one-sheet");
  if (!doc.sections.length) notFound();
  return (
    <ProductPage
      course={course}
      name="one-sheet"
      running
      opening={
        <OneSheetOpening
          title={doc.title}
          rules={leadRuleCount(doc.lead)}
          band={subjectBand(doc.sections[0].text)}
        />
      }
    />
  );
}
