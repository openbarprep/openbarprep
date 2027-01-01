/**
 * The corrections screen: everything a reader sees on `/corrections`.
 *
 * Split from the page so that the page is a query and this is a list, and so
 * that all three states — nothing yet, some rows, and a read that failed —
 * can be rendered to markup in a test without a database.
 *
 * The rows are gathered under the file each one corrects, because that is how
 * a reader arrives: holding one of the ten PDFs, wanting to know whether the
 * page in front of them is still right.
 *
 * Two things about the words on it.
 *
 * The eyebrow said CORRECTIONS and the H1 an inch under it said "Corrections"
 * — the same word twice, which is a stutter and not a hierarchy. The eyebrow
 * stays, because it is the site's own name for this page and the footer links
 * to it by that name; the H1 says what the page actually holds.
 *
 * And the empty state is designed. The table has no rows today, so "None yet."
 * IS this page for almost everyone who opens it: it gets the rule — at the
 * READING measure, not the width of the page — it gets the size of an answer,
 * and it gets the two lines that say what will appear here and how to put
 * something on it. A blank page under a heading is not an empty state, it is
 * an unfinished one.
 */

import Link from "next/link";
import {
  correctionDate,
  groupCorrections,
  type Correction,
} from "@/lib/study/corrections";
import { t } from "@/lib/messages";

export function Corrections({
  /** The published corrections, or null when the read failed. */
  rows,
  /** The address in the course manifest, when there is one. */
  contact,
}: {
  rows: Correction[] | null;
  contact?: string | null;
}) {
  const groups = rows ? groupCorrections(rows) : [];

  /**
   * The one thing a reader can do on this page, written once. On a page with
   * a list it follows the list's own description; on a page with nothing on
   * it, it is the only line that asks anything of anybody.
   */
  const report = contact ? (
    <>
      Report one: <a href={`mailto:${contact}`}>{contact}</a>
    </>
  ) : (
    <>
      Report one from the <Link href="/about">About page</Link>.
    </>
  );

  return (
    <div className="pubprose">
      <p className="label">{t("public.corrections")}</p>
      <h1 className="pubh1 pubh1-sm">Mistakes we have fixed</h1>

      {/* A failed read is not an empty list. "None yet." is a claim about the
          course, and it is not one we can make from a query that did not
          answer — so the two states take the same frame and say different
          things in it. */}
      {rows === null ? (
        <div className="corr-empty">
          <p className="corr-none">Not readable.</p>
          <p className="corr-when">
            The list could not be read just now. Try again in a moment.
          </p>
          <p className="corr-lead">{report}</p>
        </div>
      ) : groups.length === 0 ? (
        <div className="corr-empty">
          <p className="corr-none">None yet.</p>
          <p className="corr-when">
            When we fix a mistake in the book, it is listed here with the date.
          </p>
          <p className="corr-lead">{report}</p>
        </div>
      ) : (
        <>
          <p className="corr-lead">
            Newest first, gathered under the file each one corrects. {report}
          </p>
          <div className="corr-list">
            {groups.map((group) => (
              <section key={group.file} className="corr-group">
                {/* The file name exactly as the row stores it, in mono: it is
                    the name on the download, and a reader matches it. */}
                <p className="corr-file">{group.file}</p>
                <ul className="corr-rows">
                  {group.rows.map((row) => (
                    <li key={row.id} className="corr-row">
                      {/* Each dot travels with the part BEFORE it and is held
                          to it by `.nodot`, so a row that wraps never opens a
                          line on a separator. See `DotRun.tsx`. */}
                      <span className="nodot corr-when-cell">
                        <span className="corr-date">
                          {correctionDate(row.publishedAt)}
                        </span>
                        <span className="corr-sep" aria-hidden>
                          ·
                        </span>
                      </span>
                      <span className="corr-loc">
                        {row.location}
                        {/* Named so the phone stylesheet can drop it: there
                            the correction moves to its own line and there is
                            nothing after this dot to point at. */}
                        <span className="corr-sep corr-sep-wrap" aria-hidden>
                          ·
                        </span>
                      </span>
                      <span className="corr-text">{row.text}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
