/**
 * The exams list with no account (W1 in the December audit): every row leads
 * to the sign-up form and back to this list, and signing in comes second.
 */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [] }) }));
vi.mock("@/lib/db", () => ({
  getDb: () => {
    throw new Error("a visitor's list asks the database nothing");
  },
}));

const { default: ExamsHubPage } = await import("@/app/(study)/[course]/exams/page");

const SIGN_UP = "/sign-up?next=%2Fmpre%2Fexams";

describe("the exams list, signed out", () => {
  it("leads every row to a free account, and back here", async () => {
    const html = renderToStaticMarkup(await ExamsHubPage({ params: Promise.resolve({ course: "mpre" }) }));
    const rows = html.split('class="prac-row exam-row"').slice(1);
    expect(rows).toHaveLength(4);
    rows.forEach((row, i) => {
      const links = [...row.matchAll(/<a [^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => [m[2], m[1]]);
      expect(links).toEqual([
        [`Practice exam ${i + 1}`, SIGN_UP],
        ["create a free account", SIGN_UP],
      ]);
    });
    // Nothing on the page links to a paper itself.
    expect(html).not.toMatch(/href="\/mpre\/exams\/\d/);
  });

  it("offers the account first, sign-in second, the PDF third", async () => {
    const html = renderToStaticMarkup(await ExamsHubPage({ params: Promise.resolve({ course: "mpre" }) }));
    const line = html.slice(html.indexOf('class="exam-visitor-go"'), html.indexOf("</p>", html.indexOf("exam-visitor-go")));
    expect([...line.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual([
      SIGN_UP,
      "/sign-in?next=%2Fmpre%2Fexams",
      "/mpre/downloads",
    ]);
  });
});
