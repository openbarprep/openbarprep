import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  chapterToScreens,
  GROUP_LEAD_THIN_WORDS,
  screenWordCount,
  shortGroupTitle,
  type Block,
} from "@/lib/content/sections";

const CHAPTER_DIR = "courses/mpre/chapters";
const md = readFileSync(join(CHAPTER_DIR, "09-ch07.md"), "utf8");

/**
 * Every non-heading, non-rule-line, non-front-matter source line,
 * prefix-stripped. The subtitle line (an italic line right after the H1,
 * before the NCBE line) is front matter too, on the same footing as the H1
 * and the NCBE line: chapterToScreens takes it out of the body, so a check
 * that nothing is dropped must not expect it back.
 */
function contentLines(source: string): string[] {
  const lines = source.split("\n");
  const h1Index = lines.findIndex((l) => l.startsWith("# "));
  let subtitleIndex = -1;
  if (h1Index !== -1) {
    let i = h1Index + 1;
    while (i < lines.length && lines[i].trim() === "") i++;
    const candidate = lines[i]?.trim();
    if (candidate && /^\*[^*]+\*$/.test(candidate) && !candidate.startsWith("*NCBE topic:")) {
      subtitleIndex = i;
    }
  }
  return lines
    .filter(
      (l, i) =>
        l.trim() &&
        !l.startsWith("#") &&
        l.trim() !== "---" &&
        !l.startsWith("*NCBE") &&
        i !== subtitleIndex,
    )
    .map((l) => l.replace(/^> ?/, "").trim())
    .filter(Boolean);
}

describe("chapterToScreens", () => {
  const ch = chapterToScreens(md, 7);

  it("reads the title and band", () => {
    expect(ch.title).toBe("Confidentiality: the duty and its exceptions");
    expect(ch.subtitle).toBe(
      "The duty, the permission slips, the point of no return",
    );
    expect(ch.topic).toBe("Client Confidentiality");
    expect(ch.band).toBe("6-12%");
  });

  it("numbers leaf screens like the book", () => {
    // 09-ch07.md: `## The Permission Slips` (66) is followed directly by
    // `### Certain death…` (68) and `## The Point of No Return` (166) by
    // `### The perjury protocol` (168) — no prose in between, so neither H2
    // earns its own N.k screen.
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
  });

  it("marks the final screen as the checklist", () => {
    const last = ch.screens[ch.screens.length - 1];
    expect(last.kind).toBe("checklist");
    expect(last.title).toBe("Night-before checklist");
    expect(ch.screens.filter((s) => s.kind === "checklist")).toHaveLength(1);
  });

  it("types the callouts in 7.1", () => {
    const kinds = ch.screens[0].blocks.map((b) => b.kind);
    expect(kinds).toContain("rule");
    expect(kinds.filter((k) => k === "example")).toHaveLength(2);
    expect(kinds).toContain("trap");
    expect(kinds).toContain("tip");
    expect(ch.screens[0].blocks.find((b) => b.kind === "rule")?.label).toBe(
      "Rule 1.6 — general duty and authorized disclosures",
    );
  });

  it("keeps a worked example's body inside its example block", () => {
    const first = ch.screens[0].blocks.find((b) => b.kind === "example");
    expect(first?.md).toContain("Tom assigns associate Kim");
  });

  it("has no chapter-level lead", () => {
    expect(ch.lead).toEqual([]);
  });

  it("never drops text: every non-heading source line lands in some block", () => {
    const joined = [...ch.lead, ...ch.screens.flatMap((s) => s.blocks)]
      .map((b) => b.md)
      .join("\n");
    for (const line of contentLines(md)) {
      expect(joined).toContain(line);
    }
  });
});

describe("chapter-level lead", () => {
  it("keeps the epigraph that sits before the first H2", () => {
    const ch8 = chapterToScreens(
      readFileSync(join(CHAPTER_DIR, "10-ch08.md"), "utf8"),
      8,
    );
    expect(ch8.lead).toHaveLength(1);
    expect(ch8.lead[0].kind).toBe("prose");
    expect(ch8.lead[0].md).toContain("Client consent is necessary");

    const ch20 = chapterToScreens(
      readFileSync(join(CHAPTER_DIR, "22-ch20.md"), "utf8"),
      20,
    );
    expect(ch20.lead).toHaveLength(1);
    expect(ch20.lead[0].kind).toBe("rule");
    expect(ch20.lead[0].label).toBe("Start with the owner.");
  });
});

