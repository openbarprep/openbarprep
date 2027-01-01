/**
 * The study schedules, as a page: the reading order, the practice bank
 * rounds, the three plan tables and the final two days.
 *
 * The one thing the PDF cannot do is say which of the three plans is yours.
 * This page can, so it does — the reader's plan gets a mono tag and their own
 * day is slugged in its table. It reads the plan through the same cached call
 * the shell's countdown uses, so a reader who is signed in pays for no extra
 * query, and a reader who is not sees the three plans exactly as printed.
 *
 * And it OPENS on the comparison, because that is the question a reader
 * brings here: `7 / 14 / 30` as three 53px figures across three columns, the
 * hours each one charges under it, every column the link down to its own
 * table. The days are counted off the parsed plans and the hours come off
 * `FACTS.plans`, so a schedules rewrite moves the figures without anyone
 * editing this page. The title is the caption under them.
 */

import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductPage } from "@/components/products/ProductPage";
import { Schedules } from "@/components/products/Schedules";
import { PlansOpening, type PlanColumn } from "@/components/products/Openings";
import { listCourses } from "@/lib/content/course";
import { getPlan, getPlans } from "@/lib/content/plans";
import { getProductDoc, planIdForHeading, productHref } from "@/lib/content/products";
import { planDay } from "@/lib/study/enrollment";
import { readPlanContext } from "../enrollment-read";
import { t } from "@/lib/messages";

type Params = { course: string };

/** It marks the signed-in reader's own day, so it is never static. */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  const { title } = getProductDoc(course, "schedules");
  return title ? { title, description: t("meta.schedules") } : { title: "Not found" };
}

export default async function SchedulesPage({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();
  const doc = getProductDoc(course, "schedules");
  if (!doc.sections.length) notFound();

  const ctx = await readPlanContext(course);
  // No plan, a plan that could not be read, and self-paced are all "nothing
  // to mark": the tables are printed as the schedules print them.
  const plan = ctx.known ? (ctx.enrollment?.plan ?? null) : null;
  const on = plan ? getPlan(course, plan) : null;
  // Only a plan that has actually started has a day on it. Before it starts
  // and after it has run out there is no row that is today.
  const position = on ? planDay(ctx.enrollment, on, ctx.today) : null;
  const day = position?.state === "on" ? position.day : null;

  // The masthead's three columns. The timed plans only: self-paced has no
  // days, no clock and no table on this page, so it has no column to stand
  // in. And the anchors come from the file's own headings, through the same
  // `planIdForHeading` the tables below are matched with, so a plan the
  // schedules print no table for is dropped rather than linked into the dark.
  const plans = getPlans(course);
  const anchor = new Map<string, string>();
  for (const section of doc.sections) {
    const id = planIdForHeading(section.text, plans);
    if (id !== null) anchor.set(id, section.id);
  }
  const columns: PlanColumn[] = plans
    .filter((p) => p.days.length > 0 && anchor.has(p.id))
    .map((p) => ({
      id: p.id,
      name: p.name,
      days: p.days.length,
      hours: p.hoursTotal,
      href: anchor.get(p.id)!,
    }));

  return (
    <ProductPage
      course={course}
      name="schedules"
      opening={
        <>
          <PlansOpening title={doc.title} columns={columns} />
          <p className="prod-pdf">
            <Link href={productHref(course, "exam-dates")} className="tap">
              {t("examDates.fromSchedules")}
            </Link>
          </p>
        </>
      }
    >
      <Schedules doc={doc} plans={plans} plan={plan} day={day} />
    </ProductPage>
  );
}
