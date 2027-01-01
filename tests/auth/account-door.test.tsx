/**
 * `/account`, where the middleware sends a visitor who asked for a page that
 * needs an account (W2 in the December audit). It says what that page is for
 * and offers a free account first and sign-in second.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { doorFor } from "@/lib/account-door";
import AccountDoor, { metadata } from "@/app/(auth)/account/page";
import { t } from "@/lib/messages";

async function render(next?: string | string[]): Promise<string> {
  return renderToStaticMarkup(await AccountDoor({ searchParams: Promise.resolve({ next }) }));
}

const links = (html: string) =>
  [...html.matchAll(/href="([^"]*)"[^>]*>([^<]*)</g)].map((m) => [m[2], m[1].replaceAll("&amp;", "&")]);

describe("/account", () => {
  it.each([
    ["/mpre/today", "nav.today", "door.today"],
    ["/mpre/progress", "nav.progress", "door.progress"],
    ["/mpre/settings", "nav.settings", "door.settings"],
    ["/mpre/start", "door.startTitle", "door.start"],
    ["/mpre/exams/1", "nav.exams", "door.exams"],
    ["/mpre/exams/1/results?session=abc", "nav.exams", "door.exams"],
  ] as const)("%s: says what the page is for, then the two ways in", async (next, title, what) => {
    const html = await render(next);
    expect(html).toContain(`>${t(title)}</h1>`);
    expect(html).toContain(t(what));
    const back = encodeURIComponent(next);
    expect(links(html)).toEqual([
      ["Create a free account", `/sign-up?next=${back}`],
      ["Sign in", `/sign-in?next=${back}`],
    ]);
  });

  it("still offers both ways in with no page named, or one that is not ours", async () => {
    for (const next of [undefined, "", "https://evil.example/mpre/today", "//evil.example/x/today", ["/a/today", "/b"]]) {
      const html = await render(next);
      expect(html).toContain(`>${t("door.metaTitle")}</h1>`);
      expect(links(html)).toEqual([
        ["Create a free account", "/sign-up"],
        ["Sign in", "/sign-in"],
      ]);
      expect(html).not.toContain("evil");
    }
  });

  it("names a page only by its whole word", () => {
    expect(doorFor("/mpre/today?x=1").title).toBe("nav.today");
    expect(doorFor("/mpre/today-help").title).toBe("door.metaTitle");
    expect(doorFor("/today").title).toBe("door.metaTitle");
  });

  it("is kept out of search", () => {
    expect(metadata.robots).toEqual({ index: false });
  });
});
