import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { editionErrors, validateCourse } from "@/lib/content/validate";

describe("validateCourse(mpre)", () => {
  const r = validateCourse("mpre");

  it("is clean", () => {
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("counts what shipped", () => {
    expect(r.counts.chapters).toBe(24);
    expect(r.counts.questions).toBe(1082);
    expect(r.counts.cards).toBe(342);
    expect(r.counts.pdfs).toBe(10);
    expect(r.counts.screens).toBeGreaterThan(0);
  });
});

describe("validateCourse catches real defects (negative fixture)", () => {
  it("reports a missing section, a missing why_wrong, a duplicate id, an unreadable YAML file, a bad chapter pointer, a bad card section, a duplicate card id, and a band that disagrees with the chapter opener — and is not ok", () => {
    const root = mkdtempSync(join(tmpdir(), "obr-validate-courses-"));

    try {
      const courseDir = join(root, "bad");
      mkdirSync(courseDir, { recursive: true });

      // Manifest: id changed to "bad", subjects cover only chapter 1, and the
      // band disagrees with chapter 1's opener (which says 6-12%).
      writeFileSync(
        join(courseDir, "manifest.yaml"),
        `id: bad
name: The MPRE, Complete
house: Open Bar Prep
edition: First edition, 2026
subjects:
  - { name: Regulation of the legal profession, band: 9–13%, chapters: [1] }
plans: [7-day, 14-day, 1-month, self-paced]
features:
  audio: false
  locales: [en]
`,
      );

      // One real chapter file (chapter 1), copied as-is so it parses to real screens.
      const chaptersDir = join(courseDir, "chapters");
      mkdirSync(chaptersDir, { recursive: true });
      copyFileSync(
        join(process.cwd(), "courses", "mpre", "chapters", "03-ch01.md"),
        join(chaptersDir, "01-ch01.md"),
      );

      // questions/chapter-end: three minimal hand-written questions (bad section,
      // missing why_wrong, duplicate id) + one with an unreadable chapter pointer.
      const chapterEndDir = join(courseDir, "questions", "chapter-end");
      mkdirSync(chapterEndDir, { recursive: true });
      writeFileSync(
        join(chapterEndDir, "01-ch01.yaml"),
        `questions:
  - id: bad-dup
    chapter: "01-ch01.md"
    section: "1.99"
    options:
      A: "stem"
      B: "stem"
      C: "stem"
      D: "stem"
    answer: A
    why_right: "why"
    why_wrong:
      B: "why"
      C: "why"
      D: "why"
  - id: bad-e02
    chapter: "01-ch01.md"
    section: "1.1"
    options:
      A: "stem"
      B: "stem"
      C: "stem"
      D: "stem"
    answer: A
    why_right: "why"
    why_wrong:
      B: "why"
      C: "why"
  - id: bad-dup
    chapter: "01-ch01.md"
    section: "1.1"
    options:
      A: "stem"
      B: "stem"
      C: "stem"
      D: "stem"
    answer: A
    why_right: "why"
    why_wrong:
      B: "why"
      C: "why"
      D: "why"
  - id: bad-nochapter
    chapter: "nope"
    section: "1.1"
    options:
      A: "stem"
      B: "stem"
      C: "stem"
      D: "stem"
    answer: A
    why_right: "why"
    why_wrong:
      B: "why"
      C: "why"
      D: "why"
`,
      );
      // Deliberately broken YAML — an unterminated flow sequence.
      writeFileSync(join(chapterEndDir, "broken.yaml"), "questions: [\n");

      // questions/bank and questions/sims exist but are empty.
      mkdirSync(join(courseDir, "questions", "bank"), { recursive: true });
      mkdirSync(join(courseDir, "questions", "sims"), { recursive: true });

      // cards: one card pointing at a missing section, and a repeated id.
      const cardsDir = join(courseDir, "cards");
      mkdirSync(cardsDir, { recursive: true });
      writeFileSync(
        join(cardsDir, "01-ch01.yaml"),
        `cards:
  - id: bad-k01
    chapter: "01-ch01.md"
    section: "1.99"
    front: "stem"
    back: "why"
  - id: bad-k02
    chapter: "01-ch01.md"
    section: "1.1"
    front: "stem"
    back: "why"
  - id: bad-k02
    chapter: "01-ch01.md"
    section: "1.1"
    front: "stem"
    back: "why"
`,
      );

      // files/: 10 empty PDFs so the PDF count doesn't add unrelated noise.
      const filesDir = join(courseDir, "files");
      mkdirSync(filesDir, { recursive: true });
      for (let i = 1; i <= 10; i++) writeFileSync(join(filesDir, `${i}.pdf`), "");

      const r = validateCourse("bad", root);

      expect(r.ok).toBe(false);
      expect(r.errors.some((e) => e.includes("missing section 1.99") && e.includes("bad-dup"))).toBe(true);
      expect(r.errors.some((e) => e.includes("no why_wrong") && e.includes("bad-e02"))).toBe(true);
      expect(r.errors.some((e) => e.includes("duplicate id") && e.includes("bad-dup"))).toBe(true);
      expect(r.errors.some((e) => e.includes("unreadable YAML") && e.includes("broken.yaml"))).toBe(true);
      expect(r.errors.some((e) => e.includes("no readable chapter") && e.includes("bad-nochapter"))).toBe(true);
      expect(r.errors.some((e) => e.includes("missing section 1.99") && e.includes("bad-k01"))).toBe(true);
      expect(r.errors.some((e) => e.includes("duplicate card id") && e.includes("bad-k02"))).toBe(true);
      expect(r.errors.some((e) => e.includes("band mismatch") && e.includes("chapter 1"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("the edition is written once, in the manifest", () => {
  it("refuses a page of prose that names another edition, and no other line", () => {
    const dir = mkdtempSync(join(tmpdir(), "obr-edition-"));
    try {
      writeFileSync(join(dir, "about.md"), "One free course, in its first edition, 2026.\n");
      writeFileSync(join(dir, "letter.md"), "First edition, 2027. This edition is free.\n");
      expect(editionErrors("First edition, 2027", dir)).toEqual([
        'products/about.md: says "first edition, 2026", the manifest says "First edition, 2027"',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
