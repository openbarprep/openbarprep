// @vitest-environment jsdom

/**
 * The question card where it stands alone, on the front page: it is worked and
 * marked with no account, the answer is kept in the browser like any other,
 * and what follows it is the way to more questions rather than "Done".
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import Link from "next/link";
import { InlineQuestions } from "@/components/practice/InlineQuestions";
import { getQuestionsByTier } from "@/lib/content/loaders";
import { readVisitorAnswers } from "@/lib/visitor-answers";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const question = getQuestionsByTier("mpre", "bank").find((q) => q.id === "bank-0569")!;
let root: Root;
let box: HTMLDivElement;

beforeEach(() => {
  window.localStorage.clear();
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
  act(() =>
    root.render(
      <InlineQuestions
        course="mpre"
        questions={[question]}
        signedIn={false}
        place="Chapter 13"
        after={<Link href="/mpre/practice">More practice questions</Link>}
      />,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});

const press = (key: string, on: Element = document.body) =>
  act(() => {
    on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });

describe("a card that stands alone", () => {
  it("says where the question is from, not where it is in a list of one", () => {
    expect(box.querySelector(".qp-lab")!.textContent).toBe("Chapter 13 · Rule 3.3(a)(3)");
  });

  it("marks the answer, explains all four, and leads on instead of ending", () => {
    act(() => box.querySelectorAll<HTMLButtonElement>('[role="radio"]')[1].click());
    act(() => box.querySelector<HTMLButtonElement>(".qp-check")!.click());
    expect(box.querySelectorAll(".qp-eh")).toHaveLength(4);
    expect(box.querySelector(".qp-row-correct .qp-ltr")!.textContent).toBe(question.answer);
    expect(box.textContent).toContain("More practice questions");
    expect(box.textContent).not.toContain("Done");
    // N is "next question", and there is none.
    press("n");
    expect(box.textContent).not.toContain("1 of 1 answered");
    expect(readVisitorAnswers()).toMatchObject([
      { course: "mpre", questionId: "bank-0569", chosen: "B", mode: "inline" },
    ]);
  });

  // The front page has links beside the card. Enter on one follows it.
  it("leaves Enter to a link that holds the focus", () => {
    // On screen, which jsdom cannot measure: the number keys ask.
    box.querySelector<HTMLElement>(".qp")!.getBoundingClientRect = () => ({ top: 0, bottom: 400 }) as DOMRect;
    press("1");
    expect(box.querySelector('[aria-checked="true"] .qp-ltr')!.textContent).toBe("A");
    const link = document.createElement("a");
    link.href = "/mpre/exams";
    document.body.appendChild(link);
    press("Enter", link);
    expect(box.querySelector(".qp-expl")).toBeNull();
    press("Enter");
    expect(box.querySelector(".qp-expl")).not.toBeNull();
    link.remove();
  });
});
