/**
 * Block markdown -> React.
 *
 * The chapter files are the source of truth, so this renders them as they are:
 * GitHub-flavoured markdown (tables, strikethrough), no raw HTML, and only the
 * house overrides below. Typography is not set here — a block sits inside the
 * reader column, which carries it (`.reader` in globals.css).
 */

import { createElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ScrollTable } from "@/components/ui/ScrollTable";
import { ImageLightbox } from "@/components/reader/ImageLightbox";
import { RowExampleRow, RowExampleTable, RowToggleCell } from "@/components/reader/RowExamples";
import { createScanner, linkSpans, type RuleLinkContext, type Scanner } from "./rule-index";

const base: Components = {
  // Same tab: a link in the text is part of the course, not a detour.
  a: ({ href, children }) => (
    <a
      href={href}
      className="underline decoration-g400 underline-offset-2 hover:decoration-ink"
    >
      {children}
    </a>
  ),
  // A wide table scrolls inside its own box rather than widening the page,
  // with a hint once it truly needs to (P1 in the pre-beta audit). Every
  // table rendered through this component gets it — chapter pages and
  // product pages both render their tables here.
  table: ({ children }) => (
    <ScrollTable>
      <table>{children}</table>
    </ScrollTable>
  ),
};

/**
 * `base` plus the tap-to-enlarge diagram (P2 in the pre-beta audit). Kept out
 * of `base` itself, because `base` also seeds `inlineComponents` below, and a
 * choice row's `InlineMarkdown` prints inside a `<button>` — a second button
 * nested in it is invalid HTML that no chapter diagram ever needs anyway.
 */
const withImage: Components = {
  ...base,
  img: ({ src, alt }) => (
    <ImageLightbox src={typeof src === "string" ? src : undefined} alt={alt} />
  ),
};

/**
 * A file's own headings start at the top of its scale. When the file is
 * printed under a section heading the page already wrote, its headings have
 * to sit below that one, or the page has two levels claiming the same rank.
 * Shifting is a rendering choice, so it happens here and not in the file.
 */
function shifted(level: number, shift: number) {
  const tag = `h${Math.min(6, level + shift)}`;
  const Heading = ({ children }: { children?: ReactNode }) => createElement(tag, null, children);
  Heading.displayName = `Shifted${tag.toUpperCase()}`;
  return Heading;
}

function componentsFor(shift: number): Components {
  if (shift <= 0) return withImage;
  return {
    ...withImage,
    h1: shifted(1, shift),
    h2: shifted(2, shift),
    h3: shifted(3, shift),
    h4: shifted(4, shift),
    h5: shifted(5, shift),
  };
}

/**
 * `[text](target)` where the target is not a link. The book cites rule
 * comments the way lawyers write them — "Comment [3](ii)" — and markdown reads
 * that as a link to `ii`, printing a dead anchor and swallowing the "(ii)".
 * Anything whose target does not open a real destination (`http(s)://`, a site
 * path, an anchor, `mailto:`) is escaped back into plain text before parsing,
 * so the citation prints as written.
 */