describe("every chapter parses", () => {
  const files = readdirSync(CHAPTER_DIR)
    .filter((f) => f.endsWith(".md"))
    .sort();

  it("has all 24 chapter files", () => {
    expect(files).toHaveLength(24);
  });

  for (const file of files) {
    const no = Number(/ch(\d+)\.md$/.exec(file)?.[1]);
    const source = readFileSync(join(CHAPTER_DIR, file), "utf8");

    describe(`${file} (chapter ${no})`, () => {
      const ch = chapterToScreens(source, no);

      it("reads its front matter", () => {
        expect(ch.no).toBe(no);
        expect(ch.title).not.toBe("");
        expect(ch.topic).not.toBe("");
        expect(ch.band).toMatch(/^\d+-\d+%$/);
      });

      it("yields section screens and exactly one checklist", () => {
        expect(
          ch.screens.filter((s) => s.kind === "section").length,
        ).toBeGreaterThanOrEqual(1);
        expect(ch.screens.filter((s) => s.kind === "checklist")).toHaveLength(1);
        expect(ch.screens[ch.screens.length - 1].kind).toBe("checklist");
      });

      it("gives every screen at least one block and a unique id", () => {
        for (const s of ch.screens) expect(s.blocks.length).toBeGreaterThanOrEqual(1);
        const ids = ch.screens.map((s) => s.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids)
          expect(id).toMatch(new RegExp(`^${no}\\.(checklist|\\d+(\\.\\d+)?)$`));
      });

      it("never drops text", () => {
        const joined = [...ch.lead, ...ch.screens.flatMap((s) => s.blocks)]
          .map((b) => b.md)
          .join("\n");
        for (const line of contentLines(source)) expect(joined).toContain(line);
      });
    });
  }
});

// ---------------------------------------------------------------------------
// Fix round 1
// ---------------------------------------------------------------------------

const ALL_FILES = readdirSync(CHAPTER_DIR)
  .filter((f) => f.endsWith(".md"))
  .sort();

const CORPUS = ALL_FILES.map((file) => {
  const source = readFileSync(join(CHAPTER_DIR, file), "utf8");
  const no = Number(/ch(\d+)\.md$/.exec(file)?.[1]);
  return { file, no, source, ch: chapterToScreens(source, no) };
});

describe("adjacent rule boxes", () => {
  it("splits chapter 10's nine Rule 1.8 boxes into nine rule blocks", () => {
    const ch10 = CORPUS.find((c) => c.file === "12-ch10.md")!.ch;
    const labels = ch10.screens
      .flatMap((s) => s.blocks)
      .filter((b) => b.kind === "rule")
      .map((b) => b.label);
    expect(labels).toEqual([
      "Rule 1.8(a) — Business transactions with clients (Model Rule 1.8(a))",
      "Rule 1.8(b) — Client information (Model Rule 1.8(b))",
      "Rule 1.8(c) — Gifts from clients (Model Rule 1.8(c))",
      "Rule 1.8(d) — Literary and media rights (Model Rule 1.8(d))",
      "Rule 1.8(e) — Financial assistance in litigation (Model Rule 1.8(e))",
      "Rule 1.8(i) — Proprietary interest in litigation (Model Rule 1.8(i))",
      "Rule 1.8(f) — Third-party compensation (Model Rule 1.8(f))",
      "Rule 1.8(g) — Aggregate settlement (Model Rule 1.8(g))",
      "Rule 1.8(j) — Sexual relations with clients (Model Rule 1.8(j))",
    ]);
  });

  it("keeps a rule box with '>' blank lines as one block", () => {
    const ch7 = CORPUS.find((c) => c.file === "09-ch07.md")!.ch;
    const box = ch7.screens
      .flatMap((s) => s.blocks)
      .find((b) => b.label === "Rule 1.6 — general duty and authorized disclosures");
    expect(box?.kind).toBe("rule");
    // first bullet and last bullet of the same box
    expect(box?.md).toContain("**Scope (Rule 1.6(a)):**");
    expect(box?.md).toContain("**Mnemonic — Body, money, lawyer, judge, move:**");
  });
});

