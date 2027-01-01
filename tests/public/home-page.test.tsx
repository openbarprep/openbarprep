/**
 * The front page's first screen (the owner's pick, version B, December 2026):
 * the three numbers, the ways in, and one real question that works with no
 * account.
 *
 * The cookie store and the session are stubbed, as in `public-frame.test.tsx`.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { courseCounts } from "@/lib/content/facts";
import { getQuestionsByTier } from "@/lib/content/loaders";
import { readingPages } from "@/lib/edge-cache";

let cookieNames: string[] = [];
const asked = vi.fn();
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => cookieNames.map((name) => ({ name, value: "x" })) }),
}));
vi.mock("@/lib/supabase/server", async () => ({
  hasSupabaseSession: (
    await vi.importActual<typeof import("@/lib/supabase/server")>("@/lib/supabase/server")
  ).hasSupabaseSession,
  currentUser: async () => {
    asked();
    return { id: "u", email: "reader@example.com" };
  },
  supabaseServer: vi.fn(),
}));

const { default: Home } = await import("@/app/(public)/page");
const text = (html: string) =>
  html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ");

beforeEach(() => {
  cookieNames = [];
  asked.mockClear();
});

describe("the front page, signed out", () => {
  it("prints the three numbers, off the course's own facts", async () => {
    const html = renderToStaticMarkup(await Home());
    const { chapters, questions, exams } = courseCounts("mpre");
    const line = text(/<p class="homefacts">([\s\S]*?)<\/p>/.exec(html)![1]);
    expect(line).toBe(`${chapters} chapters· ${questions} practice questions· ${exams} timed exams`);
    expect(line).toBe("24 chapters· 842 practice questions· 4 timed exams");
    // Counted, not typed.
    const src = readFileSync("src/app/(public)/page.tsx", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(src).not.toMatch(/842|1,?082/);
  });

  it("leads on Start reading, then the PDFs, Practice, Flashcards and Exams", async () => {
    const html = renderToStaticMarkup(await Home());
    expect(html).toContain('<a class="pubbtn" href="/mpre/chapters">Start reading</a>');
    expect(html).toContain('<a class="pubbtn pubbtn-quiet" href="/mpre/downloads">Download the ten PDFs</a>');
    const go = /<p class="homego">([\s\S]*?)<\/p>/.exec(html)![1];
    expect([...go.matchAll(/href="([^"]+)"[^>]*>([^<]+)/g)].map((m) => [m[1], m[2]])).toEqual([
      ["/mpre/practice", "Practice"],
      ["/mpre/practice/cards", "Flashcards"],
      ["/mpre/exams", "Exams"],
    ]);
  });

  it("carries bank question 569 word for word, unanswered", async () => {
    const q = getQuestionsByTier("mpre", "bank").find((x) => x.id === "bank-0569")!;
    const html = renderToStaticMarkup(await Home());
    const card = html.slice(html.indexOf('class="hometry"'));
    expect(text(card)).toContain("Chapter 13 · Rule 3.3(a)(3)");
    expect(text(card)).toContain(q.stem.trim());
    for (const letter of ["A", "B", "C", "D"]) expect(text(card)).toContain(q.options[letter]);
    expect(card).not.toContain("is right");
    expect(card).not.toContain("1 of 1");
  });

  // The signed-out copy is kept at the edge and handed to every visitor.
  it("asks nobody who is signed in, and so stays a page that can be kept", async () => {
    cookieNames = ["obr-theme", "obr-shell"];
    await Home();
    expect(asked).not.toHaveBeenCalled();
    expect(readingPages(["mpre"]).some((re) => re.test("/"))).toBe(true);
  });
});

describe("the front page, signed in", () => {
  it("asks once, and is the same page", async () => {
    const out = renderToStaticMarkup(await Home());
    cookieNames = ["sb-abcdefgh-auth-token"];
    expect(renderToStaticMarkup(await Home())).toBe(out);
    expect(asked).toHaveBeenCalledTimes(1);
  });
});
