/**
 * A screen's blocks, drawn in the house callouts.
 *
 * Every block keeps the book's words. The only thing removed is the leading
 * label the book wrote for print — `**Worked example.**`, `**TRAP.**`,
 * `**TIP.**`, `**Plain English.**`, the rule box's own title line — because
 * the page prints that label itself, in mono, in the margin beside the block
 * (or above it on a narrow screen). Nothing else is rewritten.
 *
 * These are server components: no state, no "use client".
 */

import { Markdown } from "@/lib/content/markdown";
import { isRowExamples, matchRowExamples } from "@/lib/content/row-examples";
import type { RuleLinkContext } from "@/lib/content/rule-index";
import type { Block } from "@/lib/content/sections";
import { MNEMONIC_WORD_MAX } from "./Rail";

/**
 * The section page hands every block its rule-link context, so a "Rule
 * 1.8(a)" in any callout links to the section that teaches it; a screen
 * rendered without one (the chapter close, a test) prints plain text.
 */
type Links = { ruleLinks?: RuleLinkContext };

/* ── label stripping ───────────────────────────────────────────────────── */

/** `**Worked example.**`, `**Second worked example (the motel).**`, … */
const EXAMPLE_LABEL = /^\*\*(?:Worked example|Second worked example|Third worked example)[^*]*\*\*\s*/;
const TRAP_LABEL = /^\*\*TRAP[^*]*\*\*\s*/;
const TIP_LABEL = /^\*\*TIP[^*]*\*\*\s*/;
/** `**Mnemonic: SPATE + J**`, `**Mnemonic — PALS:**`, `**Mnemonic:**`. */
const MNEMONIC_LABEL = /^\*\*\s*Mnemonic[^*]*\*\*\s*(?:[—–-]\s*)?/;
/** The word inside that label, when the label carries one. */
const MNEMONIC_WORD = /^\*\*\s*Mnemonic\s*[—–:-]\s*([^*:]+?)\s*:?\*\*/;
/** The two run-in labels the book opens a prose block with. */
const WHY_LABEL = /^\*\*Why this rule exists[.:]?\*\*\s*/;
const PLAIN_LABEL = /^\*\*Plain English[.:]?\*\*\s*/;

function strip(md: string, label: RegExp): string {
  return md.replace(label, "").trim();
}

/**
 * The longest first line of a rule box that is printed as its small label, in
 * letters. A longer one is the rule itself, and spaced capitals made it the
 * hardest thing on the page to read: 13.2.5's is 324 letters (December audit,
 * report 07, item 3). It prints as the bold sentence the book wrote.
 */
export const RULE_LABEL_MAX = 60;

/**
 * A rule box repeats its title as its first line; the label prints it, so
 * drop that line from the body. Only ever drop a line that IS the title —
 * with a label, the first line must equal `**${label}**` exactly (trimmed);
 * without one, only a whole-line bold with nothing else on it counts. A line
 * that merely starts and ends with bold text (`**L** — another **Lawyer**`)
 * is body, not a title, and must stay.
 *
 * A title that runs straight on into the rule (`**Rule 3.2 — Expediting
 * litigation.** A lawyer shall …`) is dropped too, and the sentence after it
 * stays. Its full stop is what marks it: `**Rule 4.1(b)** bars …` has none,
 * and there the bold words are the sentence's own.
 */
function ruleBody(md: string, label?: string): string {
  const lines = md.split("\n");
  const first = (lines[0] ?? "").trim();
  if (label?.endsWith(".") && first.startsWith(`**${label}** `))
    return [first.slice(label.length + 5), ...lines.slice(1)].join("\n").trim();
  const isTitle = label
    ? first === `**${label}**`
    : /^\*\*[^*]+\*\*\s*$/.test(first);
  if (isTitle) lines.shift();
  return lines.join("\n").trim();
}

/* ── rule box rows ─────────────────────────────────────────────────────── */