describe("worked examples absorb their whole body", () => {
  it("keeps both paragraphs of the 03-ch01.md:60 example in one block", () => {
    const ch1 = CORPUS.find((c) => c.file === "03-ch01.md")!.ch;
    const blocks = ch1.screens.flatMap((s) => s.blocks);
    const ex = blocks.filter(
      (b) => b.kind === "example" && b.md.includes("Ana graduated from law school"),
    );
    expect(ex).toHaveLength(1);
    expect(ex[0].md).toContain("The outcome reverses if Ana omits both incidents");
  });

  it("no prose block directly follows a callout, label-only or inline-label", () => {
    // Rule 2 absorbs the body after any callout paragraph — example, trap,
    // tip or mnemonic — whether its label sits alone on its line or opens the
    // paragraph inline (`**Worked example 1.** Ana's operating account …`).
    // A following `prose` block is a violation unless it opens with `**` (a
    // new callout/title) or a `---` separated the two in the source.
    const ABSORBING = new Set(["example", "trap", "tip", "mnemonic"]);
    const violations: string[] = [];
    for (const { file, source, ch } of CORPUS) {
      const src = source.split("\n").map((l) => l.replace(/^> ?/, "").trim());
      let cursor = 0;
      for (const screen of ch.screens) {
        let prev: { block: Block; end: number } | null = null;
        for (const block of screen.blocks) {
          const lines = block.md.split("\n").map((l) => l.trim()).filter(Boolean);
          const start = src.indexOf(lines[0], cursor);
          const end =
            start === -1 ? -1 : src.indexOf(lines[lines.length - 1], start);
          if (start !== -1 && end !== -1) cursor = end + 1;
          if (
            prev &&
            ABSORBING.has(prev.block.kind) &&
            block.kind === "prose" &&
            !block.md.startsWith("**") &&
            !(start > prev.end && src.slice(prev.end + 1, start).includes("---"))
          ) {
            violations.push(`${file}:${start + 1} ${block.md.slice(0, 60)}`);
          }
          prev = { block, end: end === -1 ? cursor : end };
        }
      }
    }
    console.log(`violations (${violations.length}):\n` + violations.join("\n"));
    expect(violations).toEqual([]);
  });
});

describe("callout label variants", () => {
  const CALLOUT_PREFIX =
    /^\*\*(Worked example|Second worked|Third worked|TIP|TRAP|Mnemonic)/;

  it("files no callout-prefixed paragraph as prose", () => {
    const misfiled: string[] = [];
    for (const { file, ch } of CORPUS)
      for (const s of [...ch.screens.map((x) => x.blocks), ch.lead].flat())
        if (s.kind === "prose" && CALLOUT_PREFIX.test(s.md))
          misfiled.push(`${file}: ${s.md.slice(0, 70)}`);
    if (misfiled.length) console.log(misfiled.join("\n"));
    expect(misfiled).toEqual([]);
  });

  it("reports per-kind block counts", () => {
    const counts: Record<string, number> = {};
    for (const { ch } of CORPUS)
      for (const b of [...ch.screens.map((s) => s.blocks), ch.lead].flat())
        counts[b.kind] = (counts[b.kind] ?? 0) + 1;
    console.log("per-kind block counts:", JSON.stringify(counts));
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });
});

