/**
 * The slim footer on every course page (December audit, report 07, item 8).
 *
 * The layout reads a session and a database, so where the line sits is read
 * from its source; what the line says is rendered.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { PublicChrome } from "@/components/public/PublicChrome";
import { StudyFooter } from "@/components/shell/StudyFooter";

const links = (html: string) =>
  [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => [m[1], m[2]]);

describe("the course pages' footer", () => {
  const html = renderToStaticMarkup(<StudyFooter />);

  it("links Terms, Privacy, Corrections, Code and Contact, and nothing else", () => {
    expect(links(html)).toEqual([
      ["/terms", "Terms"],
      ["/privacy", "Privacy"],
      ["/corrections", "Corrections"],
      ["https://github.com/openbarprep/openbarprep", "Code"],
      ["mailto:hello@openbarprep.com", "Contact"],
    ]);
  });

  it("has the same links as the public footer", () => {
    const page = renderToStaticMarkup(<PublicChrome course={null}>x</PublicChrome>);
    expect(links(page.slice(page.indexOf("<footer")))).toEqual(links(html));
  });

  it("follows the page, inside the column that ends above the phone's tab bar", () => {
    const src = readFileSync("src/app/(study)/[course]/layout.tsx", "utf8");
    expect(src).toMatch(/<\/main>\s*<StudyFooter \/>/);
    expect(src).toContain("pb-[calc(48px+env(safe-area-inset-bottom))]");
  });

  it("is not on the screen where a timed exam is running", () => {
    const css = readFileSync("src/app/styles/section.css", "utf8");
    expect(css).toContain("main:has(.exam-wrap) + .sfoot { display: none; }");
    // The box that rule looks for is on the running screen only.
    const page = readFileSync("src/app/(study)/[course]/exams/[n]/page.tsx", "utf8");
    expect(page.match(/exam-wrap/g)).toHaveLength(1);
    expect(page).toMatch(/className="runwrap exam-wrap">\s*<ExamRunner/);
  });

  // In the page's flow, never pinned: it must not cover a control.
  it("is never fixed or sticky", () => {
    const css = readFileSync("src/app/styles/section.css", "utf8");
    const rule = /\.sfoot \{[^}]*\}/.exec(css)![0];
    expect(rule).not.toContain("position");
  });
});