/** A top-level `- ` bullet; nested ones carry leading space and are body. */
const TOP_BULLET = /^[-*]\s+(.*)$/;
/**
 * `**Scope (Rule 1.6(a)):** …` and `**Scope**: …` — a bold lead and a colon.
 *
 * Neither alternative may cross a `**`: the lead is the FIRST bold run of the
 * bullet and nothing beyond it. Without `[^*]`, chapter 15 §15.3.1's
 * `**(f)** Not make … **Exception:** …` matched from the opening `**` all the
 * way to the colon inside the second bold run, and a 314-character sentence
 * ended up in a 96px mono cell.
 */
const LEAD = /^\*\*([^*]+?)\s*:\s*\*\*\s*|^\*\*([^*]+?)\*\*\s*:\s*/;

/**
 * The same shape of lead without the colon: `**Why this rule exists.** — the
 * reason the rule was written`. The front matter's "How to read a page" list
 * names a label and then explains it, which is the row grammar exactly, so it
 * is drawn with the row grammar rather than as a run of bullets.
 */
const DEF_LEAD = /^\*\*([^*]+?)\*\*\s*(?:[—–:-]\s*)?/;

type Row = { lead: string | null; body: string };
type Segment = { kind: "text"; md: string } | { kind: "rows"; rows: Row[] };

/** Take two spaces of indent off every line, so a nested list reads as a list. */
function dedent(lines: string[]): string {
  const indents = lines
    .filter((l) => l.trim())
    .map((l) => l.length - l.trimStart().length);
  const n = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(n)).join("\n").trim();
}

/** Split one bullet into its mono lead label and the rest of the row. */
function toRow(lines: string[], pattern: RegExp): Row {
  const first = lines[0];
  const m = pattern.exec(first);
  if (!m) return { lead: null, body: dedent(lines) };
  const lead = (m[1] ?? m[2]).trim();
  const rest = [first.slice(m[0].length), ...lines.slice(1)];
  return { lead, body: dedent(rest) };
}

/**
 * A rule box is a stack of rules, not a paragraph with dashes: every top-level
 * bullet becomes a row on a hairline, and a bullet that opens with a bold lead
 * ending in a colon puts that lead in its own mono cell. Everything that is
 * not a top-level bullet run (a lead-in sentence, a closing paragraph, a
 * table) stays markdown and renders as it is.
 */
function segments(md: string, pattern: RegExp = LEAD): Segment[] {
  const out: Segment[] = [];
  const lines = md.split("\n");
  let text: string[] = [];
  let rows: Row[] = [];
  let item: string[] | null = null;

  const flushText = () => {
    const t = text.join("\n").trim();
    if (t) out.push({ kind: "text", md: t });
    text = [];
  };
  const flushItem = () => {
    if (item) rows.push(toRow(item, pattern));
    item = null;
  };
  const flushRows = () => {
    flushItem();
    if (rows.length) out.push({ kind: "rows", rows });
    rows = [];
  };

  for (const line of lines) {
    const bullet = TOP_BULLET.exec(line);
    if (bullet) {
      flushText();
      flushItem();
      item = [bullet[1]];
      continue;
    }
    if (item) {
      // Indented and blank lines belong to the bullet above; anything else
      // starts at the left margin and closes the run.
      if (!line.trim() || /^\s/.test(line)) {
        item.push(line);
        continue;
      }
      flushRows();
    }
    text.push(line);
  }
  flushRows();
  flushText();
  return out;
}

/**
 * A bullet list that is really a list of definitions, drawn as the rule box
 * draws its rows: the bold lead in a mono cell, the explanation beside it.
 * `dl` rather than `ul`, because that is what the list is. Anything in the
 * markdown that is not a top-level bullet run stays markdown.
 */