describe("the absorber stops at a rule box", () => {
  it("does not swallow a blockquote that follows a bare example label", () => {
    const src = [
      "# Chapter 99 · Test",
      "",
      "*NCBE topic: Testing (1-2% of the exam)*",
      "",
      "## A section",
      "",
      "**Worked example.**",
      "",
      "> **Rule X — the rule**",
      ">",
      "> Body of the rule.",
      "",
      "## Night-before checklist",
      "",
      "- one",
      "",
    ].join("\n");
    const ch = chapterToScreens(src, 99);
    const blocks = ch.screens[0].blocks;
    expect(blocks.map((b) => b.kind)).toEqual(["example", "rule"]);
    expect(blocks[0].md).toBe("**Worked example.**");
    expect(blocks[1].label).toBe("Rule X — the rule");
  });
});

describe("the absorber also runs after inline-label callouts", () => {
  it("absorbs a continuation paragraph into an inline-label example, then starts a fresh trap block", () => {
    const src = [
      "# Chapter 98 · Test",
      "",
      "*NCBE topic: Testing (1-2% of the exam)*",
      "",
      "## A section",
      "",
      "**Worked example 1.** Ana's account is overdrawn by $400.",
      "",
      "The overdraft alone completes the violation.",
      "",
      "**TRAP.** Watch for the exception the exam plants here.",
      "",
      "## Night-before checklist",
      "",
      "- one",
      "",
    ].join("\n");
    const ch = chapterToScreens(src, 98);
    const blocks = ch.screens[0].blocks;
    expect(blocks.map((b) => b.kind)).toEqual(["example", "trap"]);
    expect(blocks[0].md).toContain("Ana's account is overdrawn by $400.");
    expect(blocks[0].md).toContain("The overdraft alone completes the violation.");
    expect(blocks[1].md).toBe(
      "**TRAP.** Watch for the exception the exam plants here.",
    );
  });
});

describe("a blockquote never absorbs the paragraph after it", () => {
  it("keeps a `> **Mnemonic …**` box and the prose that follows as two blocks", () => {
    const src = [
      "# Chapter 97 · Test",
      "",
      "*NCBE topic: Testing (1-2% of the exam)*",
      "",
      "## A section",
      "",
      "> **Mnemonic — ABC**",
      "",
      "Always be closing, says the prose paragraph that follows the box.",
      "",
      "## Night-before checklist",
      "",
      "- one",
      "",
    ].join("\n");
    const ch = chapterToScreens(src, 97);
    const blocks = ch.screens[0].blocks;
    expect(blocks.map((b) => b.kind)).toEqual(["mnemonic", "prose"]);
  });
});

describe("the kinds the parser can actually produce", () => {
  // BlockKind used to list "heading", which `classify` never returns: headings
  // become screens, not blocks. An absence test, so the list cannot drift back.
  const PRODUCED = ["prose", "rule", "example", "trap", "tip", "mnemonic", "table", "list"];

  it("uses only the declared kinds, across every chapter", () => {
    const seen = new Set<string>();
    for (const f of readdirSync(CHAPTER_DIR).filter((x) => x.endsWith(".md"))) {
      const no = Number(f.match(/ch(\d\d)/)![1]);
      const ch = chapterToScreens(readFileSync(join(CHAPTER_DIR, f), "utf8"), no);
      for (const b of [...ch.lead, ...ch.screens.flatMap((s) => s.blocks)]) seen.add(b.kind);
    }
    expect([...seen].sort()).toEqual([...PRODUCED].sort());
    expect(seen.has("heading")).toBe(false);
  });
});

describe("chapterToScreens groups", () => {
  const ch = chapterToScreens(md, 7);

  it("files chapter 7's screens under its three H2 headings", () => {
    expect(ch.groups).toEqual([
      {
        title: "The Duty — Broad and Lasting (Rule 1.6)",
        screenIds: ["7.1"],
      },
      {
        title: "The Permission Slips (Rule 1.6(b))",
        screenIds: ["7.2.1", "7.2.2", "7.2.3"],
      },
      {
        title: "The Point of No Return — Mandatory Disclosure (Rule 3.3)",
        screenIds: ["7.3.1", "7.3.2", "7.3.3"],
      },
    ]);
  });

  it("leaves the night-before checklist out of the groups", () => {
    const ids = ch.groups.flatMap((g) => g.screenIds);
    expect(ids).toEqual(ch.screens.filter((s) => s.kind === "section").map((s) => s.id));
    expect(ids).not.toContain("7.checklist");
  });

  it("covers every section screen of every chapter exactly once", () => {
    for (const f of readdirSync(CHAPTER_DIR).filter((x) => /^\d\d-ch\d\d\.md$/.test(x))) {
      const no = Number(f.match(/ch(\d\d)/)![1]);
      const c = chapterToScreens(readFileSync(join(CHAPTER_DIR, f), "utf8"), no);
      const ids = c.groups.flatMap((g) => g.screenIds);
      expect(ids, f).toEqual(
        c.screens.filter((s) => s.kind === "section").map((s) => s.id),
      );
    }
  });
});

