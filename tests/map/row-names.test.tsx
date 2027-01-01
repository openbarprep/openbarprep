import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ChapterRow } from "@/components/map/ChapterRow";
import { SubjectGroup } from "@/components/map/SubjectGroup";
import { getChapterList } from "@/lib/content/loaders";

/**
 * F2-18 and F2-19 in the October audit: the home page's subject headings sit
 * one level under its "Every chapter" h2, and a row link is named by its
 * number and title, with the rest as its description.
 */

// The home page asks the cookies who is signed in: here, no one.
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [] }) }));

const chapters = getChapterList("mpre").slice(0, 2);

/** The text of the elements an aria-labelledby or -describedby names. */
function textOf(html: string, ids: string): string {
  return ids
    .split(" ")
    .map((id) => {
      const m = new RegExp(`id="${id}">(.*?)</span>`).exec(html);
      return (m?.[1] ?? "MISSING").replace(/<[^>]+>/g, "").replace(/<!-- -->/g, "");
    })
    .join(" ");
}

describe("a chapter row", () => {
  const html = renderToStaticMarkup(
    <ChapterRow
      course="mpre"
      no={1}
      title="Admission, discipline, and reporting"
      subtitle="Getting in, getting policed, snitching"
      screenCount={6}
      questionCount={10}
    />,
  );
  const label = /aria-labelledby="([^"]+)"/.exec(html)![1];
  const described = /aria-describedby="([^"]+)"/.exec(html)![1];

  it("is named by its number and title", () => {
    expect(textOf(html, label)).toBe("01 Admission, discipline, and reporting");
  });

  it("carries the subtitle and the counts as its description, not 'Read'", () => {
    expect(textOf(html, described)).toBe("Getting in, getting policed, snitching 6 sections 10 questions");
  });

  it("keeps the space before the noun inside the noun, where Chrome reads it", () => {
    expect(html).toContain("6<i> sections</i>");
  });

  it("describes without a subtitle when there is none", () => {
    const bare = renderToStaticMarkup(
      <ChapterRow course="mpre" no={2} title="T" subtitle={null} screenCount={1} questionCount={10} answered={3} />,
    );
    const ids = /aria-describedby="([^"]+)"/.exec(bare)![1];
    expect(ids).toBe("chrow-2-s chrow-2-q");
    expect(textOf(bare, ids)).toBe("1 section 3 of 10 answered");
  });
});

describe("a subject group", () => {
  const render = (level?: 2 | 3) =>
    renderToStaticMarkup(
      <SubjectGroup course="mpre" name="Regulation" band="6-12%" chapters={chapters} level={level} />,
    );

  it("is an h2 on the chapter map", () => {
    expect(render()).toContain('<h2 class="subj-h">');
  });

  it("is an h3 when the home page asks for one", () => {
    expect(render(3)).toContain('<h3 class="subj-h">');
    expect(render(3)).not.toContain("<h2");
  });
});

describe("the home page", () => {
  it("puts its subject groups under 'Every chapter' as h3s", async () => {
    const { default: Home } = await import("@/app/(public)/page");
    const html = renderToStaticMarkup(await Home());
    expect(html).toContain('<h2 id="ledger-h">Every chapter</h2>');
    expect(html.match(/<h3 class="subj-h">/g)?.length).toBeGreaterThan(5);
    expect(html).not.toContain('<h2 class="subj-h">');
  });
});

describe("the downloads rows", () => {
  it("are named by number, name and 'Download', and described by contents and size", async () => {
    const { default: DownloadsPage } = await import("@/app/(public)/[course]/downloads/page");
    const html = renderToStaticMarkup(await DownloadsPage({ params: Promise.resolve({ course: "mpre" }) }));
    const label = /aria-labelledby="(drow-1-[^"]+)"/.exec(html)![1];
    const described = /aria-describedby="(drow-1-[^"]+)"/.exec(html)![1];
    expect(textOf(html, label)).toBe("01 Book Download");
    expect(textOf(html, described)).toMatch(/^24 chapters \d+\.\d MB$/);
    // F2-20: every description opens with a capital or a number.
    const descs = [...html.matchAll(/class="drow-desc" id="[^"]+">([^<]+)</g)].map((m) => m[1]);
    expect(descs).toHaveLength(10);
    for (const d of descs) expect(d).toMatch(/^[A-Z0-9]/);
  });
});
