// @vitest-environment jsdom

/**
 * A visitor finds their place again (W8 in the December audit).
 *
 * The first answers a browser keeps for a later account also say where a
 * round or a mixed set was left: it opens at its first question with no kept
 * answer, says so, and offers "Start again"; with every question answered it
 * opens on its score. The server's page is the same for everybody, and nothing
 * here writes anything new. The Practice list's counts are in
 * `visitor-rounds.test.tsx`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import {
  keptRun,
  rememberVisitorAnswer,
  VISITOR_ANSWERS_KEY,
} from "@/lib/visitor-answers";
import { Runner, type RunnerProps } from "@/components/practice/Runner";
import { getRound } from "@/lib/content/practice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  usePathname: () => "/mpre/practice/rounds/1",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}));

const questions = getRound("mpre", 1).slice(0, 4);
const wrongFor = (i: number) => (questions[i].answer === "A" ? "B" : "A");

/** Keep an answer to question `i`, right or wrong. */
function keep(i: number, right: boolean, mode: "round" | "mixed" | "inline" = "round") {
  rememberVisitorAnswer({
    course: "mpre",
    questionId: questions[i].id,
    chosen: right ? questions[i].answer : wrongFor(i),
    mode,
  });
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;

const run = (props: Partial<RunnerProps> = {}) => (
  <Runner
    course="mpre"
    mode="round"
    name="Round 1"
    rail={{ kicker: "Round 1", name: "Confidentiality", note: "note" }}
    questions={questions}
    signedIn={false}
    backHref="/mpre/practice"
    missesHref="/mpre/practice/misses"
    {...props}
  />
);

function mount(node: React.ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(node));
}

function unmount() {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
}

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  unmount();
  vi.restoreAllMocks();
});

const words = (sel: string) => container!.querySelector(sel)?.textContent ?? null;
const line = () => words(".run-kept [role=status]");
const button = (text: string) =>
  [...container!.querySelectorAll("button")].find((b) => b.textContent === text) ?? null;

