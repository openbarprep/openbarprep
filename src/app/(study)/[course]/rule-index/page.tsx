/**
 * The rule index, as a page.
 *
 * It opens on the instrument: the count of rules as the figure, and the run
 * of numbers itself — every rule on the page, as a link — directly under it,
 * above the PDF line rather than below it. See `IndexOpening`. The register
 * beneath is `RuleIndex`.
 */

import { notFound } from "next/navigation";
import { ProductPage } from "@/components/products/ProductPage";
import { RuleIndex } from "@/components/products/RuleIndex";
import { IndexOpening } from "@/components/products/Openings";
import { listCourses } from "@/lib/content/course";
import { getProductDoc } from "@/lib/content/products";
import { t } from "@/lib/messages";

type Params = { course: string };

export function generateStaticParams() {
  return listCourses().map((course) => ({ course }));
}

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  const { title } = getProductDoc(course, "rule-index");
  return title ? { title, description: t("meta.ruleIndex") } : { title: "Not found" };
}

export default async function RuleIndexPage({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();
  const doc = getProductDoc(course, "rule-index");
  if (!doc.sections.length) notFound();
  return (
    <ProductPage
      course={course}
      name="rule-index"
      opening={<IndexOpening title={doc.title} doc={doc} />}
    >
      <RuleIndex doc={doc} />
    </ProductPage>
  );
}
