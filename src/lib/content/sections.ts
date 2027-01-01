/**
 * Chapter markdown -> screens.
 *
 * Numbering follows the book's contents: H2 sections number `N.k` in reading
 * order; H3s under the k-th H2 number `N.k.j`. A screen is a leaf — an H2 with
 * no H3 children, or each H3. Prose between an H2 and its first H3 becomes the
 * first screen of that H2 (id `N.k`, title = the H2 title); an H2 whose first
 * child is an H3 gets no screen of its own. The final H2 "Night-before
 * checklist" is the checklist screen (id `N.checklist`).
 */

export type BlockKind =
  | "prose"
  | "rule"
  | "example"
  | "trap"
  | "tip"
  | "mnemonic"
  | "table"
  | "list";

export type Block = { kind: BlockKind; md: string; label?: string };

export type Screen = {
  id: string;
  title: string;
  kind: "section" | "checklist";
  blocks: Block[];
};

/**
 * An H2 and the screens under it, in reading order. An H2 that earns a screen
 * of its own is a group holding that screen, plus any H3 screens beneath it;
 * an H2 whose first child is an H3 is a group of its H3 screens alone. The
 * night-before checklist is not a group.
 */
export type Group = { title: string; screenIds: string[] };

export type Chapter = {
  no: number;
  title: string;
  /** The chapter's old hook title, kept as a subtitle. Null when the
   * chapter's front matter carries no subtitle line. */
  subtitle: string | null;
  topic: string;
  band: string;
  /** Chapter-level epigraph between the H1 front matter and the first H2. */
  lead: Block[];
  screens: Screen[];
  groups: Group[];
};

/**
 * Kinds whose opening paragraph absorbs the paragraphs that follow it — e.g.
 * `**Worked example.**` alone on its line, or an inline-label opener like
 * `**Worked example 1.** Ana's account is overdrawn…` that carries its label
 * and first sentence in the same paragraph. Either form absorbs its body (see
 * `absorbCalloutBodies`).
 */
const ABSORBING_KINDS = new Set<BlockKind>(["example", "trap", "tip", "mnemonic"]);

/**
 * Stands in for a `---` horizontal rule in the paragraph stream so the
 * absorber can see the break. Dropped before blocks are built.
 */
const SEPARATOR = "\u0000---";

function classify(para: string): Block {
  const t = para.trim();
  if (t.startsWith(">")) {
    const body = t
      .split("\n")
      .map((l) => l.replace(/^> ?/, ""))
      .join("\n")
      .trim();
    const label = /^\*\*(.+?)\*\*/.exec(body)?.[1];
    if (label && /^Mnemonic/i.test(label))
      return { kind: "mnemonic", md: body, label };
    return { kind: "rule", md: body, label };
  }
  // Callout label forms the book actually uses. `**Worked example.**`,
  // `**Worked example 1.**`, `**Worked example — the fee.**`, `**Second worked
  // example (the motel).**`; `**TIP.**` and `**TIP (parenthetical).**`;
  // `**TRAP.**`, `**TRAP (…).**` and `**TRAP — …**`; `**Mnemonic:**` and
  // `**Mnemonic: SPATE + J**` outside a rule box.
  if (/^\*\*(Worked example|Second worked example|Third worked example)/.test(t))
    return { kind: "example", md: t };
  if (/^\*\*TRAP\b/.test(t)) return { kind: "trap", md: t };
  if (/^\*\*TIP\b/.test(t)) return { kind: "tip", md: t };
  if (/^\*\*Mnemonic/.test(t))
    return { kind: "mnemonic", md: t, label: /^\*\*(.+?)\*\*/.exec(t)?.[1] };
  if (t.startsWith("|")) return { kind: "table", md: t };
  if (/^(-|\d+\.) /.test(t)) return { kind: "list", md: t };
  return { kind: "prose", md: t };
}

/**
 * Split a screen body into paragraphs. A blockquote run is held together by
 * its own blank lines (`>` or `> `); a truly empty line ends it, so two rule
 * boxes separated by a blank line stay two paragraphs. A `---` becomes a
 * SEPARATOR entry.
 */
