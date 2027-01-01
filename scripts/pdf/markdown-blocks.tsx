/**
 * Generic markdown -> the house callouts, for the product files that are not
 * chapters (front matter, one-sheet, strategy, schedules, review sheet, rule
 * index, mnemonic index, about). Chapters go through the site's own
 * src/lib/content/sections.ts + src/components/reader/Blocks.tsx instead
 * (see scripts/pdf/chapter.tsx), because that parser already knows the
 * chapter heading grammar (H2 numbered sections, H3 sub-sections).
 *
 * The paragraph-splitting and block-classifying rules here are a deliberate
 * copy of the private helpers in src/lib/content/sections.ts (that file does
 * not export them), trimmed to what a flat product file needs: no screen
 * segmentation, just "flush the paragraph buffer whenever a heading line
 * shows up". Keeping this a copy rather than reaching into that module's
 * internals means a change to the chapter parser cannot silently change how
 * a PDF's front matter renders.
 */

import { renderToStaticMarkup } from "react-dom/server";
import { BlockView } from "../../src/components/reader/Blocks";
import { InlineMarkdown } from "../../src/lib/content/markdown";
import type { Block, BlockKind } from "../../src/lib/content/sections";

const ABSORBING_KINDS = new Set<BlockKind>(["example", "trap", "tip", "mnemonic"]);
const SEPARATOR = "@@@PDF-PARAGRAPH-BREAK@@@";

function classify(para: string): Block {
  const t = para.trim();
  if (t.startsWith(">")) {
    const body = t
      .split("\n")
      .map((l) => l.replace(/^> ?/, ""))
      .join("\n")
      .trim();
    const label = /^\*\*(.+?)\*\*/.exec(body)?.[1];
    if (label && /^Mnemonic/i.test(label)) return { kind: "mnemonic", md: body, label };
    return { kind: "rule", md: body, label };
  }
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
    .map((pp) => (pp === SEPARATOR ? pp : pp.replace(/(\n>[ \t]*)+$/g, "").trim()))
    .filter(Boolean);
}

function isCalloutOpener(para: string): boolean {
  if (para.trimStart().startsWith(">")) return false;
  return ABSORBING_KINDS.has(classify(para).kind);
}

function absorbCalloutBodies(paras: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < paras.length; i++) {
    const pp = paras[i];
    if (pp === SEPARATOR) continue;
    if (!isCalloutOpener(pp)) {
      out.push(pp);
      continue;
    }
    const parts = [pp];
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

function paragraphsToBlocks(lines: string[]): Block[] {
  return absorbCalloutBodies(splitParagraphs(lines)).map(classify);
}

const HEADING = /^(#{1,4})\s+(.*)$/;

/**
 * Strip `<!-- ... -->` comments before anything else touches the file.
 *
 * B9 in the pre-beta audit: the logistics appendix keeps its source list in
 * an HTML comment at the end (`<!-- Sources (all fetched ...): ... -->`), the
 * normal way to leave a note in the markdown that a reader is never meant to
 * see. `productMdToHtml` never treated `<!--`/`-->` as anything special, so
 * the comment's own lines fell through to `classify` as ordinary paragraphs
 * and printed straight into the book: two bare NCBE URLs and, on their own
 * line, the closing `-->`. `[\s\S]*?` rather than `.*?` because a comment
 * here always runs across several lines and `.` does not match a newline;
 * the `?` keeps two separate comments in one file from merging into one match
 * that ate whatever sat between them.
 */
function stripComments(md: string): string {
  return md.replace(/<!--[\s\S]*?-->/g, "");
}

/**
 * Render a flat product markdown file to an HTML fragment: heading lines
 * become h1..h4 (shifted so the file's own H1 lands at `topLevel`), and
 * everything between headings goes through the same rule/example/trap/tip
 * callout treatment the chapters get.
 */
export function productMdToHtml(md: string, topLevel = 1): string {
  const lines = stripComments(md).split("\n");
  const nodes: React.ReactNode[] = [];
  let buf: string[] = [];
  let key = 0;
  // A heading whose words repeat one earlier in the same file gets no id, so
  // a contents link to those words goes to the first one, as its page does.
  const seenIds = new Set<string>();

  const flush = () => {
    if (!buf.length) return;
    for (const block of paragraphsToBlocks(buf)) {
      nodes.push(<BlockView key={key++} block={block} />);
    }
    buf = [];
  };

  for (const line of lines) {
    const m = HEADING.exec(line);
    if (m) {
      flush();
      const level = Math.min(6, m[1].length - 1 + topLevel);
      const Tag = `h${level}` as keyof React.JSX.IntrinsicElements;
      const id = headingId(m[2].trim());
      const fresh = !seenIds.has(id);
      seenIds.add(id);
      nodes.push(
        <Tag key={key++} id={fresh ? id : undefined}>
          <InlineMarkdown md={m[2].trim()} />
        </Tag>,
      );
      continue;
    }
    buf.push(line);
  }
  flush();

  return renderToStaticMarkup(<>{nodes}</>);
}

/**
 * The id a heading gets, and so the "#..." a contents row links to: its words
 * in lower case, runs of anything else turned into one hyphen, with a "h-" in
 * front so it never starts with a digit. "Rules of Professional Conduct" is
 * "h-rules-of-professional-conduct". Markdown marks (* _ `) are dropped first,
 * so the id is the same whether it is worked out from the raw heading line or
 * from the text a reader sees.
 */
export function headingId(text: string): string {
  const slug = text
    .replace(/[*_`]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `h-${slug}`;
}

/**
 * Split a flat product file on its top-level `## ` headings: the text before
 * the first one (the intro), then one {heading, body} per section. Used by
 * the one-sheet build, which lays sections into two side-by-side table cells
 * rather than one flowing column -- see build-pdfs.ts's build06.
 */
export function splitByH2(md: string): { intro: string; sections: { heading: string; body: string }[] } {
  const lines = md.split("\n");
  const introLines: string[] = [];
  const sections: { heading: string; lines: string[] }[] = [];
  let cur: { heading: string; lines: string[] } | null = null;
  for (const line of lines) {
    const m = /^##\s+(.*)$/.exec(line);
    if (m) {
      if (cur) sections.push(cur);
      cur = { heading: m[1].trim(), lines: [] };
      continue;
    }
    if (/^#\s+/.test(line)) continue; // the file's own H1, printed separately
    (cur ? cur.lines : introLines).push(line);
  }
  if (cur) sections.push(cur);
  return {
    intro: introLines.join("\n").trim(),
    sections: sections.map((s) => ({ heading: s.heading, body: s.lines.join("\n") })),
  };
}
