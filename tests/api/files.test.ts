import { describe, it, expect } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { courseRoot, setCourseRoot } from "@/lib/content/course";
import { fileSizes, isAllowedFile } from "@/lib/files";

const allowed = ["01-BOOK.pdf", "02-CHAPTER-QUESTIONS.pdf", "10-RULE-INDEX.pdf", "notes.txt"];

describe("isAllowedFile", () => {
  it("accepts a name the folder holds", () => {
    expect(isAllowedFile("01-BOOK.pdf", allowed)).toBe(true);
    expect(isAllowedFile("10-RULE-INDEX.pdf", allowed)).toBe(true);
  });

  it("rejects a traversal", () => {
    expect(isAllowedFile("../x.pdf", allowed)).toBe(false);
    expect(isAllowedFile("../../package.json", allowed)).toBe(false);
    expect(isAllowedFile("..", allowed)).toBe(false);
  });

  it("rejects a name with a path separator", () => {
    expect(isAllowedFile("a/b.pdf", allowed)).toBe(false);
    expect(isAllowedFile("files\\01-BOOK.pdf", allowed)).toBe(false);
    expect(isAllowedFile("/01-BOOK.pdf", allowed)).toBe(false);
  });

  it("rejects an encoded or truncated name", () => {
    expect(isAllowedFile("01-BOOK.pdf%00", allowed)).toBe(false);
    expect(isAllowedFile("01-BOOK.pdf\0", allowed)).toBe(false);
  });

  it("rejects an empty name", () => {
    expect(isAllowedFile("", allowed)).toBe(false);
  });

  it("rejects a file that is not a PDF, even when the folder holds it", () => {
    expect(isAllowedFile("notes.txt", allowed)).toBe(false);
    expect(isAllowedFile("01-BOOK", allowed)).toBe(false);
  });

  it("rejects a name the folder does not hold", () => {
    expect(isAllowedFile("nope.pdf", allowed)).toBe(false);
    expect(isAllowedFile("01-book.pdf", allowed)).toBe(false);
  });
});

describe("fileSizes", () => {
  /** A course folder with whatever `sizes.json` this case is about. */
  function courseWith(sizes: string | null): string {
    const root = mkdtempSync(join(tmpdir(), "obr-sizes-"));
    mkdirSync(join(root, "mpre", "files"), { recursive: true });
    if (sizes !== null)
      writeFileSync(join(root, "mpre", "files", "sizes.json"), sizes);
    return root;
  }

  function read(root: string): Record<string, number> {
    const before = courseRoot();
    try {
      setCourseRoot(root);
      return fileSizes("mpre");
    } finally {
      setCourseRoot(before);
    }
  }

  it("reads the bytes the sync script wrote", () => {
    const root = courseWith('{"01-BOOK.pdf":2249922,"06-ONE-SHEET.pdf":107362}');
    try {
      expect(read(root)).toEqual({
        "01-BOOK.pdf": 2249922,
        "06-ONE-SHEET.pdf": 107362,
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  // The worker has no PDFs on disk and a fresh checkout has no sizes.json:
  // neither is an error, it is a downloads page with no numbers on it.
  it("is empty when the file is not there", () => {
    const root = courseWith(null);
    try {
      expect(read(root)).toEqual({});
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("is empty when the file is not what it should be", () => {
    for (const bad of ["not json", "[1,2]", '{"a.pdf":"big"}', "null"]) {
      const root = courseWith(bad);
      try {
        expect(read(root)).toEqual({});
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  // Read on every row of the downloads page, and the page is rendered per
  // request on the worker: the file is read once per folder, not ten times.
  it("holds the file it read", () => {
    const root = courseWith('{"01-BOOK.pdf":10}');
    try {
      const first = read(root);
      rmSync(join(root, "mpre", "files", "sizes.json"));
      expect(read(root)).toBe(first);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
