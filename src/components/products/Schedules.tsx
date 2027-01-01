/**
 * The schedules' body: the three plan tables, and the prose around them.
 *
 * Everything except a plan table is printed as markdown, the way the other
 * product pages print their sections. A plan table is rendered as a table
 * instead, for one reason: the reader's own plan and their own day in it are
 * marked on it, and a row can only be marked if the page knows which row it
 * is. The cells are the file's cells, rendered as written.
 *
 * A signed-out reader, a reader on self-paced, and a reader whose plan could
 * not be read all get the three tables unmarked — which is what the printed
 * schedules are.
 *
 * What the page OPENS with is not here: the three plans compared, as three
 * 53px figures across three columns, are the masthead now — `PlansOpening` in
 * `Openings.tsx`. They were a mono row above the prose, under a title printed
 * at the same size as four other titles; the question "which of the three" is
 * the reason a reader comes to this page and it should be the first thing on
 * it, not a caption under the fifth identical heading on the site.
 */

import { InlineMarkdown, Markdown } from "@/lib/content/markdown";
import {
  planIdForHeading,
  splitTable,
  type PlanNaming,
  type ProductDoc,
  type Table,
} from "@/lib/content/products";
import { ScrollTable } from "@/components/ui/ScrollTable";

/** One plan table, with the reader's day slugged if they are on this plan. */
function PlanTable({ table, day }: { table: Table; day: number | null }) {
  return (
    <ScrollTable>
      <table className="plan-table">
        <thead>
          <tr>
            {table.head.map((cell, i) => (
              <th key={i}>{cell}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, i) => {
            const here = day !== null && row[0] === String(day);
            return (
              <tr key={i} aria-current={here ? "step" : undefined}>
                {row.map((cell, j) => (
                  <td key={j}>
                    {j === 0 && here ? (
                      <span className="plan-slug">{cell}</span>
                    ) : (
                      <InlineMarkdown md={cell} />
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollTable>
  );
}

export function Schedules({
  doc,
  plans,
  plan,
  day,
}: {
  doc: ProductDoc;
  /** The course's own plans: what a heading is matched against. */
  plans: readonly PlanNaming[];
  /** The reader's plan id, or null when there is none to mark. */
  plan: string | null;
  /** Their day in it, or null when the plan has not started or has run out. */
  day: number | null;
}) {
  return (
    <>
      {doc.sections.map((section) => {
        // Only the three plan tables are taken apart. Every other section —
        // the reading order, the rounds table, the final two days — is the
        // file, rendered as the file.
        const id = planIdForHeading(section.text, plans);
        const mine = id !== null && id === plan;
        const split = id === null ? null : splitTable(section.md);
        const table = split?.table ?? null;
        return (
          <section key={section.id} id={section.id} className="prod-sec">
            <h2>{section.text}</h2>
            {mine && (
              <p className="label plan-tag">
                Your plan
                {day !== null && table && (
                  <>
                    <span className="plan-tag-sep"> · </span>
                    Day {day} of {table.rows.length}
                  </>
                )}
              </p>
            )}
            {split === null || table === null ? (
              <Markdown md={section.md} shiftHeadings={doc.shift} />
            ) : (
              <>
                {split.before && <Markdown md={split.before} shiftHeadings={doc.shift} />}
                <PlanTable table={table} day={mine ? day : null} />
                {split.after && <Markdown md={split.after} shiftHeadings={doc.shift} />}
              </>
            )}
          </section>
        );
      })}
    </>
  );
}
