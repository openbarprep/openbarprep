/**
 * Row examples: one short case for each row of a side-by-side table (Stage 7
 * part 2).
 *
 * The book writes them as a labelled bullet list directly after the table:
 *
 *   **ROW EXAMPLES.** One short case for each row of the table, in the same order.
 *   - **1.6(b)(6):** A court orders a lawyer to hand over ...
 *   - **3.3(a)(2):** A lawyer briefing a case ...
 *
 * Each bullet opens with its row's first cell, word for word, in bold, then a
 * colon. That is how a bullet finds its row: by the exact text, not by its
 * place in the list, so a reordered table or list cannot pin an example on
 * the wrong row. The label is all capitals and ends in a full stop, like the
 * book's other run-in labels (**TIP.**, **TRAP.**); it is not "Worked
 * example", which the chapter parser treats as a numbered worked example.
 *
 * On a reading screen the table's first cells become buttons that open each
 * example under its row (`RowExamples.tsx`). Everywhere else (the PDFs, a
 * screen before its script has run) the list prints as the plain list it is.
 *
 * Plain functions, no React, so the content check (`validate.ts`), the
 * renderer and the tests all read the list the same way.
 */

import type { Block } from "./sections";

/** The run-in label that opens a row-examples list. */
export const ROW_EXAMPLES_LABEL = "**ROW EXAMPLES.**";

/** One bullet: the row's first cell (`key`) and the example after it (`md`). */
export type RowExample = { key: string; md: string };

/** `- **<first cell>:** <example>` */
const ITEM = /^- \*\*(.+?):\*\* (\S.*)$/;

/** True for a block that is a row-examples list. */
export function isRowExamples(md: string): boolean {
  return md.trimStart().startsWith(ROW_EXAMPLES_LABEL);
}

/**
 * The bullets of a row-examples list, in order. `stray` holds every other
 * non-empty line after the label line, which the content check reports: an
 * example the code cannot read is an example no reader would see.
 */
export function parseRowExamples(md: string): { items: RowExample[]; stray: string[] } {
  const lines = md.trim().split("\n").slice(1);
  const items: RowExample[] = [];
  const stray: string[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const m = ITEM.exec(line.trim());
    if (m) items.push({ key: m[1], md: m[2].trim() });
    else stray.push(line.trim());
  }
  return { items, stray };
}

/** The cells of one markdown table line, split on pipes that are not escaped. */
function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());
}

/** The first cell of every body row of a markdown table, in order. */
export function tableFirstCells(tableMd: string): string[] {
  const lines = tableMd.split("\n").filter((l) => l.trim().startsWith("|"));
  // Line 0 is the header row and line 1 the `|---|` divider.
  return lines.slice(2).map((l) => cells(l)[0] ?? "");
}

/**
 * Pair each row of a table with its example. `examples[i]` is row i's
 * example markdown, or null. `errors` says, in plain words, every way the
 * list and the table disagree; an empty list means every row has exactly one
 * example and every bullet belongs to exactly one row.
 */
export function matchRowExamples(
  tableMd: string,
  examplesMd: string,
): { examples: (string | null)[]; errors: string[] } {
  const rows = tableFirstCells(tableMd);
  const { items, stray } = parseRowExamples(examplesMd);
  const errors: string[] = [];
  for (const line of stray) errors.push(`a ROW EXAMPLES line is not a "- **row:** example" bullet: ${line}`);
  rows.forEach((row, i) => {
    if (rows.indexOf(row) !== i) errors.push(`two table rows share the first cell "${row}"`);
  });
  for (const item of items) {
    const hits = rows.filter((row) => row === item.key).length;
    if (hits === 0) errors.push(`the example for "${item.key}" matches no row of the table`);
  }
  const examples = rows.map((row) => {
    const mine = items.filter((item) => item.key === row);
    if (mine.length === 0) errors.push(`the table row "${row}" has no example`);
    if (mine.length > 1) errors.push(`the table row "${row}" has ${mine.length} examples`);
    return mine.length === 1 ? mine[0].md : null;
  });
  return { examples, errors };
}

/**
 * The short text of a screen, with the full notes' row examples put back
 * after the table they belong to.
 *
 * The short chapters leave these lists out, because in print they are a page
 * of extra examples. On the site they cost a reader nothing: each one stays
 * closed under its row until it is tapped. So the site's short view borrows
 * the list from the full screen, wherever every row still finds its example
 * by its exact first cell; a list that no longer fits is left out rather than
 * pinned on the wrong row. The PDF reads the short file itself and prints none.
 */
export function withRowExamples(short: Block[], full: Block[]): Block[] {
  const lists = full.filter((b, i) => isRowExamples(b.md) && full[i - 1]?.kind === "table");
  if (!lists.length || short.some((b) => isRowExamples(b.md))) return short;
  return short.flatMap((block) => {
    if (block.kind !== "table") return [block];
    const list = lists.find((l) => matchRowExamples(block.md, l.md).errors.length === 0);
    return list ? [block, list] : [block];
  });
}

/**
 * Every row-examples problem on one screen: a list that does not sit
 * directly after a table, a label buried inside another block, and every
 * mismatch between a list and its table.
 */
export function rowExampleIssues(blocks: Block[]): string[] {
  const out: string[] = [];
  blocks.forEach((block, i) => {
    if (!isRowExamples(block.md)) {
      if (block.md.includes(ROW_EXAMPLES_LABEL))
        out.push(`${ROW_EXAMPLES_LABEL} must open its own paragraph, directly after a table`);
      return;
    }
    const table = blocks[i - 1];
    if (!table || table.kind !== "table") {
      out.push(`a ${ROW_EXAMPLES_LABEL} list must sit directly after a table`);
      return;
    }
    out.push(...matchRowExamples(table.md, block.md).errors);
  });
  return out;
}
