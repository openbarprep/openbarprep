/**
 * Opening Downloads fetches no PDF (December audit, report 07, item 4).
 *
 * Next's `<Link>` loads what it points at as soon as it is on screen, so ten
 * links to ten PDFs were 12 to 15 MB on a phone before anything was tapped. A
 * file link is a plain `<a>`; the five "Read on the site" links go to pages
 * and keep `<Link>`. The two look the same once rendered, so `next/link` is
 * replaced here by an anchor that says which it was.
 */

import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a data-smart-link="" href={href}>
      {children}
    </a>
  ),
}));

const { default: DownloadsPage } = await import("@/app/(public)/[course]/downloads/page");

describe("the downloads list", () => {
  it("offers all ten files by plain links, which fetch nothing ahead", async () => {
    const html = renderToStaticMarkup(
      await DownloadsPage({ params: Promise.resolve({ course: "mpre" }) }),
    );
    const anchors = html.match(/<a [^>]*>/g) ?? [];
    const files = anchors.filter((a) => a.includes('href="/files/'));
    expect(files).toHaveLength(10);
    expect(files.filter((a) => a.includes("data-smart-link"))).toEqual([]);
    expect(anchors.filter((a) => a.includes("data-smart-link"))).toHaveLength(5);
  });
});