/**
 * B6 in the pre-beta audit, refined: a group whose own paragraph is short —
 * a scope note, a shared definition — is kept as a real screen (a first pass
 * dropped it, which cost the reader that one paragraph and put its
 * subsections one click further from the chapter landing than every other
 * subsection in the book). `screenWordCount` is what the section page reads
 * to decide whether to pad the screen with its own subsection list; pinned
 * here against real chapters so a rewrite of either file is caught by both.
 */
describe("thin group leads are kept, not dropped", () => {
  it("keeps a group whose only paragraph is a one-line scope note", () => {
    const ch12 = chapterToScreens(
      readFileSync(join(CHAPTER_DIR, "14-ch12.md"), "utf8"),
      12,
    );
    // Kept whole, scope note and all — the shipped fix pads a thin lead with
    // its subsection list rather than dropping it, so the note itself is
    // still on the page a reader who lands here reads.
    const notes: Record<string, string> = {
      "12.1": "Source: common law. This section states tort and contract law, not the Model Rules.",
      "12.2": "Source: common law. This section states tort and partnership law; where a Model Rule bears on it, the rule is cited.",
    };
    for (const [id, note] of Object.entries(notes)) {
      const screen = ch12.screens.find((s) => s.id === id);
      expect(screen, id).toBeTruthy();
      expect(screen!.blocks).toHaveLength(1);
      expect(screen!.blocks[0].md).toContain(note);
      expect(screenWordCount(screen!)).toBeLessThan(GROUP_LEAD_THIN_WORDS);
    }
    // And each is still first in its own group, ahead of the subsections a
    // section page would list under it.
    const g1 = ch12.groups.find((g) => g.screenIds[0] === "12.1")!;
    expect(g1.screenIds).toEqual(["12.1", "12.1.1", "12.1.2"]);
  });

  it("keeps a group whose one paragraph is short but real prose", () => {
    const ch13 = chapterToScreens(
      readFileSync(join(CHAPTER_DIR, "15-ch13.md"), "utf8"),
      13,
    );
    const screen = ch13.screens.find((s) => s.id === "13.2");
    expect(screen).toBeTruthy();
    expect(screenWordCount(screen!)).toBeLessThan(GROUP_LEAD_THIN_WORDS);
    expect(screen!.blocks[0].md).toContain("Tribunal");
  });
});

describe("screenWordCount", () => {
  it("counts words across every block of a screen", () => {
    const ch = chapterToScreens(md, 7);
    const screen = ch.screens[0];
    const byHand = screen.blocks
      .map((b) => b.md.split(/\s+/).filter(Boolean).length)
      .reduce((a, b) => a + b, 0);
    expect(screenWordCount(screen)).toBe(byHand);
  });
});

describe("shortGroupTitle", () => {
  it("drops the trailing rule bracket, nesting and all", () => {
    expect(shortGroupTitle("The Permission Slips (Rule 1.6(b))")).toBe(
      "The Permission Slips",
    );
    expect(
      shortGroupTitle("The Point of No Return — Mandatory Disclosure (Rule 3.3)"),
    ).toBe("The Point of No Return — Mandatory Disclosure");
  });

  it("leaves a title with no trailing bracket alone", () => {
    expect(shortGroupTitle("What the privilege does not reach")).toBe(
      "What the privilege does not reach",
    );
    expect(shortGroupTitle("Rule 1.6 (a) and what follows it")).toBe(
      "Rule 1.6 (a) and what follows it",
    );
  });
});
