/**
 * The corrections list, over an array.
 *
 * `listCorrections` is one `select` and an `order by`; what is worth pinning
 * is what the page does with the rows once they are back — newest first,
 * gathered under the file each one corrects — and that is pure, so it is
 * tested here with no database anywhere near it.
 */

import { describe, it, expect } from "vitest";
import {
  correctionDate,
  groupCorrections,
  sortCorrections,
  type Correction,
} from "@/lib/study/corrections";

function row(p: Partial<Correction> & { id: string }): Correction {
  return {
    file: "01-BOOK.pdf",
    location: "Chapter 6, section 6.2",
    text: "The rule number was 1.6, not 1.16.",
    publishedAt: "2026-09-16",
    ...p,
  };
}

const ROWS: Correction[] = [
  row({ id: "a", publishedAt: "2026-08-01", file: "01-BOOK.pdf", location: "Ch 2" }),
  row({ id: "b", publishedAt: "2026-09-16", file: "06-ONE-SHEET.pdf", location: "Ch 9" }),
  row({ id: "c", publishedAt: "2026-09-16", file: "01-BOOK.pdf", location: "Ch 1" }),
  row({ id: "d", publishedAt: "2026-09-02", file: "01-BOOK.pdf", location: "Ch 4" }),
];

describe("sortCorrections", () => {
  it("puts the newest first", () => {
    expect(sortCorrections(ROWS).map((r) => r.publishedAt)).toEqual([
      "2026-09-16",
      "2026-09-16",
      "2026-09-02",
      "2026-08-01",
    ]);
  });

  it("settles a same-day tie by file and then location, so the order is fixed", () => {
    // Two rows published the same day would otherwise come back in whatever
    // order the database felt like, and the page would reshuffle between two
    // loads for no reason a reader could see.
    expect(sortCorrections(ROWS).slice(0, 2).map((r) => r.id)).toEqual(["c", "b"]);
    expect(sortCorrections([...ROWS].reverse()).map((r) => r.id)).toEqual(
      sortCorrections(ROWS).map((r) => r.id),
    );
  });

  it("leaves the caller's array alone", () => {
    const given = [...ROWS];
    sortCorrections(given);
    expect(given.map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("has nothing to say about an empty list", () => {
    expect(sortCorrections([])).toEqual([]);
  });
});

describe("groupCorrections", () => {
  it("gathers the rows under their file, the newest file first", () => {
    const groups = groupCorrections(ROWS);
    expect(groups.map((g) => g.file)).toEqual(["01-BOOK.pdf", "06-ONE-SHEET.pdf"]);
    expect(groups[0].rows.map((r) => r.id)).toEqual(["c", "d", "a"]);
    expect(groups[1].rows.map((r) => r.id)).toEqual(["b"]);
  });

  it("is empty for no rows", () => {
    expect(groupCorrections([])).toEqual([]);
  });
});

describe("correctionDate", () => {
  it("prints the stored day as a reader writes it", () => {
    expect(correctionDate("2026-09-16")).toBe("16 September 2026");
    expect(correctionDate("2026-01-01")).toBe("1 January 2026");
  });

  it("reads the day in UTC, so a late-in-the-day date does not slip back one", () => {
    expect(correctionDate("2026-12-31")).toBe("31 December 2026");
  });

  it("prints a date it cannot read as it was stored", () => {
    expect(correctionDate("not a date")).toBe("not a date");
  });
});
