// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QuestionPlayer } from "@/components/practice/QuestionPlayer";
import { getQuestions } from "@/lib/content/loaders";

/**
 * F2-10 in the October audit: after Check, the keyboard focus fell to the
 * page body, because the Check button it was on is taken off the page. It
 * now lands on the explanation, the next thing to read.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const questions = getQuestions("mpre", 7, "7.1");

let root: Root | null = null;
let box: HTMLDivElement | null = null;

function mount() {
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
  act(() => root!.render(<QuestionPlayer questions={questions} mode="inline" signedIn={false} />));
  return box;
}

function button(name: string): HTMLButtonElement {
  const found = [...box!.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
  if (!found) throw new Error(`no button ${name}`);
  return found;
}

afterEach(() => {
  act(() => root?.unmount());
  box?.remove();
  root = null;
  box = null;
});

describe("focus after Check", () => {
  it("moves from the Check button to the explanation", () => {
    const el = mount();
    act(() => el.querySelector<HTMLButtonElement>('[role="radio"]')!.click());
    const check = button("Check");
    check.focus();
    expect(document.activeElement).toBe(check);
    act(() => check.click());
    const expl = el.querySelector(".qp-expl");
    expect(expl).not.toBeNull();
    expect(document.activeElement).toBe(expl);
    expect(expl!.getAttribute("tabindex")).toBe("-1");
    // And the next stop after it is the way on.
    expect(button("Next question")).toBeTruthy();
  });

  it("leaves the focus alone when the check came from outside the card", () => {
    const el = mount();
    const outside = document.createElement("button");
    document.body.appendChild(outside);
    outside.focus();
    act(() => el.querySelector<HTMLButtonElement>('[role="radio"]')!.click());
    // A click does not move focus in jsdom, so it is still outside.
    outside.focus();
    act(() => button("Check").click());
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });
});