async function click(el: Element | null) {
  await act(async () => {
    el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}
async function answer() {
  await click(container!.querySelector(".qp-choices button"));
  await click(button("Check"));
}

function blockStorage() {
  for (const m of ["getItem", "setItem"] as const)
    vi.spyOn(Storage.prototype, m).mockImplementation(() => {
      throw new Error("SecurityError");
    });
}

describe("a round opened again", () => {
  it("starts at the first question with no kept answer, says so, and keeps the score", () => {
    keep(0, true);
    keep(1, false);
    mount(run());
    expect(words(".run-pos")).toBe("3 of 4 · 1 correct");
    expect(line()).toBe("You have answered 2 of these questions before, so this starts at question 3.");
    expect(button("Start again")).not.toBeNull();
    expect(container!.querySelector(".run-prog")!.getAttribute("aria-valuenow")).toBe("2");
    // The question on screen is not answered.
    expect(container!.querySelector(".qp-row-correct")).toBeNull();
  });

  it("does so after a real reload: answer two, leave, come back", async () => {
    mount(run());
    expect(line()).toBeNull();
    await answer();
    await click(button("Next question"));
    // The answers this run writes do not start it over when its page redraws.
    act(() => root!.render(run()));
    expect(words(".run-pos")).toMatch(/^2 of 4/);
    await answer();
    unmount();
    mount(run());
    expect(words(".run-pos")).toMatch(/^3 of 4/);
  });

  it("drops the line with the card it opened on, not while that card is being read", async () => {
    keep(0, true);
    mount(run());
    await answer();
    expect(line()).not.toBeNull();
    await click(button("Next question"));
    expect(line()).toBeNull();
  });

  it("opens at the gap, and shows a later question already answered as answered", async () => {
    // A mixed set or the front page can answer a question out of order.
    keep(0, true);
    keep(2, false, "mixed");
    mount(run());
    expect(words(".run-pos")).toBe("2 of 4 · 1 correct");
    await answer();
    await click(button("Next question"));
    expect(words(".run-pos")).toMatch(/^3 of 4/);
    expect(container!.querySelector(".qp-row-chosen-wrong")).not.toBeNull();
  });

  it("says only that some are answered when the first question is still to do", () => {
    keep(2, true, "inline");
    mount(run());
    expect(words(".run-pos")).toMatch(/^1 of 4/);
    expect(line()).toBe("You have answered 1 of these questions before.");
  });

  it("works the same for a mixed set", () => {
    keep(0, true, "mixed");
    mount(run({ mode: "mixed", name: "Conflicts" }));
    expect(words(".run-pos")).toMatch(/^2 of 4/);
  });

  it("shows the score when every question has a kept answer", async () => {
    [true, false, true, true].forEach((right, i) => keep(i, right));
    mount(run());
    expect(words(".run-end-lab")).toBe("Round 1 complete");
    expect(words(".run-score")).toBe("3 of 4 correct");
    expect(button("Drill the 1 you missed here")).not.toBeNull();
    await click(button("Start again"));
    expect(words(".run-pos")).toBe("1 of 4");
    expect(words(".run-rail-kick")).toBe("Round 1 · second pass");
  });
});

describe("Start again", () => {
  it("clears the screen from question 1 and leaves the kept answers as they were", async () => {
    keep(0, false);
    keep(1, true);
    const before = window.localStorage.getItem(VISITOR_ANSWERS_KEY);
    mount(run());
    await click(button("Start again"));
    expect(words(".run-pos")).toBe("1 of 4");
    // The button pressed is gone; the focus is on the place, not on nothing.
    expect(document.activeElement).toBe(container!.querySelector(".run-pos"));
    expect(line()).toBeNull();
    expect(container!.querySelector(".qp-row-correct")).toBeNull();
    expect(window.localStorage.getItem(VISITOR_ANSWERS_KEY)).toBe(before);

    // A different letter this time: the first one stays the one kept.
    await click(
      [...container!.querySelectorAll(".qp-choices button")][
        "ABCD".indexOf(questions[0].answer)
      ],
    );
    await click(button("Check"));
    expect(words(".run-pos")).toBe("1 of 4 · 1 correct");
    expect(window.localStorage.getItem(VISITOR_ANSWERS_KEY)).toBe(before);
    expect(window.localStorage.length).toBe(1);
  });
});

describe("when there is nothing to go by", () => {
  const asNew = () => {
    expect(words(".run-pos")).toBe("1 of 4");
    expect(line()).toBeNull();
  };

  it("storage blocked", () => {
    blockStorage();
    mount(run());
    asNew();
  });

  it("a store edited by hand, or written for questions that are gone", () => {
    window.localStorage.setItem(VISITOR_ANSWERS_KEY, '{"0":');
    mount(run());
    asNew();
    unmount();
    const old = { course: "mpre", questionId: "bank-gone", chosen: "A", mode: "round", at: 1 };
    window.localStorage.setItem(
      VISITOR_ANSWERS_KEY,
      JSON.stringify([old, { ...old, questionId: "__proto__" }, { ...old, questionId: questions[0].id, chosen: "Z" }]),
    );
    mount(run());
    asNew();
  });

  it("another course's answers", () => {
    rememberVisitorAnswer({ course: "other", questionId: questions[0].id, chosen: "A", mode: "round" });
    mount(run());
    asNew();
  });

  it("a signed-in reader, whose place is the account's", () => {
    keep(0, true);
    keep(1, true);
    mount(run({ signedIn: true, startAt: 1, initialAnswers: {} }));
    expect(words(".run-pos")).toBe("2 of 4");
    expect(line()).toBeNull();
  });

  it("a letter the question does not offer counts for nothing", () => {
    const kept = [{ course: "mpre", questionId: "q", chosen: "D", mode: "round" as const, at: 1 }];
    expect(keptRun(kept, [{ id: "q", answer: "A", options: { A: "", B: "" } }])).toBeNull();
  });
});

describe("the server's page", () => {
  it("is the same whatever this browser kept, and the place comes in without a hydration complaint", () => {
    const fresh = renderToString(run());
    keep(0, true);
    expect(renderToString(run())).toBe(fresh);
    container = document.createElement("div");
    container.innerHTML = fresh;
    document.body.appendChild(container);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    act(() => {
      root = hydrateRoot(container!, run());
    });
    expect(errors).not.toHaveBeenCalled();
    expect(words(".run-pos")).toBe("2 of 4 · 1 correct");
  });
});
