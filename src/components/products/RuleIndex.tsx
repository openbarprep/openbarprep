/**
 * The rule index's body: every rule the book cites, as a register.
 *
 * The file is two headed lists — the Rules of Professional Conduct and the
 * Code of Judicial Conduct — one bullet a rule. This page is not an essay and
 * should not open like one, so it opens as what it is: two columns on a
 * hairline, the number in mono at a fixed measure so the column of them reads
 * down the page, the title and its chapters beside it; and the name of the
 * code the reader is currently in as a running head that stays at the top of
 * the window, because a hundred lines below the heading "Code of Judicial
 * Conduct" the heading is four screens away.
 *
 * The jump — the run of numbers that is the only reason to open this page
 * rather than the PDF — used to sit here, under the title and the PDF line.
 * It is the masthead now: see `IndexOpening` in `Openings.tsx`. A lookup
 * instrument buried under the frame is not a lookup instrument.
 *
 * The number is not printed twice: the file's bold span holds it, and what
 * goes in the second column is what the file wrote after it.
 */

import { InlineMarkdown, Markdown } from "@/lib/content/markdown";
import { ruleLines, type ProductDoc } from "@/lib/content/products";

export function RuleIndex({ doc }: { doc: ProductDoc }) {
  const codes = doc.sections.map((s) => ({ ...s, lines: ruleLines(s.md) }));

  return (
    <>
      {codes.map((code) => (
        <section key={code.id} id={code.id} className="prod-sec">
          {/* The running head: the same words the contents rail lists, held
              at the top of the window while its own rules go past. */}
          <h2 className="prod-run-head">{code.text}</h2>
          {/* This page is an anchor per rule, and a rule is a bullet opening
              with a bold number. A section written some other way — a note
              between the two codes, a third list that is prose — is printed
              as the file wrote it rather than silently dropped, which is what
              an empty list here used to do. */}
          {code.lines.length > 0 ? (
            <ul className="ri-list">
              {code.lines.map((line) => (
                <li key={line.id} id={line.id} className="ri-row">
                  <span className="ri-no">{line.label}</span>
                  <span className="ri-txt">
                    <InlineMarkdown md={line.rest} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Markdown md={code.md} shiftHeadings={doc.shift} />
          )}
        </section>
      ))}
    </>
  );
}
