/**
 * The frame every product page is printed in.
 *
 * It is the section screen's grammar with the parts a product has in place of
 * the parts a section has: a mono label saying which product this is and what
 * the schedules charge for it, the file's own H1, a line offering the PDF the
 * page is the text of, and then the markdown under a sticky rail listing the
 * sections. Below the reading width the rail becomes a closed "Contents"
 * disclosure above the text — the browser's own, no JavaScript, so it works
 * on a page that ships none.
 *
 * The frame is shared; the masthead is not. A five-element stack printed five
 * times reads as one page with five sets of words in it — five H1s at one
 * size, one weight and one y-coordinate — so the top of the page is a slot
 * and each product fills it with its own content at its own size. The five
 * openings live in `Openings.tsx`, which is where the reasoning for each of
 * them is written; this file only holds the slot and what sits under it.
 *
 * - `opening` REPLACES the frame's H1. A product that passes one prints its
 *   own title inside it, first and at the frame's own size, with its figure
 *   under it. A product that passes nothing gets the frame's H1 alone.
 * - `running` prints the body's headings as running heads — sticky mono
 *   labels — rather than as display H2s. The one-sheet's twelve subject bands
 *   are a register, not twelve essays.
 *
 * `children` replaces the body for the three products that are more than
 * prose (the schedules' tables, the review sheet's ticks, the rule index's
 * register); the other two take the default, which prints each section under
 * its heading with the id the rail points at.
 *
 * Nothing here rewrites a word of the file.
 */

import type { ReactNode } from "react";
import { Markdown } from "@/lib/content/markdown";
import {
  PRODUCT_TIME,
  getProductDoc,
  getProductToc,
  productPdf,
  type PageProduct,
  type ProductDoc,
  type TocEntry,
} from "@/lib/content/products";
import { DotText } from "@/components/ui/DotRun";
import { ContentsSpy } from "./ContentsSpy";

/** The id the rail is named by. One rail to a page, so one id is enough. */
const RAIL_HEAD = "prod-contents-head";

/** Megabytes to one decimal — the downloads page's own rounding. */
function megabytes(bytes: number | undefined): string | null {
  return bytes === undefined ? null : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * The contents, as the reader's rail prints a list: mono, on hairlines. Same
 * classes as `Rail`'s rule list, because it is the same thing in the same
 * place — a list of what is on this page — only these ones are links.
 */
function Contents({ toc }: { toc: TocEntry[] }) {
  return (
    <ol className="rail-rules prod-toc">
      {toc.map((t) => (
        <li key={t.id}>
          {/* The one-sheet's entries end "· 4–10%" and this column is 22vw
              wide, so the weight wraps. Bound to the word before it, it
              wraps WITH that word and no line opens with a separator. */}
          <a href={`#${t.id}`}>
            <DotText text={t.text} />
          </a>
        </li>
      ))}
    </ol>
  );
}

/** The default body: every section under its own heading. */
export function ProductSections({ doc }: { doc: ProductDoc }) {
  return (
    <>
      {doc.sections.map((s) => (
        <section key={s.id} id={s.id} className="prod-sec">
          <h2>
            <DotText text={s.text} />
          </h2>
          <Markdown md={s.md} shiftHeadings={doc.shift} />
        </section>
      ))}
    </>
  );
}

export function ProductPage({
  course,
  name,
  opening,
  running = false,
  children,
}: {
  course: string;
  name: PageProduct;
  /**
   * This product's masthead, printed in place of the frame's H1 — and it
   * carries the H1 itself. See `Openings.tsx`.
   */
  opening?: ReactNode;
  /** Print the body's headings as running heads rather than display H2s. */
  running?: boolean;
  children?: ReactNode;
}) {
  const doc = getProductDoc(course, name);
  const toc = getProductToc(course, name);
  const pdf = productPdf(course, name);
  const size = megabytes(pdf?.bytes);
  // A product with one section has nothing to list, and a rail holding one
  // link is a column of air — the same rule the reader's rail follows.
  const rails = toc.length > 1;

  return (
    <div className={rails ? "prod-grid" : "prod-grid prod-grid-norail"}>
      <div className="prod-col">
        <p className="label prod-lab">
          {pdf?.name ?? name.replace(/-/g, " ")}
          <span className="prod-lab-sep"> · </span>
          {PRODUCT_TIME[name]}
        </p>

        {opening ?? <h1 className="sec-h1">{doc.title}</h1>}

        {pdf && (
          <p className="prod-pdf">
            <a href={pdf.href} className="tap">Download the PDF</a>
            {size && <span className="prod-pdf-size"> · {size}</span>}
          </p>
        )}

        {/* "Contents" is written twice on this page and read once: below 1180
            the rail is `display: none` and above it the disclosure is, and a
            box the browser is not displaying is out of the accessibility tree
            with it. What used to make a third was the aside's own
            `aria-label` sitting on top of the head it already contains — so
            the aside is named BY that head instead of beside it. */}
        {rails && (
          <details className="prod-fold">
            <summary>Contents</summary>
            <div className="prod-fold-body">
              <Contents toc={toc} />
            </div>
          </details>
        )}

        <div className={running ? "reader prod-body prod-running" : "reader prod-body"}>
          {doc.lead && <Markdown md={doc.lead} shiftHeadings={doc.shift} />}
          {/* A heading in the lead is a place on the page, so it gets an id
              and a line in the contents like any other. It keeps the level
              the file wrote it at — it is not a section — so the markdown
              here is the heading line and its own text, not a rebuilt H2.

              No `shiftHeadings` here, on purpose (P15 in the pre-beta
              audit): passing `doc.shift` — the amount SECTIONS need to land
              on H2 — used to shift this heading too. The schedules write
              their sections as H1s, which makes `doc.shift` 1, and a lead
              heading written as `## How to use these plans` (H2 in the
              file, one level below the sections the way the doc above
              says) landed as an H3: the page's own H1 straight to an H3,
              skipping H2 entirely. A lead heading is written at the level
              that is already right for the page — one below its H1 — so
              printing it exactly as written is the fix, not a second shift
              on top of the one the sections needed. */}
          {doc.leadParts.map((part) => (
            <section key={part.id} id={part.id} className="prod-sec">
              <Markdown md={part.md} />
            </section>
          ))}
          {children ?? <ProductSections doc={doc} />}
        </div>
      </div>

      {rails && (
        <aside aria-labelledby={RAIL_HEAD} className="prod-rail">
          <div className="prod-rail-body">
            <p className="rail-head" id={RAIL_HEAD}>
              Contents
            </p>
            <Contents toc={toc} />
          </div>
          {/* The one moving part on a public page: it marks the line the
              reader is inside. Server-rendered rail, client-side mark. */}
          <ContentsSpy />
        </aside>
      )}
    </div>
  );
}