export function DefList({ md, shiftHeadings = 0 }: { md: string; shiftHeadings?: number }) {
  return (
    <>
      {segments(md, DEF_LEAD).map((seg, i) => {
        if (seg.kind === "text") return <Markdown key={i} md={seg.md} shiftHeadings={shiftHeadings} />;
        // A list where nothing carries a lead is not a list of definitions —
        // it is a bullet list the label-stripping regex happened to also
        // match against. Draw it as the `ul` it is, not a `dl` with an empty
        // term cell on every row.
        if (!seg.rows.some((row) => row.lead)) {
          return (
            <ul className="deflist-plain" key={i}>
              {seg.rows.map((row, j) => (
                <li key={j}>
                  <Markdown md={row.body} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <dl className="deflist" key={i}>
            {seg.rows.map((row, j) =>
              row.lead ? (
                // Each row is its own `div` group (dt then dd), which is a
                // valid `dl` grouping; `.deflist-row` is `display: contents`
                // so the grid layout still sees `.lead`/`.rb-body` as direct
                // items, unaffected by the wrapper.
                <div className="deflist-row" key={j}>
                  <dt className="lead">{row.lead}</dt>
                  <dd className="rb-body">
                    <Markdown md={row.body} />
                  </dd>
                </div>
              ) : (
                // A lead-less bullet beside others that have one: no term for
                // this row, so no empty `dt` — the body alone spans the row,
                // still wrapped in its own `.deflist-row` div so a `dd` never
                // appears outside a group.
                <div className="deflist-row" key={j}>
                  <dd className="rb-body deflist-row-plain">
                    <Markdown md={row.body} />
                  </dd>
                </div>
              ),
            )}
          </dl>
        );
      })}
    </>
  );
}

/* ── the callouts ──────────────────────────────────────────────────────── */

function RuleBox({
  block,
  ruleLinks,
  screen = false,
}: { block: Block; screen?: boolean } & Links) {
  // On a section's reading screen only: the PDFs are left as they are.
  const sentence = screen && (block.label?.length ?? 0) > RULE_LABEL_MAX;
  return (
    <section className="rule">
      {block.label && !sentence && <p className="label">{block.label.replace(/\.$/, "")}</p>}
      {segments(sentence ? block.md.trim() : ruleBody(block.md, block.label)).map((seg, i) =>
        seg.kind === "text" ? (
          <Markdown key={i} md={seg.md} ruleLinks={ruleLinks} />
        ) : (
          /* One grammar per box: every row is the same two cells, and a row
             with no lead prints an EMPTY lead cell, so the body's left edge is
             one line all the way down the box. A box where NO row carries a
             lead has no edge to hold — 65 of the course's 103 rule boxes are
             that kind — so it drops the cell rather than gutter a quarter of
             the measure behind nothing. */
          <ul
            className={
              seg.rows.some((r) => r.lead) ? "rb-list" : "rb-list rb-list-plain"
            }
            key={i}
          >
            {seg.rows.map((row, j) => (
              <li key={j}>
                <span className="lead">{row.lead}</span>
                <div className="rb-body">
                  <Markdown md={row.body} ruleLinks={ruleLinks} />
                </div>
              </li>
            ))}
          </ul>
        ),
      )}
    </section>
  );
}

function Example({ block, no, ruleLinks }: { block: Block; no: number } & Links) {
  return (
    <section className="example">
      <p className="ex-no">Ex. {no}</p>
      <Markdown md={strip(block.md, EXAMPLE_LABEL)} ruleLinks={ruleLinks} />
    </section>
  );
}

function Trap({ block, ruleLinks, screen = false }: { block: Block; screen?: boolean } & Links) {
  return (
    <aside className="trap" aria-label="The trap">
      {!screen && <p className="label label-trap">The trap</p>}
      <Markdown md={strip(block.md, TRAP_LABEL)} ruleLinks={ruleLinks} />
    </aside>
  );
}

function Tip({ block, ruleLinks, screen = false }: { block: Block; screen?: boolean } & Links) {
  return (
    <aside className="tip" aria-label="Exam tip">
      {!screen && <p className="label">Exam tip</p>}
      <Markdown md={strip(block.md, TIP_LABEL)} ruleLinks={ruleLinks} />
    </aside>
  );
}

function Mnemonic({ block, ruleLinks }: { block: Block } & Links) {
  const word = MNEMONIC_WORD.exec(block.md.trim())?.[1]?.trim();
  return (
    <section className="mnem">
      <p className="label">Mnemonic</p>
      {word && <p className={word.length > MNEMONIC_WORD_MAX ? "mnem-word is-phrase" : "mnem-word"}>{word}</p>}
      <Markdown md={strip(block.md, MNEMONIC_LABEL)} ruleLinks={ruleLinks} />
    </section>
  );
}

/* ── a table with row examples ─────────────────────────────────────────── */

/**
 * Stage 7 part 2: a table followed by a ROW EXAMPLES list (see
 * `row-examples.ts`). On a reading screen the two print as one unit: the
 * table, whose first cells open each row's example, with the list as
 * written below it until the page's script runs. Returns null when the list
 * and the table do not match row for row (the content check fails on that),
 * so the screen falls back to printing both as they are.
 */
function TableWithExamples({
  table,
  list,
  ruleLinks,
}: {
  table: Block;
  list: Block;
} & Links) {
  const { examples, errors } = matchRowExamples(table.md, list.md);
  if (errors.length) return null;
  return (
    <Markdown
      md={table.md}
      ruleLinks={ruleLinks}
      rowExamples={{
        examples: examples.map((md, i) => <Markdown key={i} md={md ?? ""} />),
        fallback: <Markdown md={list.md} ruleLinks={ruleLinks} />,
      }}
    />
  );
}

/** True when `block` is a table that `next`, a ROW EXAMPLES list, matches row for row. */
function pairsWithExamples(block: Block, next: Block | undefined): next is Block {
  return (
    block.kind === "table" &&
    !!next &&
    isRowExamples(next.md) &&
    matchRowExamples(block.md, next.md).errors.length === 0
  );
}

/* ── the switch ────────────────────────────────────────────────────────── */

/**
 * One block. `exampleNo` is the running number of worked examples on the
 * screen; a block rendered on its own is example one.
 *
 * `screen` is true beside a margin label, on a section's reading screen. The
 * margin already says "Trap" or "Tip", so the box does not say it again
 * (December audit, report 07, item 15), and a rule box's long first line is a
 * sentence rather than a label (item 3). The PDFs and the chapter pages have
 * no margin labels and print as they did.
 */
export function BlockView({
  block,
  exampleNo = 1,
  ruleLinks,
  screen = false,
}: {
  block: Block;
  exampleNo?: number;
  screen?: boolean;
} & Links) {
  switch (block.kind) {
    case "rule":
      return <RuleBox block={block} ruleLinks={ruleLinks} screen={screen} />;
    case "example":
      return <Example block={block} no={exampleNo} ruleLinks={ruleLinks} />;
    case "trap":
      return <Trap block={block} ruleLinks={ruleLinks} screen={screen} />;
    case "tip":
      return <Tip block={block} ruleLinks={ruleLinks} screen={screen} />;
    case "mnemonic":
      return <Mnemonic block={block} ruleLinks={ruleLinks} />;
    case "table":
      // The Markdown component's own table renderer already wraps a table
      // in the scrolling `.tbl` box (P1 in the pre-beta audit) — wrapping it
      // again here would just nest two of them for no reason.
      return <Markdown md={block.md} ruleLinks={ruleLinks} />;
    default:
      return <Markdown md={block.md} ruleLinks={ruleLinks} />;
  }
}

/* ── margin labels ─────────────────────────────────────────────────────── */

/**
 * What the margin says about a block, and what is left of the block once the
 * margin has said it. A prose block that opens with one of the book's two
 * run-in labels hands that label to the margin and prints the sentence
 * without it; everything else keeps its words and takes the label the kind
 * implies. Blocks with nothing worth naming — plain prose, lists, tables —
 * get an empty margin, so the column still lines up.
 */
function margined(
  block: Block,
  exampleNo: number,
): { label: string; trap?: boolean; block: Block } {
  switch (block.kind) {
    case "rule":
      return { label: "Rule", block };
    case "example":
      return { label: `Example ${exampleNo}`, block };
    case "trap":
      return { label: "Trap", trap: true, block };
    case "tip":
      return { label: "Tip", block };
    case "mnemonic":
      return { label: "Mnemonic", block };
    case "prose": {
      const md = block.md.trim();
      if (WHY_LABEL.test(md))
        return { label: "Why", block: { ...block, md: strip(md, WHY_LABEL) } };
      if (PLAIN_LABEL.test(md))
        return {
          label: "Plain English",
          block: { ...block, md: strip(md, PLAIN_LABEL) },
        };
      return { label: "", block };
    }
    default:
      return { label: "", block };
  }
}

/**
 * Does this block carry on the sentence of the block before it? A list that
 * follows a lead-in ending in a colon does ("...if you know that any person
 * (not only your client):" then "1. intends to engage, ..."), and so does
 * plain prose that follows a list and opens in lower case ("in criminal or
 * fraudulent conduct ..."). The book writes them as separate paragraphs, so
 * they arrive as separate blocks, and each block's 32px gap broke one
 * sentence into three far-apart pieces (F2-24 in the October audit). Such a
 * block sits 8px under the one before it instead. Exported for its test.
 */
export function continuesSentence(prev: Block | undefined, block: Block): boolean {
  if (!prev) return false;
  const before = prev.md.trim();
  const here = block.md.trim();
  if (block.kind === "list" && (prev.kind === "prose" || prev.kind === "list"))
    return before.endsWith(":");
  if (block.kind === "prose" && prev.kind === "list") return /^[a-z]/.test(here);
  return false;
}

/**
 * A screen's blocks in order, worked examples numbered as they come.
 *
 * With `margins`, each block becomes a row of the editorial grid: a mono label
 * in the left column and the block in the right. Below the grid's breakpoint
 * the label folds inline above its block, which is why the label carries the
 * words stripped out of the prose rather than dropping them.
 */
export function Blocks({
  blocks,
  margins = false,
  ruleLinks,
  tappableRows = false,
}: {
  blocks: Block[];
  margins?: boolean;
  /**
   * A table followed by a ROW EXAMPLES list opens each row's example under
   * the row (Stage 7 part 2). The section page alone passes it; the PDFs,
   * the chapter opener and the chapter close print the table and the list
   * as the book wrote them.
   */
  tappableRows?: boolean;
} & Links) {
  let examples = 0;
  return (
    <>
      {blocks.map((block, i) => {
        if (block.kind === "example") examples++;
        // The list after a paired table is printed with the table (below).
        if (tappableRows && i > 0 && pairsWithExamples(blocks[i - 1], block)) return null;
        const next = blocks[i + 1];
        const view =
          tappableRows && pairsWithExamples(block, next) ? (
            <TableWithExamples table={block} list={next} ruleLinks={ruleLinks} />
          ) : null;
        if (!margins)
          return view ? (
            <div key={i}>{view}</div>
          ) : (
            <BlockView key={i} block={block} exampleNo={examples} ruleLinks={ruleLinks} />
          );
        const m = margined(block, examples);
        // Never on a labelled block: a margin label starts a new thing.
        const tight = !m.label && continuesSentence(blocks[i - 1], block);
        return (
          <div className={tight ? "blk blk-tight" : "blk"} key={i}>
            <p className={m.trap ? "mlabel mlabel-trap" : "mlabel"}>{m.label}</p>
            <div className="bcol">
              {view ?? (
                <BlockView block={m.block} exampleNo={examples} ruleLinks={ruleLinks} screen />
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}
