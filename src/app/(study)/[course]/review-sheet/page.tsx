/**
 * The review sheet, as a page: the 24 night-before checklists in one place.
 *
 * The file is a heading and a list of bullets per chapter, which is exactly
 * the shape the chapter close already ticks — so the same `Checklist` prints
 * them here, and each one is given the key its ticks are remembered under on
 * this device. The item text is rendered on the server and handed down as
 * nodes, so the markdown parser stays out of the client bundle.
 *
 * `InlineMarkdown` and not `Markdown`: a checklist item is a phrase beside a
 * box, and the block renderer wraps a phrase in a `<p>` — which is a
 * paragraph's margins and a paragraph's line box next to a 13px control. The
 * chapter close has always rendered its items inline; this page was the odd
 * one out.
 *
 * What it opens with is the size of the job: `24` at 66px, CHAPTERS · 164
 * LINES in mono beside it, and the title at 26px under the pair. Both numbers
 * are counted off the parsed file — a chapter added to the review sheet
 * changes them without anyone editing this page — and the first tick is above
 * the fold on a 1440-wide window, which is the point of a checklist.
 */

import { Fragment } from "react";
import { notFound } from "next/navigation";
import { ProductPage } from "@/components/products/ProductPage";
import { SheetOpening } from "@/components/products/Openings";
import { Checklist } from "@/components/reader/Checklist";
import { listCourses } from "@/lib/content/course";
import { InlineMarkdown } from "@/lib/content/markdown";
import { getProductDoc } from "@/lib/content/products";
import { t } from "@/lib/messages";

type Params = { course: string };

export function generateStaticParams() {
  return listCourses().map((course) => ({ course }));
}

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  const { title } = getProductDoc(course, "review-sheet");
  return title ? { title, description: t("meta.reviewSheet") } : { title: "Not found" };
}

export default async function ReviewSheetPage({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();
  const doc = getProductDoc(course, "review-sheet");
  if (!doc.sections.length) notFound();

  const lines = doc.sections.reduce((n, section) => n + section.items.length, 0);

  return (
    <ProductPage
      course={course}
      name="review-sheet"
      opening={
        <SheetOpening
          title={doc.title}
          chapters={doc.sections.length}
          lines={lines}
        />
      }
    >
      {doc.sections.map((section) => (
        <section key={section.id} id={section.id} className="prod-sec">
          <h2>{section.text}</h2>
          {/* One key per chapter of the sheet, so ticking chapter 3 never
              reaches chapter 4, and the section id keeps the key stable when
              chapters are reordered. */}
          <Checklist
            storageKey={`review-sheet:${course}:${section.id}`}
            items={section.items.map((item, i) => (
              <Fragment key={i}>
                <InlineMarkdown md={item} />
              </Fragment>
            ))}
          />
        </section>
      ))}
      <p className="ticknote">Ticks are remembered on this device, not in your account.</p>
    </ProductPage>
  );
}