function splitParagraphs(lines: string[]): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let inQuote = false;
  const flush = () => {
    if (cur.length) out.push(cur.join("\n"));
    cur = [];
    inQuote = false;
  };
  for (const l of lines) {
    if (l.startsWith(">")) {
      if (!inQuote && cur.length) flush();
      inQuote = true;
      cur.push(l);
      continue;
    }
    if (inQuote) flush();
    if (l.trim() === "") {
      flush();
      continue;
    }
    if (l.trim() === "---") {
      flush();
      out.push(SEPARATOR);
      continue;
    }
    cur.push(l);
  }
  flush();
  return out
    .map((p) => (p === SEPARATOR ? p : p.replace(/(\n>[ \t]*)+$/g, "").trim()))
    .filter(Boolean);
}

/**
 * True for a callout-opening paragraph — label-only or inline-label. A
 * blockquote is never an opener: `> **Mnemonic — ABC**` is a closed box, and
 * the paragraph after it is the chapter's own prose, not the box's body.
 */
function isCalloutOpener(para: string): boolean {
  if (para.trimStart().startsWith(">")) return false;
  return ABSORBING_KINDS.has(classify(para).kind);
}

/**
 * Worked examples (and traps, tips, mnemonics) sometimes put their label alone
 * on its line with the body in the paragraphs that follow, and sometimes carry
 * the label inline with the first sentence of the body; either way the body
 * can run to two or three paragraphs. Pull the whole body into the callout
 * block: absorb every following paragraph that is plain prose or a list, does
 * not open a new bold label, is not a rule box or table, and is not past a
 * `---` break.
 */
function absorbCalloutBodies(paras: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i];
    if (p === SEPARATOR) continue;
    if (!isCalloutOpener(p)) {
      out.push(p);
      continue;
    }
    const parts = [p];
    let j = i + 1;
    for (; j < paras.length; j++) {
      const next = paras[j];
      if (next === SEPARATOR) break;
      if (next.startsWith(">") || next.startsWith("**")) break;
      const kind = classify(next).kind;
      if (kind !== "prose" && kind !== "list") break;
      parts.push(next);
    }
    out.push(parts.join("\n\n"));
    i = j - 1;
  }
  return out;
}

function paragraphs(lines: string[]): string[] {
  return absorbCalloutBodies(splitParagraphs(lines));
}

