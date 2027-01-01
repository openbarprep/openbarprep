/**
 * The plumbing every crawler and every browser tab reads before it reads
 * anything else: robots.txt, the sitemap, and the metadata the root layout
 * writes onto every page.
 *
 * `NEXT_PUBLIC_SITE_URL` is deleted before either module loads, the same way
 * a real build with nothing configured would run: both files fall back to
 * `http://localhost:3000` rather than throwing, and that fallback is what is
 * asserted here rather than any one real address.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

delete process.env.NEXT_PUBLIC_SITE_URL;

const { default: robots } = await import("@/app/robots");
const { default: sitemap } = await import("@/app/sitemap");

describe("robots()", () => {
  const out = robots();

  it("allows everything by default", () => {
    expect(out.rules).toMatchObject({ userAgent: "*", allow: "/" });
  });

  it("disallows every screen under the course that needs an account", () => {
    const disallow = (out.rules as { disallow?: string | string[] }).disallow;
    const list = Array.isArray(disallow) ? disallow : [disallow];
    for (const path of ["start", "today", "exams/", "progress", "settings"]) {
      expect(list).toContain(`/mpre/${path}`);
    }
  });

  // December audit, report 03: `Disallow: /mpre/exams` kept the public list
  // of papers out of search along with the papers. A robots rule is a prefix,
  // so the closing slash is the whole difference: `/mpre/exams` does not
  // start with `/mpre/exams/`, and `/mpre/exams/1` does.
  it("keeps the exam papers out and lets the public list of them be found", () => {
    const disallow = (out.rules as { disallow?: string | string[] }).disallow;
    const list = (Array.isArray(disallow) ? disallow : [disallow]) as string[];
    expect(list).not.toContain("/mpre/exams");
    const blocked = (path: string) => list.some((rule) => path.startsWith(rule));
    expect(blocked("/mpre/exams")).toBe(false);
    expect(blocked("/mpre/exams/1")).toBe(true);
    expect(blocked("/mpre/exams/4/results")).toBe(true);
  });

  // The same report, M4: the site is free, and its robots file named a
  // checkout path. No rule mentions one now, and the page is deleted.
  it("names no checkout", () => {
    const disallow = (out.rules as { disallow?: string | string[] }).disallow;
    const list = (Array.isArray(disallow) ? disallow : [disallow]) as string[];
    expect(list.some((rule) => rule.includes("checkout"))).toBe(false);
  });

  it("disallows the auth, api and file routes, never a study path that is actually public", () => {
    const disallow = (out.rules as { disallow?: string | string[] }).disallow;
    const list = Array.isArray(disallow) ? disallow : [disallow];
    for (const path of ["/sign-in", "/sign-up", "/reset", "/auth", "/api", "/files"]) {
      expect(list).toContain(path);
    }
    for (const path of ["/mpre/chapters", "/mpre/practice", "/mpre/rule-index"]) {
      expect(list).not.toContain(path);
    }
  });

  it("names the sitemap, off the same localhost fallback", () => {
    expect(out.sitemap).toBe("http://localhost:3000/sitemap.xml");
  });
});

describe("sitemap()", () => {
  const entries = sitemap();
  const urls = entries.map((e) => e.url);

  it("builds every URL off the localhost fallback, unset env included", () => {
    expect(urls.every((u) => u.startsWith("http://localhost:3000"))).toBe(true);
  });

  it("carries the house pages", () => {
    for (const path of ["/mpre", "/terms", "/privacy", "/about", "/corrections"]) {
      expect(urls).toContain(`http://localhost:3000${path}`);
    }
  });

  // F4-19: the same address the home page's canonical tag names, no slash.
  it("lists the home page as the bare address, the way its canonical tag does", () => {
    expect(urls).toContain("http://localhost:3000");
    expect(urls).not.toContain("http://localhost:3000/");
  });

  it("claims no last-changed dates, because there is no honest source for them", () => {
    expect(entries.every((e) => e.lastModified === undefined)).toBe(true);
  });

  it("carries the course's static pages", () => {
    for (const path of [
      "/mpre/downloads",
      "/mpre/chapters",
      "/mpre/practice",
      "/mpre/rule-index",
      "/mpre/strategy",
      "/mpre/one-sheet",
      "/mpre/schedules",
      "/mpre/exam-dates",
      "/mpre/review-sheet",
    ]) {
      expect(urls).toContain(`http://localhost:3000${path}`);
    }
  });

  it("carries at least one chapter and one section inside it", () => {
    expect(urls).toContain("http://localhost:3000/mpre/chapters/1");
    expect(urls.some((u) => /^http:\/\/localhost:3000\/mpre\/chapters\/1\/.+/.test(u))).toBe(true);
  });

  // The list of papers is public (the middleware protects below it), and
  // until December 2026 it was in neither file (audit report 03).
  it("carries the public list of practice exams, and no paper under it", () => {
    expect(urls).toContain("http://localhost:3000/mpre/exams");
    expect(urls.some((u) => u.includes("/mpre/exams/"))).toBe(false);
  });

  it("lists nothing that robots.txt tells crawlers to stay out of", () => {
    const disallow = (robots().rules as { disallow?: string | string[] }).disallow;
    const rules = (Array.isArray(disallow) ? disallow : [disallow]) as string[];
    for (const u of urls) {
      const path = u.slice("http://localhost:3000".length) || "/";
      expect(rules.some((rule) => path.startsWith(rule)), path).toBe(false);
    }
  });

  it("never carries an account-only, auth, api or file path", () => {
    const bad = [
      "/mpre/today",
      "/mpre/start",
      "/mpre/exams/1",
      "/mpre/progress",
      "/mpre/settings",
      "/mpre/checkout",
      "/sign-in",
      "/sign-up",
      "/reset",
      "/auth",
      "/files",
    ];
    for (const path of bad) {
      expect(urls).not.toContain(`http://localhost:3000${path}`);
    }
    expect(urls.some((u) => u.includes("/api"))).toBe(false);
  });
});

/**
 * The root layout pulls in `./globals.css` and the Google fonts, neither of
 * which this test suite wants to load: the fonts need a network call that
 * has no place in a unit test, and Tailwind's own PostCSS plugin does not
 * resolve outside the Next build, only inside it. So the metadata object is
 * read as source text instead of imported and run. It is a plain object
 * literal, so this is checking the same thing an import would check.
 */
