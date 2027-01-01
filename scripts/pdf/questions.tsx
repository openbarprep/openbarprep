/**
 * Question-bank YAML -> print HTML. Two views of the same question: the
 * question itself (stem + four choices, no answer) for Part 1, and the
 * answer with its explanation for Part 2 -- the shipped PDFs always split a
 * question set this way (all the stems, then all the answers), rather than
 * printing an answer right under its question, so the reader can use Part 1
 * as a timed set.
 */

import { renderToStaticMarkup } from "react-dom/server";
import { InlineMarkdown, Markdown } from "../../src/lib/content/markdown";
import type { Question } from "../../src/lib/content/questions";

const LETTERS = ["A", "B", "C", "D"] as const;

/**
 * Put a bold lead-in ("1.", "(B)") directly into the markdown text rather
 * than rendering it as a separate element beside the `Markdown` output.
 *
 * An earlier version rendered the number as a `<span>` floated left of the
 * text; that puts the number and the stem's first words in two different
 * text runs, and pdftotext does not reliably rejoin a floated run with the
 * block it floats beside -- confirmed by hand: extracting a stem that way
 * came back as a bare number on its own line, with the stem's own opening
 * words nowhere near it, breaking any check (this file's own --check
 * included) that looks for "1. <first words of the stem>" as one line.
 * Folding the lead-in into the markdown string puts it in the SAME paragraph
 * react-markdown produces, which is the same paragraph pdftotext reads back.
 */
function withLeadIn(leadIn: string, md: string): string {
  return `**${leadIn}** ${md}`;
}

export function renderQuestionHtml(q: Question, displayNo: number | string): string {
  return renderToStaticMarkup(
    <div className="q-item">
      {/* `q-stem` is a div, not a `p`: a few stems run to two or three
          paragraphs, and `Markdown` (unlike `InlineMarkdown`) prints each of
          its own `<p>` tags, which a `<p>` wrapper cannot legally contain. */}
      <div className="q-stem">
        <Markdown md={withLeadIn(`${displayNo}.`, q.stem)} />
      </div>
      <ul className="q-opts">
        {LETTERS.map((letter) =>
          q.options[letter] === undefined ? null : (
            <li key={letter}>
              ({letter}) <InlineMarkdown md={q.options[letter]} />
            </li>
          ),
        )}
      </ul>
    </div>,
  );
}

export function renderAnswerHtml(q: Question, displayNo: number | string): string {
  const wrongLetters = LETTERS.filter((l) => l !== q.answer && q.options[l] !== undefined);
  return renderToStaticMarkup(
    <div className="ans-item">
      {/* The spans carry no words of their own and add no line breaks -- they
          are only there so print.css can put the number and the correct
          letter in the accent while the rest of the line stays black. The
          line still reads back out of the PDF as "1. Answer: B." exactly as
          it did when it was one run of plain text, which is what the --check
          text comparison and the earlier reasoning about floated elements in
          `withLeadIn` above both depend on. */}
      <p className="ans-head">
        <span className="a-no">{displayNo}.</span> Answer:{" "}
        <span className="a-letter">{q.answer}</span>.
      </p>
      <div className="ans-why">
        <Markdown md={q.why_right} />
      </div>
      {wrongLetters.map((letter) => (
        // Same reasoning as `q-stem`: `why_wrong` entries can run multiple
        // paragraphs, so this is a div wrapping `Markdown`'s own `<p>` tags,
        // with the letter folded into the markdown text rather than floated.
        <div className="ans-why" key={letter}>
          <Markdown md={withLeadIn(`(${letter})`, q.why_wrong?.[letter] ?? "")} />
        </div>
      ))}
    </div>,
  );
}
