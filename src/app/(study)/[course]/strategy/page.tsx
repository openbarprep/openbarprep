/**
 * The exam strategy, as a page: how the exam is scored and paced, the call
 * decoder, the five steps, the eleven wrong answers. Prose and two tables, so it
 * takes the default body.
 *
 * And the default masthead, which is the whole point of it: of the five, this
 * is the essay, and the 42px sentence headline belongs to the one page that
 * is read straight through. It passes no `opening` — see `Openings.tsx`.
 */

import { notFound } from "next/navigation";
import { ProductPage } from "@/components/products/ProductPage";
import { listCourses } from "@/lib/content/course";
import { getProductDoc } from "@/lib/content/products";
import { t } from "@/lib/messages";

type Params = { course: string };

export function generateStaticParams() {
  return listCourses().map((course) => ({ course }));
}

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  const { title } = getProductDoc(course, "strategy");
  return title ? { title, description: t("meta.strategy") } : { title: "Not found" };
}

export default async function StrategyPage({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();
  if (!getProductDoc(course, "strategy").sections.length) notFound();
  return <ProductPage course={course} name="strategy" />;
}
