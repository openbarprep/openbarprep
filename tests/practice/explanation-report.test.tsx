import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Explanation, reportHref } from "@/components/practice/Explanation";
import type { Question } from "@/lib/content/questions";

/**
 * The report link under the four reasons (7 Nov 2026, the owner's wording):
 * an email to the course's contact, with the question's id already in it.
 */

const question: Question = {
  id: "bank-0001",
  chapter: "09-ch07.md",
  section: "7.1",
  stem: "Stem.",
  options: { A: "a", B: "b", C: "c", D: "d" },
  answer: "B",
  why_right: "Right.",
  why_wrong: { A: "No.", C: "No.", D: "No." },
};

describe("the report link under an explanation", () => {
  it("prints the owner's words, after the reasons", () => {
    const html = renderToStaticMarkup(<Explanation question={question} chosen="A" />);
    expect(html).toContain(">Report a problem with this question</a>");
    expect(html.lastIndexOf("Why")).toBeLessThan(html.indexOf("Report a problem"));
  });

  it("mails the contact address with the question's id in the subject and body", () => {
    const href = reportHref("bank-0001");
    expect(href.startsWith("mailto:hello@openbarprep.com?")).toBe(true);
    const params = new URLSearchParams(href.slice(href.indexOf("?") + 1));
    expect(params.get("subject")).toBe("Problem with question bank-0001");
    expect(params.get("body")).toBe("Question: bank-0001\n\nWhat looks wrong:\n");
  });

  it("uses the same address as the course manifest", async () => {
    const { loadManifest } = await import("@/lib/content/course");
    expect(reportHref("x")).toContain(`mailto:${loadManifest("mpre").contact}?`);
  });
});
