import { describe, it, expect, beforeEach } from "vitest";
import {
  getChapterList,
  getChapter,
  getScreen,
  getChecklist,
  getNeighbours,
  countQuestions,
  getQuestionsByTier,
  getProductMd,
  clearContentCache,
} from "@/lib/content/loaders";

beforeEach(() => clearContentCache());

describe("getChapterList", () => {
  const list = getChapterList("mpre");

  it("returns the 24 chapters in number order with topic and band", () => {
    expect(list).toHaveLength(24);
    expect(list.map((c) => c.no)).toEqual(
      Array.from({ length: 24 }, (_, i) => i + 1),
    );
    const seven = list.find((c) => c.no === 7)!;
    expect(seven.title).toBe("Confidentiality: the duty and its exceptions");
    expect(seven.subtitle).toBe(
      "The duty, the permission slips, the point of no return",
    );
    expect(seven.topic).toBe("Client Confidentiality");
    expect(seven.band).toBe("6-12%");
  });

  it("counts section screens (not the checklist) and chapter-end questions only", () => {
    const seven = list.find((c) => c.no === 7)!;
    expect(seven.screenCount).toBe(7);
    // Chapter-end only — the ten written for the chapter, not the 55 that
    // land here once the bank and sims tiers are counted in too. Those two
    // tiers are practice material for phase 3, reached through
    // `getQuestionsByTier` instead.
    expect(seven.questionCount).toBe(10);
    expect(list.reduce((n, c) => n + c.questionCount, 0)).toBe(240);
    expect(list.every((c) => c.questionCount === 10)).toBe(true);
    expect(list.every((c) => c.screenCount > 0)).toBe(true);
  });

  it("is memoised: the same array instance comes back", () => {
    expect(getChapterList("mpre")).toBe(getChapterList("mpre"));
    clearContentCache();
    expect(getChapterList("mpre")).not.toBe(list);
  });

  it("is empty for a course that does not exist", () => {
    expect(getChapterList("nope")).toEqual([]);
  });
});

describe("getChapter", () => {
  it("returns the parsed chapter plus its file name", () => {
    const ch = getChapter("mpre", 7)!;
    expect(ch.file).toBe("09-ch07.md");
    expect(ch.no).toBe(7);
    expect(ch.screens.map((s) => s.id)).toEqual([
      "7.1",
      "7.2.1",
      "7.2.2",
      "7.2.3",
      "7.3.1",
      "7.3.2",
      "7.3.3",
      "7.checklist",
    ]);
    expect(Array.isArray(ch.lead)).toBe(true);
  });

  it("returns null for a chapter or course that is not there", () => {
    expect(getChapter("mpre", 99)).toBeNull();
    expect(getChapter("nope", 7)).toBeNull();
  });
});

describe("getScreen", () => {
  it("numbers a section among the section screens only", () => {
    const got = getScreen("mpre", 7, "7.2.1")!;
    expect(got.index).toBe(2);
    expect(got.total).toBe(7);
    expect(got.screen.title).toBe(
      "Certain death or substantial bodily harm (Rule 1.6(b)(1))",
    );
    expect(got.screen.kind).toBe("section");
  });

  it("puts the first and last sections at 1 and 7", () => {
    expect(getScreen("mpre", 7, "7.1")!.index).toBe(1);
    expect(getScreen("mpre", 7, "7.3.3")!.index).toBe(7);
  });

  it("returns null for the checklist and for an unknown id", () => {
    expect(getScreen("mpre", 7, "7.checklist")).toBeNull();
    expect(getScreen("mpre", 7, "7.9")).toBeNull();
    expect(getScreen("mpre", 99, "99.1")).toBeNull();
  });
});

describe("getChecklist", () => {
  it("reads the night-before checklist items", () => {
    const c = getChecklist("mpre", 7)!;
    expect(c.title).toBe("Night-before checklist");
    expect(c.items).toHaveLength(6);
    expect(c.items[0]).toBe(
      "Confidentiality under Rule 1.6 is broader than privilege and outlasts the representation, even after the client's or lawyer's death.",
    );
    expect(c.items.every((i) => !i.startsWith("- "))).toBe(true);
  });

  it("keeps the blocks around the list so the close can print them", () => {
    const c = getChecklist("mpre", 7)!;
    expect(c.before).toHaveLength(1);
    expect(c.before[0].kind).toBe("prose");
    expect(c.before[0].md.startsWith("Six points")).toBe(true);
    expect(c.before.some((b) => b.kind === "list")).toBe(false);
    expect(c.after.some((b) => b.kind === "list")).toBe(false);
  });

  it("keeps chapter 17's Quick Grid table, which is not a list item", () => {
    const c = getChecklist("mpre", 17)!;
    expect([...c.before, ...c.after].some((b) => b.kind === "table")).toBe(true);
  });

  it("returns null when the chapter is not there", () => {
    expect(getChecklist("mpre", 99)).toBeNull();
  });
});