const NOT_A_LINK = /\[([^\]]+)\]\((?!https?:\/\/|\/|#|mailto:)([^)]*)\)/g;

function escapeNonLinks(md: string): string {
  return md.replace(NOT_A_LINK, "\\[$1\\]($2)");
}

const inlineComponents: Components = {
  ...base,
  p: ({ children }) => <>{children}</>,
};

/* ── rule links ────────────────────────────────────────────────────────── */

/**
 * The slice of a markdown syntax tree this plugin walks. The real types live
 * in `mdast`, a dependency of react-markdown's rather than of this project;
 * these four fields are all the walk reads or writes, and naming them here
 * keeps the project from importing a package it does not list.
 */
type MdNode = {
  type: string;
  value?: string;
  url?: string;
  title?: string | null;
  children?: MdNode[];
};

/**
 * Where a rule mention stays plain text: inside a link the author already
 * wrote, inside a heading, and inside code. (Images and link definitions
 * hold no reading text; they are listed so the walk never descends into
 * them by accident.) A table's header row stays plain too, found by its
 * place, not its type: see the walk below.
 */
const NO_LINKS_INSIDE = new Set([
  "link",
  "linkReference",
  "heading",
  "inlineCode",
  "code",
  "html",
  "image",
  "imageReference",
  "definition",
]);

/** One text node, cut around its rule mentions into text and link nodes. */
function linkText(value: string, ctx: RuleLinkContext, scanner: Scanner): MdNode[] {
  const spans = linkSpans(value, ctx, scanner);
  if (!spans.length) return [{ type: "text", value }];
  const out: MdNode[] = [];
  let at = 0;
  for (const s of spans) {
    if (s.start > at) out.push({ type: "text", value: value.slice(at, s.start) });
    out.push({
      type: "link",
      url: s.href,
      title: null,
      children: [{ type: "text", value: value.slice(s.start, s.end) }],
    });
    at = s.end;
  }
  if (at < value.length) out.push({ type: "text", value: value.slice(at) });
  return out;
}

/**
 * A remark plugin that turns every rule mention in the text -- "Rule
 * 1.8(a)", "Rules 5.5 and 5.3", "CJC Rule 2.11" -- into a link to the section
 * that teaches the rule, the bold pointer in the rule index. The decision of
 * where a mention points, and which mentions stay plain, is `linkSpans` in
 * `rule-index.ts`; this only cuts the text nodes it is given. It works on
 * the parsed tree rather than the markdown string, so an existing link, a
 * heading or a code span is skipped by its node type and not by guesswork
 * over brackets. The link nodes it makes render through the same `a`
 * component as every other link in the text, so they look the same.
 */
function remarkRuleLinks(ctx: RuleLinkContext) {
  return function attacher() {
    return (tree: unknown) => {
      const scanner = createScanner(
        { mrpc: ctx.mrpc, cjc: ctx.cjc },
        { screenId: ctx.hereId, cjc: ctx.cjcOnScreen },
        { chain: true },
      );
      const visit = (node: MdNode) => {
        if (!node.children) return;
        const next: MdNode[] = [];
        node.children.forEach((child, i) => {
          if (child.type === "text" && typeof child.value === "string") {
            next.push(...linkText(child.value, ctx, scanner));
            return;
          }
          // A table's first row is its column headings: plain, like a heading.
          const headerRow = node.type === "table" && i === 0;
          if (!NO_LINKS_INSIDE.has(child.type) && !headerRow) visit(child);
          next.push(child);
        });
        node.children = next;
      };
      visit(tree as MdNode);
    };
  };
}

/* ── tappable rows ──────────────────────────────────────────────────────── */

/**
 * The slice of an HTML syntax tree (hast) the row plugin walks. Like `MdNode`
 * above: the real types belong to a dependency of react-markdown's, and
 * these fields are all the walk reads or writes.
 */
type HNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HNode[];
};

const elements = (node: HNode | undefined, tag?: string): HNode[] =>
  (node?.children ?? []).filter((c) => c.type === "element" && (!tag || c.tagName === tag));

const textOf = (node: HNode): string =>
  node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(textOf).join("");

function firstLink(node: HNode | undefined): string | null {
  if (!node) return null;
  if (node.type === "element" && node.tagName === "a" && typeof node.properties?.href === "string")
    return node.properties.href;
  for (const child of node.children ?? []) {
    const href = firstLink(child);
    if (href) return href;
  }
  return null;
}

/** A link inside a button is invalid HTML: keep the words, drop the link. */
function unwrapLinks(node: HNode): void {
  if (!node.children) return;
  node.children = node.children.flatMap((child) => {
    unwrapLinks(child);
    return child.type === "element" && child.tagName === "a" ? (child.children ?? []) : [child];
  });
}

/**
 * Marks up a table for tappable rows, after the rule-link plugin has made
 * its links. Every body cell gets `data-label`, its column's heading, which
 * the phone layout prints above the cell. Every body row gets `data-row`,
 * its number, and `data-target`: the first rule link in its Source column
 * (the last column if none is called that), else the first link in any
 * other cell after the first. That link is the one Stage 7 part 1's rule
 * links already chose, so it never points at the screen the table is on or
 * at a quick-review screen. The first cell, which becomes the row's button,
 * gets `data-toggle` and loses any link of its own ("CJC 2.15" is one).
 */
function rehypeRowExamples() {
  return (tree: unknown) => {
    const find = (node: HNode): HNode | null => {
      if (node.type === "element" && node.tagName === "table") return node;
      for (const child of node.children ?? []) {
        const hit = find(child);
        if (hit) return hit;
      }
      return null;
    };
    const table = find(tree as HNode);
    if (!table) return;
    const headers = elements(elements(elements(table, "thead")[0], "tr")[0], "th").map((th) =>
      textOf(th).trim(),
    );
    const named = headers.findIndex((h) => /^source$/i.test(h));
    const source = named === -1 ? headers.length - 1 : named;
    table.properties = { ...table.properties, dataCols: String(headers.length) };
    elements(elements(table, "tbody")[0], "tr").forEach((tr, i) => {
      const tds = elements(tr, "td");
      tds.forEach((td, j) => {
        td.properties = { ...td.properties, dataLabel: headers[j] ?? "" };
      });
      if (!tds.length) return;
      const target = firstLink(tds[source]) ?? tds.slice(1).map(firstLink).find(Boolean) ?? "";
      tr.properties = { ...tr.properties, dataRow: String(i), dataTarget: target };
      tds[0].properties = { ...tds[0].properties, dataToggle: String(i) };
      unwrapLinks(tds[0]);
    });
  };
}

/** What a table needs to grow tappable rows: see `Markdown`'s `rowExamples`. */
export type RowExamplesRender = {
  /** Row i's example, rendered, in table order. */
  examples: ReactNode[];
  /** The book's list as written, printed until the page's script runs. */
  fallback: ReactNode;
};

type NodeProps = { node?: HNode; children?: ReactNode };

/** The table, row and first-cell overrides for a table with row examples. */
function rowComponents(rows: RowExamplesRender): Components {
  return {
    table: ({ node, children }: NodeProps) => (
      <RowExampleTable
        cols={Number(node?.properties?.dataCols ?? 1)}
        examples={rows.examples}
        fallback={rows.fallback}
      >
        {children}
      </RowExampleTable>
    ),
    tr: ({ node, children }: NodeProps) => {
      const row = node?.properties?.dataRow;
      if (row === undefined) return <tr>{children}</tr>;
      return (
        <RowExampleRow row={Number(row)} target={String(node?.properties?.dataTarget ?? "")}>
          {children}
        </RowExampleRow>
      );
    },
    td: ({ node, children }: NodeProps) => {
      const label = String(node?.properties?.dataLabel ?? "");
      const toggle = node?.properties?.dataToggle;
      if (toggle === undefined) return <td data-label={label}>{children}</td>;
      return (
        <RowToggleCell row={Number(toggle)} data-label={label}>
          {children}
        </RowToggleCell>
      );
    },
  };
}

/**
 * Render one block's markdown. With `ruleLinks` (the section screens pass
 * it; nothing else does, so flashcards, questions, product pages and the PDF
 * build render exactly as before) every rule mention becomes a link.
 *
 * With `rowExamples` (only `Blocks` passes it, only on a reading screen, and
 * only for a table followed by a ROW EXAMPLES list) the table's rows open
 * their examples: see `RowExamples.tsx`. Without it, nothing here changes.
 */
export function Markdown({
  md,
  shiftHeadings = 0,
  ruleLinks,
  rowExamples,
}: {
  md: string;
  shiftHeadings?: number;
  ruleLinks?: RuleLinkContext;
  rowExamples?: RowExamplesRender;
}) {
  const components = rowExamples
    ? { ...componentsFor(shiftHeadings), ...rowComponents(rowExamples) }
    : componentsFor(shiftHeadings);
  return (
    <ReactMarkdown
      remarkPlugins={ruleLinks ? [remarkGfm, remarkRuleLinks(ruleLinks)] : [remarkGfm]}
      rehypePlugins={rowExamples ? [rehypeRowExamples] : undefined}
      components={components}
    >
      {escapeNonLinks(md)}
    </ReactMarkdown>
  );
}

/**
 * The same markdown, rendered without the paragraph wrapper, for the places a
 * block element cannot go: a choice row is a button, and a button holds
 * phrasing content only. Emphasis, code and links still render.
 */
export function InlineMarkdown({ md }: { md: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={inlineComponents}>
      {escapeNonLinks(md)}
    </ReactMarkdown>
  );
}