export function chapterToScreens(md: string, chapterNo: number): Chapter {
  const lines = md.split("\n");
  const h1Index = lines.findIndex((l) => l.startsWith("# "));
  const h1 = h1Index === -1 ? "" : lines[h1Index];
  const title = h1.replace(/^# Chapter \d+ · /, "").trim();

  // The subtitle, when the chapter has one, is an italic line directly after
  // the H1 (blank lines skipped) that comes before the `*NCBE topic:` line,
  // for example `*Getting in, getting policed, snitching*`. It is taken out
  // of `lines` here so the loop below never sees it and it is never printed
  // as a lead paragraph.
  let subtitle: string | null = null;
  if (h1Index !== -1) {
    let i = h1Index + 1;
    while (i < lines.length && lines[i].trim() === "") i++;
    const candidate = lines[i]?.trim();
    if (candidate && /^\*[^*]+\*$/.test(candidate) && !candidate.startsWith("*NCBE topic:")) {
      subtitle = candidate.slice(1, -1).trim();
      lines.splice(i, 1);
    }
  }

  const nc = /\*NCBE topic: (.+?) \((\d+-\d+%) of the exam\)\*/.exec(md);
  const topic = nc?.[1] ?? "";
  const band = nc?.[2] ?? "";

  const screens: Screen[] = [];
  const groups: Group[] = [];
  const leadBuf: string[] = [];
  let h2 = 0;
  let h3 = 0;
  let buf: string[] = [];
  let cur:
    | { id: string; title: string; kind: Screen["kind"]; group: number }
    | null = null;

  const close = () => {
    if (cur) {
      const paras = paragraphs(buf);
      // An H2 whose first child is an H3 gets no screen of its own — see the
      // header comment. This is the ONLY case a group's own screen is
      // dropped: B6 in the pre-beta audit first tried dropping a group
      // whose one paragraph was short too (a `*Source: ...*` scope note),
      // but a reader who wants to jump straight into the subsections lost
      // the one line telling them what those subsections have in common.
      // The fix that shipped instead keeps every group with SOME prose as a
      // real page, and pads a thin one with its own subsection list — see
      // `GROUP_LEAD_THIN_WORDS` and the section page's own use of it.
      if (paras.length || cur.kind === "checklist") {
        screens.push({
          id: cur.id,
          title: cur.title,
          kind: cur.kind,
          blocks: paras.map(classify),
        });
        if (cur.group !== -1) groups[cur.group].screenIds.push(cur.id);
      }
    }
    buf = [];
  };

  for (const l of lines) {
    if (l.startsWith("## ")) {
      close();
      h2++;
      h3 = 0;
      const t = l.slice(3).trim();
      if (/^Night-before checklist/i.test(t)) {
        cur = { id: `${chapterNo}.checklist`, title: t, kind: "checklist", group: -1 };
      } else {
        groups.push({ title: t, screenIds: [] });
        cur = {
          id: `${chapterNo}.${h2}`,
          title: t,
          kind: "section",
          group: groups.length - 1,
        };
      }
      continue;
    }
    if (l.startsWith("### ")) {
      const group: number = cur?.group ?? -1;
      close();
      h3++;
      cur = {
        id: `${chapterNo}.${h2}.${h3}`,
        title: l.slice(4).trim(),
        kind: "section",
        group,
      };
      continue;
    }
    if (l.startsWith("# ") || l.startsWith("*NCBE")) continue;
    if (cur) buf.push(l);
    else leadBuf.push(l);
  }
  close();

  return {
    no: chapterNo,
    title,
    subtitle,
    topic,
    band,
    lead: paragraphs(leadBuf).map(classify),
    screens,
    // A group with no screen at all is an H2 that opened and closed with
    // nothing under it; it names no destination, so it is not a group.
    groups: groups.filter((g) => g.screenIds.length > 0),
  };
}

/** The group a screen sits in, or null for the checklist. */
export function groupOf(chapter: Chapter, screenId: string): Group | null {
  return chapter.groups.find((g) => g.screenIds.includes(screenId)) ?? null;
}

/**
 * A group title cut down for the breadcrumb. The book names an H2 with its
 * rule in brackets — "The Permission Slips (Rule 1.6(b))" — which is right
 * over a list of sections and too long for a trail, where the rule is already
 * on the screen below. The words are the book's; only the bracket is dropped.
 */
export function shortGroupTitle(title: string): string {
  // One level of nesting, because the book writes "(Rule 1.6(b))".
  return title.replace(/\s*\((?:[^()]|\([^()]*\))*\)\s*$/, "").trim();
}

/**
 * Words across a screen's own blocks — markdown syntax and all, since this
 * is a threshold check and not a count anyone reads. Good enough to tell "a
 * paragraph" from "a page": the shortest real sections in this book run
 * several hundred words, and a scope note (`*Source: common law...*`, 14
 * words) or a one-sentence lead-in before a group's first subsection (the
 * chapter 13 "candor" group, 76 words) both sit far under it.
 */
export function screenWordCount(screen: Screen): number {
  return screen.blocks.reduce(
    (n, b) => n + b.md.split(/\s+/).filter(Boolean).length,
    0,
  );
}

/**
 * The word count under which a group's own lead screen is padded with its
 * subsection list rather than left to stand on one short paragraph — B6 in
 * the pre-beta audit, refined after the first pass (dropping the screen
 * outright) turned out to cost the reader the one paragraph explaining what
 * its subsections have in common. Set well above both known cases (14 and
 * 76 words) so a section that grows a little without becoming a real page
 * of its own still gets the list, and well under a real section (several
 * hundred words).
 */
export const GROUP_LEAD_THIN_WORDS = 150;
