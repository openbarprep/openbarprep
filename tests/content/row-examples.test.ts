/**
 * Row examples (Stage 7 part 2): the ROW EXAMPLES lists after the three
 * side-by-side tables, read the way the content check and the renderer read
 * them. Every bullet must match exactly one row by the row's first cell,
 * every row must have exactly one bullet, and anything else must fail the
 * content check loudly.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getChapter, getScreen } from "@/lib/content/loaders";
import {
  isRowExamples,
  matchRowExamples,
  parseRowExamples,
  rowExampleIssues,
  tableFirstCells,
} from "@/lib/content/row-examples";
import { chapterToScreens, type Block } from "@/lib/content/sections";
import { rowExampleErrors, validateCourse } from "@/lib/content/validate";

const screen = (no: number, id: string) => getScreen("mpre", no, id)!.screen;

/** The table on a screen and the ROW EXAMPLES block right after it. */
function pair(no: number, id: string) {
  const blocks = screen(no, id).blocks;
  const t = blocks.findIndex((b) => b.kind === "table");
  return { table: blocks[t], list: blocks[t + 1] };
}

const TABLE = ["| Rule | What |", "|---|---|", "| 1.1 | one |", "| 2.2 | two |"].join("\n");
const LIST = (lines: string[]) => ["**ROW EXAMPLES.** One case per row.", ...lines].join("\n");

describe("matching a list to its table", () => {
  it("pairs each row with the bullet that opens with its first cell", () => {
    const r = matchRowExamples(TABLE, LIST(["- **2.2:** Second.", "- **1.1:** First."]));
    expect(r.errors).toEqual([]);
    expect(r.examples).toEqual(["First.", "Second."]);
  });

  it("fails a bullet that matches no row, and the row left without one", () => {
    const r = matchRowExamples(TABLE, LIST(["- **1.1:** First.", "- **2.3:** Typo."]));
    expect(r.errors).toEqual([
      'the example for "2.3" matches no row of the table',
      'the table row "2.2" has no example',
    ]);
  });

  it("fails a row with two bullets, and a line that is not a bullet", () => {
    const r = matchRowExamples(
      TABLE,
      LIST(["- **1.1:** First.", "- **1.1:** Again.", "- **2.2:** Second.", "A stray sentence."]),
    );
    expect(r.errors).toContain('the table row "1.1" has 2 examples');
    expect(r.errors).toContain('a ROW EXAMPLES line is not a "- **row:** example" bullet: A stray sentence.');
  });

  it("needs the exact first-cell text, not a near miss", () => {
    const r = matchRowExamples(TABLE, LIST(["- **1.1 :** First.", "- **2.2:** Second."]));
    expect(r.errors).toContain('the table row "1.1" has no example');
  });

  it("fails a list that does not sit right after a table, or a label inside another block", () => {
    const prose: Block = { kind: "prose", md: "Some prose." };
    const list: Block = { kind: "prose", md: LIST(["- **1.1:** First."]) };
    expect(rowExampleIssues([prose, list])).toEqual([
      "a **ROW EXAMPLES.** list must sit directly after a table",
    ]);
    const buried: Block = { kind: "tip", md: "**TIP.** Read it.\n**ROW EXAMPLES.** no" };
    expect(rowExampleIssues([buried])).toEqual([
      "**ROW EXAMPLES.** must open its own paragraph, directly after a table",
    ]);
  });
});

describe("the three lists in the book", () => {
  it("are the only ROW EXAMPLES lists, one after each side-by-side table", () => {
    const found: string[] = [];
    for (let no = 1; no <= 24; no++)
      for (const s of getChapter("mpre", no)!.screens)
        s.blocks.forEach((b, i) => {
          if (isRowExamples(b.md)) {
            expect(s.blocks[i - 1].kind).toBe("table");
            found.push(s.id);
          }
        });
    expect(found).toEqual(["5.1.4", "7.3.3", "8.3.1"]);
  });

  for (const [no, id, rows] of [[7, "7.3.3", 14], [5, "5.1.4", 12], [8, "8.3.1", 26]] as const) {
    it(`${id}: every bullet matches exactly one row and every row has exactly one bullet (${rows})`, () => {
      const { table, list } = pair(no, id);
      const cells = tableFirstCells(table.md);
      const { items, stray } = parseRowExamples(list.md);
      expect(cells).toHaveLength(rows);
      expect(items).toHaveLength(rows);
      expect(stray).toEqual([]);
      for (const item of items) expect(cells.filter((c) => c === item.key)).toHaveLength(1);
      for (const cell of cells) expect(items.filter((i) => i.key === cell)).toHaveLength(1);
      // in the table's own order, as the label says
      expect(items.map((i) => i.key)).toEqual(cells);
      const r = matchRowExamples(table.md, list.md);
      expect(r.errors).toEqual([]);
      expect(r.examples.every((e) => typeof e === "string" && e.length > 40)).toBe(true);
    });

    it(`${id}: the examples are one sentence each, plain, with no em dash and no raw HTML`, () => {
      const { list } = pair(no, id);
      for (const { md } of parseRowExamples(list.md).items) {
        expect(md).not.toMatch(/[—<>]/);
        // one sentence: a single full stop, at the end ("$50,000" and "$100" carry none)
        expect(md.endsWith(".")).toBe(true);
        expect(md.slice(0, -1)).not.toMatch(/\.\s/);
      }
    });
  }
});

describe("the content check", () => {
  const md = readFileSync(join(process.cwd(), "courses", "mpre", "chapters", "09-ch07.md"), "utf8");

  it("passes the book as it stands", () => {
    expect(rowExampleErrors("09-ch07.md", chapterToScreens(md, 7))).toEqual([]);
    expect(validateCourse("mpre").errors).toEqual([]);
  });

  it("fails loudly on a bullet that matches no row", () => {
    const broken = md.replace("- **4.4(b):** ", "- **4.4(c):** ");
    expect(broken).not.toBe(md);
    expect(rowExampleErrors("09-ch07.md", chapterToScreens(broken, 7))).toEqual([
      '09-ch07.md 7.3.3: the example for "4.4(c)" matches no row of the table',
      '09-ch07.md 7.3.3: the table row "4.4(b)" has no example',
    ]);
  });

  it("is part of validateCourse", () => {
    const src = readFileSync(join(process.cwd(), "src", "lib", "content", "validate.ts"), "utf8");
    expect(src).toContain("errors.push(...rowExampleErrors(f, ch));");
  });
});
