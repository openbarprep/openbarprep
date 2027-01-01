/**
 * About: the house page. The text is the course's own about file, rendered as
 * written. The page is the site's and has no course in its URL, so the file
 * is read from the first (and only) course folder.
 */

import { notFound } from "next/navigation";
import { listCourses } from "@/lib/content/course";
import { getProductMd } from "@/lib/content/loaders";
import { Markdown } from "@/lib/content/markdown";
import { t } from "@/lib/messages";

export const metadata = { title: "About", description: t("meta.about") };

export default async function AboutPage() {
  const [course] = listCourses();
  if (!course) notFound();

  return (
    <div className="pubprose">
      <h1 className="pubh1 pubh1-sm">About Open Bar Prep</h1>
      <div className="reader">
        <Markdown md={getProductMd(course, "about")} shiftHeadings={1} />
      </div>
    </div>
  );
}