describe("getNeighbours", () => {
  it("walks section to section", () => {
    const n = getNeighbours("mpre", 7, "7.2.1");
    expect(n.prev).toEqual({
      href: "/mpre/chapters/7/7.1",
      title: "The Duty — Broad and Lasting (Rule 1.6)",
    });
    expect(n.next).toEqual({
      href: "/mpre/chapters/7/7.2.2",
      title:
        "Crime or fraud using the lawyer's services — prevent and rectify (Rule 1.6(b)(2)–(b)(3))",
    });
  });

  it("sends the last section to the chapter close", () => {
    // 7.3.3 is the may-or-must table added in Stage 7 part 1; it sits
    // between the old last section and the close.
    expect(getNeighbours("mpre", 7, "7.3.2").next).toEqual({
      href: "/mpre/chapters/7/7.3.3",
      title: "May or must? Disclosing and acting, side by side",
    });
    expect(getNeighbours("mpre", 7, "7.3.3").next).toEqual({
      href: "/mpre/chapters/7/close",
      title: "Night-before checklist",
    });
  });

  it("sends the first section back to the chapter landing", () => {
    expect(getNeighbours("mpre", 7, "7.1").prev).toEqual({
      href: "/mpre/chapters/7",
      title: "Confidentiality: the duty and its exceptions",
    });
  });

  it("has neither neighbour for an id that is not in the chapter", () => {
    expect(getNeighbours("mpre", 7, "7.9")).toEqual({ prev: null, next: null });
  });
});

describe("countQuestions", () => {
  it("counts the chapter-end questions that land on the screen itself", () => {
    expect(countQuestions("mpre", 7, "7.1")).toBe(2);
    expect(countQuestions("mpre", 7, "7.2.2")).toBe(1);
    expect(countQuestions("mpre", 7, "7.3.2")).toBe(1);
  });

  it("never counts a child a second time under its parent", () => {
    // `7.2` is not a screen of chapter 7 at all — its three H3s are — so the
    // parent holds nothing of its own and the seven screens hold everything.
    expect(countQuestions("mpre", 7, "7.2")).toBe(0);
    const ids = ["7.1", "7.2.1", "7.2.2", "7.2.3", "7.3.1", "7.3.2", "7.3.3"];
    const summed = ids.reduce((n, id) => n + countQuestions("mpre", 7, id), 0);
    expect(summed).toBe(10);
  });

  it("is zero where nothing points at the section", () => {
    expect(countQuestions("mpre", 7, "7.9")).toBe(0);
    expect(countQuestions("mpre", 99, "99.1")).toBe(0);
  });
});

describe("getQuestionsByTier", () => {
  it("returns every question of the tier, whole and in file order, for phase 3", () => {
    expect(getQuestionsByTier("mpre", "chapter-end").length).toBe(240);
    expect(getQuestionsByTier("mpre", "bank").length).toBe(602);
    expect(getQuestionsByTier("mpre", "sims").length).toBe(240);
  });

  it("is empty for a course that does not exist", () => {
    expect(getQuestionsByTier("nope", "bank")).toEqual([]);
  });
});

describe("getProductMd", () => {
  it("slices the editor's letter out of the front matter", () => {
    const md = getProductMd("mpre", "letter");
    expect(md.startsWith("This is a free MPRE course.")).toBe(true);
    expect(md).toContain("— The editor, Open Bar Prep");
    expect(md).toContain("The course is free and will stay free.");
    expect(md).not.toContain("How to use this course");
    expect(md).not.toMatch(/^#/m);
  });

  it("slices how-to-use out of the front matter", () => {
    const md = getProductMd("mpre", "how-to-use");
    expect(md.startsWith("Eight questions come up before anyone starts.")).toBe(
      true,
    );
    expect(md).toContain("**Do I read the whole book first?**");
    expect(md).not.toContain("A letter from the editor");
  });

  it("returns the whole about file without its heading", () => {
    const md = getProductMd("mpre", "about");
    expect(md.startsWith("Open Bar Prep publishes one free course")).toBe(
      true,
    );
    expect(md).not.toContain("# About Open Bar Prep");
    // One course, and no promise of others.
    expect(md).not.toMatch(/more courses|first of them/i);
  });

  it("is empty for a course with no products", () => {
    expect(getProductMd("nope", "about")).toBe("");
  });
});
