/**
 * Downloads: the ten files, in the order the set uses them.
 *
 * The row is the link, and the link points at the file route rather than at
 * anything in `public/`, so the check that serves a file stays in one place.
 * The size is the byte count `scripts/measure-pdfs.ts` measured and wrote
 * beside the PDFs; a rebuilt PDF prints its new size on the next measuring,
 * without anyone editing a number. Measuring the file here instead would
 * print "unknown" everywhere on the deployed site: the PDFs are served from
 * Cloudflare's asset store and are not on the worker's disk to be measured.
 */

import Link from "next/link";
import { notFound } from "next/navigation";
import { listCourses, loadManifest } from "@/lib/content/course";
import { getFacts } from "@/lib/content/facts";
import {
  PAGE_PRODUCTS,
  PRODUCT_PDF,
  productHref,
  type PageProduct,
} from "@/lib/content/products";
import { fileSizes } from "@/lib/files";
import { FREE_TO_SHARE, LICENCE_NAME, LICENCE_URL } from "@/lib/licence";
import { t } from "@/lib/messages";

type Params = { course: string };

export function generateStaticParams() {
  return listCourses().map((course) => ({ course }));
}

export const metadata = { title: "Downloads", description: t("meta.downloads") };

/** Megabytes to one decimal, or a word when the file has not been measured. */
function size(bytes: number | undefined): string {
  return bytes === undefined
    ? "unknown"
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function sentence(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Five of the ten files are pages on the site as well. The map is read the
 * other way round from `PRODUCT_PDF`, so the number lives in one place: a
 * sixth product becoming a page is one line there and nothing here.
 */
const PAGE_BY_N = new Map<number, PageProduct>(
  PAGE_PRODUCTS.flatMap((name) => {
    const n = PRODUCT_PDF[name];
    return n === undefined ? [] : [[n, name] as const];
  }),
);

export default async function DownloadsPage({ params }: { params: Promise<Params> }) {
  const { course } = await params;
  if (!listCourses().includes(course)) notFound();

  const manifest = loadManifest(course);
  const products = getFacts(course).products;
  const bytes = fileSizes(course);

  return (
    <div className="pubwrap">
      <div className="pubhead">
        <h1 className="pubh1 pubh1-sm">Downloads</h1>
        <p className="pubhead-stat">
          {products.length} files · {manifest.name}
        </p>
      </div>

      <ol className="dlist">
        {products.map((p) => {
          const page = PAGE_BY_N.get(p.n);
          return (
            <li key={p.file}>
              {/* Named by its number, its name and what it does ("01 Book
                  Download"); what is in it and its size are the description
                  (F2-19 in the October audit). Read whole, every row was one
                  long sentence.

                  A plain `<a>`, never `<Link>`: Next's link fetches what it
                  points at as soon as the row is on screen, so opening this
                  page pulled 12 to 15 MB of PDFs before anything was tapped
                  (December audit, report 07). */}
              <a
                href={`/files/${course}/${p.file}`}
                className="drow"
                aria-labelledby={`drow-${p.n}-no drow-${p.n}-name drow-${p.n}-go`}
                aria-describedby={`drow-${p.n}-desc drow-${p.n}-size`}
              >
                <span className="drow-no" id={`drow-${p.n}-no`}>
                  {String(p.n).padStart(2, "0")}
                </span>
                <span className="drow-main">
                  <span className="drow-name" id={`drow-${p.n}-name`}>
                    {sentence(p.name)}
                  </span>
                  {/* Upper case at the start, like the name (F2-20): FACTS
                      opens six of the ten in lower case. */}
                  <span className="drow-desc" id={`drow-${p.n}-desc`}>
                    {sentence(p.desc)}
                  </span>
                </span>
                <span className="drow-size" id={`drow-${p.n}-size`}>
                  {size(bytes[p.file])}
                </span>
                <span className="drow-go" id={`drow-${p.n}-go`}>
                  Download
                </span>
              </a>
              {/* Outside the row, not inside it: the row is a link, and a
                  link cannot hold another one. */}
              {page && (
                <p className="drow-read">
                  <Link href={productHref(course, page)} className="tap">Read on the site</Link>
                </p>
              )}
            </li>
          );
        })}
      </ol>

      <p className="pubnote pubnote-rule">
        {FREE_TO_SHARE}: <a href={LICENCE_URL}>{LICENCE_NAME}</a>.
      </p>
    </div>
  );
}
