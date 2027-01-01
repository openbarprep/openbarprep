/**
 * The five ways in.
 *
 * The frame below the fold is shared — the rail, the PDF line, the body — and
 * that is right: five reading screens should be one reading screen. What was
 * wrong was the masthead. Five products printed the same five-element stack,
 * so the five H1s came out at the same size, the same weight and the same
 * y-coordinate, and a reader arriving at any of them met the same page with a
 * different set of words in it.
 *
 * So the masthead is per product, and it is composed out of what that product
 * actually is:
 *
 *   strategy       an essay. It keeps the frame's own H1 and has no opening
 *                  of its own.
 *   review sheet   the title, then the size of the job: 24 chapters, 164 lines.
 *   schedules      the title, then the choice between three plans.
 *   one-sheet      the title, then its one number, and the heaviest subject
 *                  drawn to length as a hairline of amber, the only amber any
 *                  of these openings carries.
 *   rule index     the title beside its count, and the run of numbers, which
 *                  is the tool, straight under them.
 *
 * The title comes first. The review sheet, the schedules and the one-sheet
 * used to open on a number up to two and a half times the title's size, with
 * the page's name the smallest heading on its own screen (December audit,
 * report 07, item 12); theirs is now the size Chapters and Practice print.
 *
 * Every number here is read off the file or off `FACTS.json`. Nothing is
 * typed: a chapter added to the review sheet, a rule added to the index, an
 * hour moved on a plan all move the figure without anyone editing this file.
 */

import { DotRun, DotTail } from "@/components/ui/DotRun";
import { t } from "@/lib/messages";
import { ruleLines, type ProductDoc, type SubjectBand } from "@/lib/content/products";

/* ── the review sheet ──────────────────────────────────────────────────── */

/** The title, then `24` CHAPTERS · 164 LINES. */
export function SheetOpening({
  title,
  chapters,
  lines,
}: {
  title: string;
  chapters: number;
  lines: number;
}) {
  return (
    <header className="open-sheet">
      <h1 className="open-h1">{title}</h1>
      <p className="open-sheet-top">
        <span className="open-sheet-fig">{chapters}</span>
        <span className="open-sheet-of">
          <DotTail head="chapters" tail={`${lines} lines`} dotClass="open-sep" />
        </span>
      </p>
    </header>
  );
}

/* ── the rule index ────────────────────────────────────────────────────── */

/**
 * The count, the name, and then the instrument itself.
 *
 * The jump used to sit inside the body, under the title and the PDF line,
 * which put the one thing this page is for below the one thing it shares with
 * four other pages. It is the masthead now.
 *
 * The dots travel with the number BEFORE them (`DotRun`), so a run of a
 * hundred numbers wraps as many times as it needs to and no line ever OPENS
 * with a "·" pointing back at nothing. See `DotRun` for the rule.
 */
export function IndexOpening({ title, doc }: { title: string; doc: ProductDoc }) {
  const codes = doc.sections
    .map((s) => ({ id: s.id, text: s.text, lines: ruleLines(s.md) }))
    .filter((code) => code.lines.length > 0);
  const rules = codes.reduce((n, code) => n + code.lines.length, 0);

  return (
    <header className="open-index">
      <div className="open-index-head">
        <h1 className="open-index-h1">{title}</h1>
        <p className="open-index-fig">
          {rules}
          <span className="open-index-of">
            <DotTail
              head="rules"
              tail={`${codes.length} ${codes.length === 1 ? "code" : "codes"}`}
              dotClass="open-sep"
            />
          </span>
        </p>
      </div>

      {codes.length > 0 && (
        <nav aria-label="Jump to a rule" className="ri-jump">
          {codes.map((code) => (
            <p key={code.id} className="ri-jump-row">
              <span className="ri-jump-head">{code.text}</span>
              <DotRun
                items={code.lines}
                keyOf={(line) => line.id}
                render={(line) => <a href={`#${line.id}`}>{line.no}</a>}
                itemClass="nodot ri-jump-n"
                dotClass="ri-jump-dot"
              />
            </p>
          ))}
        </nav>
      )}
    </header>
  );
}

/* ── the schedules ─────────────────────────────────────────────────────── */

/** One column of the comparison: a plan, its length, its clock, its anchor. */
export type PlanColumn = {
  /** `"7-day"`, `"14-day"`, `"1-month"` — what the headings are matched on. */
  id: string;
  name: string;
  /** The figure: how many days the plan runs. */
  days: number;
  /** The hours it charges in total, as FACTS priced it: `51`. */
  hours: number;
  /** The id of the section this column links down to. */
  href: string;
};

/**
 * The three plans as an actual comparison: three figures across three
 * columns, the hours under each, each column the link down to its own table.
 *
 * The page's title comes before them: it says what the three are.
 */
export function PlansOpening({
  title,
  columns,
}: {
  title: string;
  columns: PlanColumn[];
}) {
  if (!columns.length) return <h1 className="sec-h1">{title}</h1>;
  return (
    <header className="open-plans">
      <h1 className="open-h1">{title}</h1>
      <p className="label open-plans-lab">Choose one</p>
      <ol className="open-plans-cols">
        {columns.map((plan) => (
          <li key={plan.id} className="open-plans-col">
            <a href={`#${plan.href}`} className="open-plans-link">
              <span className="open-plans-fig">{plan.days}</span>
              <span className="open-plans-unit">{plan.name}</span>
              <span className="open-plans-hours">{plan.hours} h</span>
            </a>
          </li>
        ))}
      </ol>
    </header>
  );
}

/* ── the one-sheet ─────────────────────────────────────────────────────── */

/**
 * The title, one number, and the heaviest band drawn to its own length.
 *
 * The bar is a hairline — 1px of `--sig` — and its WIDTH is the top subject's
 * share of the exam, straight off the heading the file wrote. It is the one
 * amber mark in any of the five openings, and it is a mark and not text: see
 * the amber rule in `tokens.css`.
 *
 * With no figure to print (a sheet whose lead stopped saying how many rules
 * it carries) the page opens on its title at the frame's own size, rather
 * than on a number nobody wrote.
 */
export function OneSheetOpening({
  title,
  rules,
  band,
}: {
  title: string;
  rules: number | null;
  band: SubjectBand | null;
}) {
  if (rules === null) return <h1 className="sec-h1">{title}</h1>;
  return (
    <header className="open-one">
      <h1 className="open-h1">{title}</h1>
      <p className="open-one-top">
        <span className="open-one-fig">{rules}</span>
        <span className="open-one-of">{t("oneSheet.rules")}</span>
      </p>
      {band && (
        <p className="open-one-band">
          <span
            className="open-one-bar"
            style={{ width: `${band.high}%` }}
            aria-hidden
          />
          <span className="open-one-name">
            <DotTail
              head={band.name}
              tail={`${band.low}–${band.high}% of the exam`}
              dotClass="open-sep"
            />
          </span>
        </p>
      )}
    </header>
  );
}
