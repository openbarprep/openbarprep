import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import NotFound, { metadata } from "@/app/not-found";
import PublicNotFound, { metadata as publicMetadata } from "@/app/(public)/not-found";
import ErrorPage from "@/app/error";
import { SiteCourseProvider } from "@/components/public/SiteCourse";
import { generateMetadata } from "@/app/(public)/[course]/page";

/**
 * The 404 and the error page wear the house bar and footer (F2-11, F2-22 in
 * the October audit): the same menu as every other house page, Downloads and
 * the dark-mode switch included, and the 404's tab says "Not found".
 */

/** The bar's menu, in order: every link and the switch. */
function menu(html: string): string[] {
  const bar = html.slice(html.indexOf('<header class="pubbar">'), html.indexOf("</header>"));
  return [...bar.matchAll(/<(?:a|button)[^>]*>([^<]+)<\/(?:a|button)>/g)].map((m) => m[1]);
}

describe("the 404", () => {
  const html = renderToStaticMarkup(<NotFound />);

  it("has the whole house menu, Downloads and the theme switch included", () => {
    expect(menu(html)).toEqual([
      "Open Bar Prep",
      "The MPRE, Complete",
      "Downloads",
      "About",
      "Sign in",
      "Dark",
    ]);
    expect(html).toContain('href="/mpre/downloads"');
  });

  it("has the footer, and says what happened", () => {
    expect(html).toContain('<footer class="pubfoot">');
    expect(html).toContain("This page does not exist.");
    expect(html).toContain('<main id="main" class="pubmain">');
  });

  it("names its tab, on a missing page and on a word that is not a course", async () => {
    expect(metadata.title).toBe("Not found");
    const meta = await generateMetadata({ params: Promise.resolve({ course: "this-page-is-not-here" }) });
    expect(meta).toEqual({ title: "Not found" });
  });
});

describe("the 404 inside the public layout (Next.js 16, 1 Nov 2026)", () => {
  // Next.js 16 draws a public page's 404 inside the public layout, which has
  // the bar and footer already; this one must not add a second pair.
  const html = renderToStaticMarkup(<PublicNotFound />);

  it("says what happened, with the same words and links as the site-wide 404", () => {
    expect(html).toContain("This page does not exist.");
    expect(html).toContain('href="/mpre"');
    const words = (h: string) => h.slice(h.indexOf('<div class="pubprose">'), h.indexOf("</main>"));
    expect(html).toBe(words(renderToStaticMarkup(<NotFound />)));
  });

  it("draws no bar, menu, main or footer of its own", () => {
    expect(html).not.toContain("<header");
    expect(html).not.toContain("<main");
    expect(html).not.toContain("<footer");
  });

  it("names its tab", () => {
    expect(publicMetadata.title).toBe("Not found");
  });
});

describe("the error page", () => {
  const render = (course: { id: string; name: string } | null) =>
    renderToStaticMarkup(
      <SiteCourseProvider course={course}>
        <ErrorPage error={new Error("boom")} reset={() => {}} />
      </SiteCourseProvider>,
    );

  it("wears the same bar and footer as the 404", () => {
    const html = render({ id: "mpre", name: "The MPRE, Complete" });
    expect(menu(html)).toEqual(menu(renderToStaticMarkup(<NotFound />)));
    expect(html).toContain('<footer class="pubfoot">');
    expect(html).toContain("Something went wrong.");
    expect(html).toContain("Try again");
  });

  it("still has a bar with no course to name", () => {
    const html = render(null);
    expect(menu(html)).toEqual(["Open Bar Prep", "About", "Sign in", "Dark"]);
  });

  it("never shows the error's own text", () => {
    expect(render(null)).not.toContain("boom");
  });
});
