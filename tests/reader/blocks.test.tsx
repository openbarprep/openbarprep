import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { chapterToScreens, type Block } from "@/lib/content/sections";
import { BlockView, Blocks, RULE_LABEL_MAX } from "@/components/reader/Blocks";

/** Chapter 7 §7.1, parsed from the real course file. */
function screen71() {
  const md = readFileSync("courses/mpre/chapters/09-ch07.md", "utf8");
  const chapter = chapterToScreens(md, 7);
  const screen = chapter.screens.find((s) => s.id === "7.1");
  if (!screen) throw new Error("chapter 7 §7.1 not found");
  return screen;
}

function only(kind: Block["kind"]): Block {
  const found = screen71().blocks.find((b) => b.kind === kind);
  if (!found) throw new Error(`no ${kind} block in 7.1`);
  return found;
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe("BlockView", () => {
  it("renders a rule box with its label once, above the body", () => {
    const html = renderToStaticMarkup(<BlockView block={only("rule")} />);
    expect(html).toContain('<section class="rule">');
    expect(html).toContain(
      '<p class="label">Rule 1.6 — general duty and authorized disclosures</p>',
    );
    expect(count(html, "general duty and authorized disclosures")).toBe(1);
    // the body still renders; the bullet heading is now the row's lead cell
    expect(html).toContain('<span class="lead">Scope (Rule 1.6(a))</span>');
    expect(html).toContain("A lawyer shall not reveal information relating");
  });

  it("keeps a rule body's first line when it is not the label, only bold-led", () => {
    const block: Block = {
      kind: "rule",
      md: "**L** — another **Lawyer**\n\n**P** — a person with a **Prior or personal relationship**",
      label: "L",
    };
    const html = renderToStaticMarkup(<BlockView block={block} />);
    expect(html).toContain('<section class="rule">');
    expect(html).toContain('<p class="label">L</p>');
    expect(html).toContain("another");
    expect(html).toContain("Lawyer");
  });

  it("still renders the chapter 7 rule label exactly once", () => {
    const html = renderToStaticMarkup(<BlockView block={only("rule")} />);
    expect(count(html, '<p class="label">')).toBe(1);
    expect(
      count(html, "general duty and authorized disclosures"),
    ).toBe(1);
  });

  it("renders a trap with our own label and keeps the instinct bold", () => {
    const html = renderToStaticMarkup(<BlockView block={only("trap")} />);
    expect(html).toContain('<aside class="trap" aria-label="The trap">');
    expect(html).toContain("The trap");
    expect(html).toContain("<strong>The instinct:</strong>");
    // the book's own TRAP label is not printed twice
    expect(html).not.toContain("TRAP.");
  });

  it("renders a tip with the Exam tip label and no TIP label", () => {
    const html = renderToStaticMarkup(<BlockView block={only("tip")} />);
    expect(html).toContain("Exam tip");
    expect(html).not.toContain("TIP.");
    expect(html).toContain("Every Rule 1.6(b) exception is permissive.");
  });

  it("numbers worked examples within a screen", () => {
    const examples = screen71().blocks.filter((b) => b.kind === "example");
    expect(examples.length).toBeGreaterThan(1);
    const html = renderToStaticMarkup(<Blocks blocks={screen71().blocks} />);
    expect(html).toContain("Ex. 1");
    expect(html).toContain("Ex. 2");
    expect(html).not.toContain("Worked example.");
  });

  it("renders a mnemonic word in its own block", () => {
    const block: Block = {
      kind: "mnemonic",
      md: "**Mnemonic — PALS:** the four doors, one letter each.",
      label: "Mnemonic — PALS",
    };
    const html = renderToStaticMarkup(<BlockView block={block} />);
    expect(html).toContain('<section class="mnem">');
    expect(html).toContain("Mnemonic");
    expect(html).toContain("PALS");
    expect(html).toContain("the four doors");
  });

  it("wraps a table so it can scroll sideways", () => {
    const block: Block = {
      kind: "table",
      md: "| A | B |\n|---|---|\n| one | two |\n",
    };
    const html = renderToStaticMarkup(<BlockView block={block} />);
    expect(html).toContain('class="tbl"');
    expect(html).toContain('class="tbl-scroll"');
    expect(html).toContain("<table>");
    expect(html).toContain("one");
    // the "scroll for more" hint only appears once the client effect has
    // measured a real overflow; server-rendered markup has none yet
    expect(html).not.toContain("tbl-hint");
  });

  it("renders a link in the same tab", () => {
    const block: Block = { kind: "prose", md: "See [the rule](/mpre/chapters/7)." };
    const html = renderToStaticMarkup(<BlockView block={block} />);
    expect(html).toContain('href="/mpre/chapters/7"');
    expect(html).not.toContain("target=");
  });
});

describe("rule box rows", () => {
  it("puts a bullet's bold lead in its own mono cell", () => {
    const html = renderToStaticMarkup(<BlockView block={only("rule")} />);
    expect(html).toContain('<ul class="rb-list">');
    expect(html).toContain('<span class="lead">Scope (Rule 1.6(a))</span>');
    // the lead is not printed a second time inside the row body
    expect(count(html, "Scope (Rule 1.6(a))")).toBe(1);
    expect(html).toContain("A lawyer shall not reveal information");
  });

  it("renders a bullet with no bold lead as a row with an empty lead cell", () => {
    const html = renderToStaticMarkup(<BlockView block={only("rule")} />);
    // one grammar: two cells on every row, the lead cell simply empty
    expect(html).toContain('<li><span class="lead"></span>');
    expect(html).not.toContain("rb-plain");
    expect(html).toContain("covers what the client says");
  });

  it("keeps nested sub-bullets as a list inside the row body", () => {
    const html = renderToStaticMarkup(<BlockView block={only("rule")} />);
    expect(html).toContain("Comment [18]");
    expect(count(html, "<ul>")).toBeGreaterThan(0);
  });

  it("keeps a paragraph that is not part of a bullet run", () => {
    const block: Block = {
      kind: "rule",
      md: "**Box**\n\nA lead-in line.\n\n- **Lead:** a row.\n\nA closing line.",
      label: "Box",
    };
    const html = renderToStaticMarkup(<BlockView block={block} />);
    expect(html).toContain("<p>A lead-in line.</p>");
    expect(html).toContain('<span class="lead">Lead</span>');
    expect(html).toContain("<p>A closing line.</p>");
  });
});

describe("margin labels", () => {
  it("labels a Plain English block and drops the run-in from the prose", () => {
    const block: Block = {
      kind: "prose",
      md: "**Plain English.** A lawyer may not reveal information unless:",
    };
    const html = renderToStaticMarkup(<Blocks blocks={[block]} margins />);
    expect(html).toContain('<p class="mlabel">Plain English</p>');
    expect(html).toContain("<p>A lawyer may not reveal information unless:</p>");
    expect(html).not.toContain("<strong>Plain English.</strong>");
  });

  it("labels the other kinds and leaves plain prose unlabelled", () => {
    const html = renderToStaticMarkup(
      <Blocks blocks={screen71().blocks} margins />,
    );
    expect(html).toContain('<p class="mlabel">Why</p>');
    expect(html).toContain('<p class="mlabel">Rule</p>');
    expect(html).toContain('<p class="mlabel">Example 1</p>');
    expect(html).toContain('<p class="mlabel">Example 2</p>');
    expect(html).toContain('<p class="mlabel mlabel-trap">Trap</p>');
    expect(html).toContain('<p class="mlabel">Tip</p>');
    expect(html).toContain('<p class="mlabel"></p>');
  });

  // TRAP over THE TRAP, TIP over EXAM TIP (December audit, report 07, item 15).
  it("names a trap and a tip once: the margin's word, not the box's too", () => {
    const html = renderToStaticMarkup(<Blocks blocks={screen71().blocks} margins />);
    expect(html).not.toContain(">The trap</p>");
    expect(html).not.toContain(">Exam tip</p>");
    // A screen reader still hears what the box is.
    expect(html).toContain('<aside class="trap" aria-label="The trap">');
    expect(html).toContain('<aside class="tip" aria-label="Exam tip">');
  });

  it("keeps the box's own label where there is no margin to say it", () => {
    const html = renderToStaticMarkup(<Blocks blocks={screen71().blocks} />);
    expect(html).toContain('<p class="label label-trap">The trap</p>');
    expect(html).toContain('<p class="label">Exam tip</p>');
  });

  it("prints no margin column at all without the flag", () => {
    const html = renderToStaticMarkup(<Blocks blocks={screen71().blocks} />);
    expect(html).not.toContain("mlabel");
    expect(html).not.toContain('class="blk"');
  });
});

/* ── a rule set in small capitals ───────────────────────────────────────── */

describe("a rule box whose first line is the whole rule", () => {
  const box = (line: string): Block => ({ kind: "rule", md: `**${line}**\n\n- A row.`, label: line });
  const draw = (block: Block) => renderToStaticMarkup(<Blocks blocks={[block]} margins />);

  it("prints a line of up to 60 letters as the label", () => {
    const line = "x".repeat(RULE_LABEL_MAX);
    const html = draw(box(line));
    expect(html).toContain(`<p class="label">${line}</p>`);
    expect(count(html, line)).toBe(1);
  });

  it("prints a longer line once, as the bold sentence it is", () => {
    const line = "x".repeat(RULE_LABEL_MAX + 1);
    const html = draw(box(line));
    expect(html).not.toContain('<p class="label">');
    expect(html).toContain(`<p><strong>${line}</strong></p>`);
    expect(count(html, line)).toBe(1);
    expect(html).toContain("A row.");
  });

  it("holds on every rule box of the course, and loses no box's first line", () => {
    const blocks = everyRuleBlock();
    const long = blocks.filter((b) => (b.label?.length ?? 0) > RULE_LABEL_MAX);
    // 13.2.5's is the longest, at 324 letters.
    expect(long.length).toBeGreaterThan(10);
    for (const b of blocks) {
      const label = /<p class="label">(.*?)<\/p>/.exec(draw(b))?.[1] ?? "";
      expect(label.replace(/&[a-z#0-9]+;/g, "x").length).toBeLessThanOrEqual(RULE_LABEL_MAX);
    }
    for (const b of long) expect(draw(b)).toMatch(/<section class="rule"><p><strong>/);
  });
});

/* ── the lead cell must not swallow a whole bullet ─────────────────────── */

/** Every rule box on every screen of every chapter. */
function everyRuleBlock(): Block[] {
  const out: Block[] = [];
  for (const file of readdirSync("courses/mpre/chapters").sort()) {
    if (!file.endsWith(".md")) continue;
    const no = Number(/-ch(\d+)\.md$/.exec(file)?.[1]);
    if (!Number.isInteger(no)) continue;
    const chapter = chapterToScreens(
      readFileSync(`courses/mpre/chapters/${file}`, "utf8"),
      no,
    );
    for (const screen of chapter.screens)
      for (const block of screen.blocks) if (block.kind === "rule") out.push(block);
  }
  return out;
}

/** The text of every `<span class="lead">…</span>` in a run of HTML. */
function leads(html: string): string[] {
  return [...html.matchAll(/<span class="lead">(.*?)<\/span>/g)].map((m) =>
    // the cell holds text, so count characters and not entities
    m[1]
      .replace(/&#x27;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&"),
  );
}

describe("the rule-box lead cell", () => {
  const bullet =
    "- **(f)** Not make extrajudicial statements that have a substantial " +
    "likelihood of heightening public condemnation of the accused. " +
    "Investigators, law-enforcement staff, and other assisting persons must " +
    "also be kept — through reasonable care — from making statements the " +
    "prosecutor personally could not make. **Exception:** comments needed to " +
    "keep the public informed about the scope and character of the " +
    "prosecutor's action, provided they serve a legitimate law-enforcement " +
    "purpose.";

  it("does not cross a bold run: chapter 15's (f) bullet is a plain row", () => {
    const block: Block = { kind: "rule", md: `**Box**\n\n${bullet}`, label: "Box" };
    const html = renderToStaticMarkup(<BlockView block={block} />);
    expect(leads(html).filter((l) => l !== "")).toEqual([]);
    // both bold runs survive, in the body, as bold
    expect(html).toContain("<strong>(f)</strong>");
    expect(html).toContain("<strong>Exception:</strong>");
  });

  it("still lifts a real lead out of the same shape of bullet", () => {
    const block: Block = {
      kind: "rule",
      md: "**Box**\n\n- **Scope (Rule 1.6(a)):** a lawyer shall not reveal.",
      label: "Box",
    };
    const html = renderToStaticMarkup(<BlockView block={block} />);
    expect(leads(html)).toContain("Scope (Rule 1.6(a))");
  });

  it("drops the lead cell only when no row in the box carries one", () => {
    const none: Block = {
      kind: "rule",
      md: "**Box**\n\n- **(a)** one thing.\n- **(b)** another thing.",
      label: "Box",
    };
    const some: Block = {
      kind: "rule",
      md: "**Box**\n\n- **(a)** one thing.\n- **Scope:** another thing.",
      label: "Box",
    };
    expect(renderToStaticMarkup(<BlockView block={none} />)).toContain(
      'class="rb-list rb-list-plain"',
    );
    // one lead is enough to hold the edge for the rows that have none
    const mixed = renderToStaticMarkup(<BlockView block={some} />);
    expect(mixed).toContain('class="rb-list"');
    expect(mixed).not.toContain("rb-list-plain");
    expect(mixed).toContain('<li><span class="lead"></span>');
  });

  it("keeps every lead in the course short — none over 100 characters", () => {
    const long: string[] = [];
    for (const block of everyRuleBlock())
      for (const lead of leads(renderToStaticMarkup(<BlockView block={block} />)))
        if (lead.length > 100) long.push(lead);
    expect(long).toEqual([]);
  });
});

describe("a rule box whose title runs on into the rule", () => {
  const html = (md: string, label: string) =>
    renderToStaticMarkup(<Blocks blocks={[{ kind: "rule", md, label }]} />);

  it("prints the title once, as the label, without its full stop", () => {
    const out = html("**Rule 3.2 — Expediting litigation.** A lawyer shall expedite.", "Rule 3.2 — Expediting litigation.");
    expect(out.match(/Expediting litigation/g)).toHaveLength(1);
    expect(out).toContain('<p class="label">Rule 3.2 — Expediting litigation</p>');
    expect(out).toContain("A lawyer shall expedite.");
  });

  it("keeps bold words that are the sentence's own", () => {
    expect(html("**Rule 4.1(b)** bars silence.", "Rule 4.1(b)")).toContain("<strong>Rule 4.1(b)</strong> bars silence.");
  });
});