describe("the root layout's metadata", () => {
  const src = readFileSync("src/app/layout.tsx", "utf8");

  it("sets a metadataBase built from the site env var, with a fallback", () => {
    expect(src).toMatch(
      /metadataBase:\s*new URL\(site\)/,
    );
    expect(src).toMatch(
      /process\.env\.NEXT_PUBLIC_SITE_URL\s*\?\?\s*"http:\/\/localhost:3000"/,
    );
  });

  it("sets a canonical alternate", () => {
    expect(src).toMatch(/alternates:\s*\{\s*canonical:\s*"\.\/"\s*\}/);
  });

  it("carries an Open Graph image and a Twitter card", () => {
    expect(src).toContain('siteName: "Open Bar Prep"');
    expect(src).toContain('images: ["/opengraph-image.png"]');
    expect(src).toContain('card: "summary_large_image"');
  });

  /**
   * A5 and F1-04 in the October audit. A title in the root's `openGraph` is
   * what every page shared, whatever its own title said. With none there,
   * Next fills the share title and description from the page's own; `url`
   * "./" gives each page its own address, as the canonical does. The browser
   * test in `e2e/public-pages.spec.ts` checks the tags on built pages.
   */
  it("leaves the share title to each page, and gives each page its own address", () => {
    const og = src.slice(src.indexOf("openGraph: {"), src.indexOf("},", src.indexOf("openGraph: {")));
    expect(og).toContain('url: "./"');
    expect(og).not.toMatch(/\btitle\b/);
    expect(og).not.toMatch(/\bdescription\b/);
  });
});
