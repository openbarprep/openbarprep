/**
 * The ways on for a visitor, on the course page, the practice page and a
 * round (W3, W11 and W13 in the December audit).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { memoryRepo } from "@/lib/study/repo";

let signedIn = false;
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [] }) }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/mpre/practice",
  useRouter: () => ({ push() {}, refresh() {} }),
  notFound: () => {
    throw new Error("not found");
  },
  redirect: () => {
    throw new Error("redirect");
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  currentUser: async () => (signedIn ? { id: "11111111-1111-4111-8111-111111111111" } : null),
  hasSupabaseSession: () => signedIn,
  supabaseServer: async () => ({}),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/study/repo", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/study/repo")>();
  return { ...actual, drizzleRepo: () => memoryRepo() };
});

const { default: PracticeHub } = await import("@/app/(study)/[course]/practice/page");
const { default: Round } = await import("@/app/(study)/[course]/practice/rounds/[r]/page");
const { default: CoursePage } = await import("@/app/(public)/[course]/page");

const course = "mpre";
const hub = async () => renderToStaticMarkup(await PracticeHub({ params: Promise.resolve({ course }) }));
const round = async () => renderToStaticMarkup(await Round({ params: Promise.resolve({ course, r: "1" }) }));
const words = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");

beforeEach(() => {
  signedIn = false;
});

describe("'in your plan'", () => {
  it("is not said to a visitor, on the list or in the round", async () => {
    for (const html of [await hub(), await round()]) {
      expect(words(html)).toContain("try it after chapter 7");
      expect(words(html)).not.toContain("in your plan");
    }
  });

  it("is still said to a reader", async () => {
    signedIn = true;
    for (const html of [await hub(), await round()])
      expect(words(html)).toContain("try it after chapter 7 in your plan");
  });
});

it("the practice page links the flashcards above its first round", async () => {
  const html = await hub();
  const link = html.indexOf('href="/mpre/practice/cards"');
  expect(link).toBeGreaterThan(-1);
  expect(link).toBeLessThan(html.indexOf('href="/mpre/practice/rounds/1"'));
});

it("the course page leads to a question, Practice, Flashcards and Exams", async () => {
  const html = renderToStaticMarkup(await CoursePage({ params: Promise.resolve({ course }) }));
  const links = [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => `${m[2]} -> ${m[1]}`);
  expect(links).toEqual(
    expect.arrayContaining([
      "Start reading -> /mpre/chapters",
      "Try a practice question -> /mpre/practice/rounds/1",
      "Practice -> /mpre/practice",
      "Flashcards -> /mpre/practice/cards",
      "Exams -> /mpre/exams",
    ]),
  );
});
