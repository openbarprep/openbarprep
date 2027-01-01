/**
 * The exam dates, as a page: the year's sittings, the registration deadlines,
 * the fee, and the day they were last checked against NCBE.
 *
 * It is on the site and not in the book because it goes out of date: a
 * printed book cannot be corrected, so its logistics page points here. No PDF
 * stands behind this page.
 *
 * Which sitting is next is worked out from the calendar on every visit, so
 * the page is never drawn ahead at build time.
 */

import { notFound } from "next/navigation";
import { ProductPage } from "@/components/products/ProductPage";
import { DatesOpening, ExamDates } from "@/components/products/ExamDates";
import { listCourses } from "@/lib/content/course";
import { ncbeToday, readSittings, sittingsSection } from "@/lib/content/exam-dates";
import { getProductDoc } from "@/lib/content/products";
import { t } from "@/lib/messages";

type Params = { course: string };

/** What is next depends on the day it is asked. */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  const { title } = getProductDoc(course, "exam-dates");
  return title ? { title, description: t("meta.examDates") } : { title: "Not found" };
}

export default async function ExamDatesPage({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();
  const doc = getProductDoc(course, "exam-dates");
  const dated = sittingsSection(doc);
  if (!dated) notFound();
  const today = ncbeToday();

  return (
    <ProductPage
      course={course}
      name="exam-dates"
      opening={
        <DatesOpening title={doc.title} sittings={readSittings(dated.table)} today={today} />
      }
    >
      <ExamDates doc={doc} today={today} />
    </ProductPage>
  );
}
