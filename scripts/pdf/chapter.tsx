/**
 * One chapter -> print HTML, reusing the site's own chapter parser
 * (src/lib/content/sections.ts) and its own block renderer
 * (src/components/reader/Blocks.tsx) so a rule box, a worked example, a trap
 * and a tip look exactly the way the site already draws them -- same label
 * stripping, same rule-box row grammar. Only the CSS around them (print.css)
 * differs from the site's screen CSS (reader.css).
 *
 * The site never renders a WHOLE chapter in one page (it is a one-screen-at-
 * a-time reader), so the heading structure below -- H1 chapter title, H2 per
 * group, H3 per screen inside a group, H2 "Night-before checklist" at the
 * close -- is written here from the Chapter/Group/Screen shape that
 * chapterToScreens already produces.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { Blocks } from "../../src/components/reader/Blocks";
import { chapterToScreens, type Chapter } from "../../src/lib/content/sections";
import { REPO_ROOT } from "./data";
import { noBreakHyphens } from "./typography";

/**
 * "Chapter N · Title", with the title's hyphens protected against the
 * pdftotext dehyphenation bug noBreakHyphens explains, so the title can be
 * searched for and copied whole.
 *
 * One function so the words the H1 prints and the words toc.ts looks for
 * are always the exact same string: renderChapterHtml calls it for the H1
 * below, and build-pdfs.ts calls it again to build the contents entry that
 * has to find that H1's page.
 */
export function chapterHeadingText(ch: Chapter): string {
  return `Chapter ${ch.no} · ${noBreakHyphens(ch.title)}`;
}

/**
 * A chapter points at its diagrams the way the site needs it to: one bare
 * markdown line, `![alt](/diagrams/mpre/name.svg)`, which react-markdown
 * draws as an img inside its own paragraph -- wrapped in `ImageLightbox`'s
 * own tappable button (P2 in the pre-beta audit) since this reuses the
 * site's own `Markdown` component, the same one the reader page renders.
 * Chromium prints these documents from a string, with no base URL and no
 * server behind it, so that site path resolves to nothing and the page would
 * print a hole. The file's own SVG source goes in where the img was instead,
 * the way brand.ts inlines the cover art, wrapped in a figure with the alt
 * sentence as its caption -- the button itself buys nothing in a printed
 * page, so it is discarded along with the img rather than carried into the
 * PDF. React also emits a preload link for every image; that goes too, or
 * the print waits on a fetch that cannot succeed. The button also carries
 * the "Tap / Click to enlarge" hint spans after the img (Stage 1, October
 * audit); the pattern allows them and they are discarded with the button.
 */
const PRELOAD = /<link rel="preload" as="image" href="\/diagrams\/[^"]*"\s*\/?>/g;
const DIAGRAM_IMG =
  /<p><button type="button" class="reader-img-btn"><img src="(\/diagrams\/[^"]+)" alt="([^"]*)"\s*\/?>(?:<span class="reader-img-hint[^"]*">[^<]*<\/span>)*<\/button><\/p>/g;

function inlineDiagrams(html: string): string {
  const out = html.replace(PRELOAD, "").replace(DIAGRAM_IMG, (_all, src: string, alt: string) => {
    const svg = readFileSync(path.join(REPO_ROOT, "public", src), "utf8").trim();
    return `<figure class="diagram">${svg}<figcaption>${alt}</figcaption></figure>`;
  });
  // A diagram left as a site path is a diagram missing from the printed page,
  // and nothing else in this build would notice.
  if (out.includes("/diagrams/"))
    throw new Error("renderChapterHtml: a diagram image line was left unresolved");
  return out;
}

export function parseChapter(md: string, no: number): Chapter {
  return chapterToScreens(md, no);
}

export function renderChapterHtml(ch: Chapter): string {
  const nodes: React.ReactNode[] = [];
  let key = 0;

  // The chapter opener. Reading down: the chapter number on its own as a big
  // amber numeral, a thin black rule, the chapter's full title, then the
  // old hook title as a grey subtitle line where the chapter has one, then
  // the NCBE topic and the share of the exam it carries as a small accent
  // label.
  //
  // None of the words change. The numeral is the only thing this adds. The
  // h1's own text comes from chapterHeadingText, not a plain template, because
  // a long title can wrap at a hyphen, and only that function's non-breaking
  // hyphen keeps the wrapped title readable back by pdftotext (see
  // noBreakHyphens).
  nodes.push(
    <header className="ch-open" key={key++}>
      <p className="ch-folio">{ch.no}</p>
      <h1>{chapterHeadingText(ch)}</h1>
      {ch.subtitle ? <p className="ch-subtitle">{ch.subtitle}</p> : null}
      {ch.topic ? (
        <p className="topic-line">
          NCBE topic: {ch.topic} ({ch.band} of the exam)
        </p>
      ) : null}
    </header>,
  );
  // Two of the twenty-four chapters open on a paragraph before their first
  // section; the other twenty-two go straight into 1.1. Where there is one,
  // it is set a shade larger than body text, as an opener.
  if (ch.lead.length)
    nodes.push(
      <div className="ch-lead" key={key++}>
        <Blocks blocks={ch.lead} />
      </div>,
    );

  // The shipped book numbers its sub-headings "N.k Title" / "N.k.j Title" in
  // the body itself, not only in the contents page -- `screen.id` is already
  // that same "N.k" / "N.k.j" pointer, so it doubles as the number to print.
  // The number goes in its own `h-no` span: that is the hook print.css needs
  // to set it in amber while the title beside it stays black. The span
  // changes no text, so pdftotext still reads back "1.6 Scope" on one line
  // and toc.ts still finds the heading by its words.
  ch.groups.forEach((group, i) => {
    nodes.push(
      <h2 key={key++}>
        <span className="h-no">
          {ch.no}.{i + 1}
        </span>{" "}
        {group.title}
      </h2>,
    );
    for (const id of group.screenIds) {
      const screen = ch.screens.find((s) => s.id === id);
      if (!screen) continue;
      if (screen.title !== group.title)
        nodes.push(
          <h3 key={key++}>
            <span className="h-no">{screen.id}</span> {screen.title}
          </h3>,
        );
      nodes.push(<Blocks key={key++} blocks={screen.blocks} />);
    }
  });

  const checklist = ch.screens.find((s) => s.kind === "checklist");
  if (checklist) {
    nodes.push(
      <h2 key={key++}>
        <span className="h-no">
          {ch.no}.{ch.groups.length + 1}
        </span>{" "}
        Night-before checklist
      </h2>,
    );
    nodes.push(<Blocks key={key++} blocks={checklist.blocks} />);
  }

  return inlineDiagrams(renderToStaticMarkup(<>{nodes}</>));
}
