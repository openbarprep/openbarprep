/**
 * The exam dates page's own two parts: what is next, under the title, and the
 * table of sittings with each row marked by the calendar.
 *
 * Every date is printed as the file writes it. Only the marks are worked out,
 * from the day it is where NCBE counts its deadlines.
 */

import { InlineMarkdown, Markdown } from "@/lib/content/markdown";
import {
  isClosed,
  isPast,
  nextSittings,
  readSittings,
  sittingsSection,
  type Sitting,
} from "@/lib/content/exam-dates";
import type { ProductDoc } from "@/lib/content/products";
import { fill, t } from "@/lib/messages";
import { ScrollTable } from "@/components/ui/ScrollTable";

/** The title, then the next sitting and the deadline that still matters. */
export function DatesOpening({
  title,
  sittings,
  today,
}: {
  title: string;
  sittings: readonly Sitting[];
  today: string;
}) {
  const { next, open } = nextSittings(sittings, today);
  return (
    <header className="open-dates">
      <h1 className="open-h1">{title}</h1>
      {next === null ? (
        <p>{t("examDates.none")}</p>
      ) : (
        <>
          <p>
            <strong>{fill("examDates.next", { days: next.days })}</strong>{" "}
            {next === open
              ? fill("examDates.registerBy", { date: next.register })
              : t("examDates.closed")}
          </p>
          {next !== open && (
            <p>
              {open
                ? fill("examDates.open", { days: open.days, date: open.register })
                : t("examDates.noneOpen")}
            </p>
          )}
        </>
      )}
    </header>
  );
}

/** The word beside a sitting's name, or none for one that is simply later. */
function mark(s: Sitting, next: Sitting | null, today: string): string | null {
  if (isPast(s, today)) return t("examDates.tagPast");
  return s === next ? t("examDates.tagNext") : null;
}

function Tag({ word }: { word: string | null }) {
  return word ? <span className="dates-tag">{word}</span> : null;
}

/** The body: the file's sections, the table drawn as a table with its marks. */
export function ExamDates({ doc, today }: { doc: ProductDoc; today: string }) {
  const dated = sittingsSection(doc);
  const sittings = dated ? readSittings(dated.table) : [];
  const { next } = nextSittings(sittings, today);
  return (
    <>
      {doc.sections.map((section) => (
        <section key={section.id} id={section.id} className="prod-sec">
          <h2>{section.text}</h2>
          {dated === null || section.id !== dated.id ? (
            <Markdown md={section.md} shiftHeadings={doc.shift} />
          ) : (
            <>
              {dated.before && <Markdown md={dated.before} shiftHeadings={doc.shift} />}
              <ScrollTable>
                <table>
                  <thead>
                    <tr>
                      {dated.table.head.map((cell, i) => (
                        <th key={i}>{cell}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dated.table.rows.map((row, i) => (
                      <tr key={i}>
                        {row.map((cell, j) => (
                          <td key={j}>
                            <InlineMarkdown md={cell} />
                            {j === 0 && <Tag word={mark(sittings[i], next, today)} />}
                            {j === 2 && !isPast(sittings[i], today) && isClosed(sittings[i], today) && (
                              <Tag word={t("examDates.tagClosed")} />
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollTable>
              {dated.after && <Markdown md={dated.after} shiftHeadings={doc.shift} />}
            </>
          )}
        </section>
      ))}
    </>
  );
}
