// @vitest-environment jsdom

/**
 * The Practice list for a visitor (W8 in the December audit): each round's row
 * counts the answers this browser kept, in the words and the bar a signed-in
 * reader gets. The server's rows carry no counts and are the same for everybody.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { rememberVisitorAnswer } from "@/lib/visitor-answers";
import { VisitorRounds } from "@/components/practice/VisitorRounds";
import { readRoundKey, roundKey } from "@/components/practice/RoundRow";
import { getRound, getRounds } from "@/lib/content/practice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.restoreAllMocks();
});

/** Keep an answer to question `i` of round 1, right or wrong. */
function keep(i: number, right: boolean) {
  const q = getRound("mpre", 1)[i];
  const wrong = q.answer === "A" ? "B" : "A";
  rememberVisitorAnswer({ course: "mpre", questionId: q.id, chosen: right ? q.answer : wrong, mode: "round" });
}

function mount(node: React.ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(node));
}

describe("the Practice list", () => {
  const rounds = getRounds("mpre").map((r) => ({ ...r, key: roundKey(getRound("mpre", r.n)) }));
  const list = <VisitorRounds course="mpre" base="/mpre/practice" rounds={rounds} />;
  const row = (n: number) => container!.querySelector(`a[href="/mpre/practice/rounds/${n}"]`)!;

  it("reads back every question and answer it is sent", () => {
    for (const r of rounds) {
      const back = readRoundKey(r.key);
      expect(back).toHaveLength(r.count);
      expect(back).toEqual(getRound("mpre", r.n).map(({ id, answer }) => ({ id, answer })));
    }
  });

  it("counts what this browser kept, in the words and the bar a signed-in reader gets", () => {
    const html = renderToString(list);
    keep(0, true);
    keep(1, false);
    expect(renderToString(list)).toBe(html);
    expect(html).not.toContain("prac-prog");

    container = document.createElement("div");
    container.innerHTML = html;
    document.body.appendChild(container);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    act(() => {
      root = hydrateRoot(container!, list);
    });
    expect(errors).not.toHaveBeenCalled();
    expect(row(1).querySelector(".prac-f3")!.textContent).toBe("2 of 61 · 1 correct");
    expect(row(1).querySelector("[role=progressbar]")!.getAttribute("aria-valuenow")).toBe("2");
    expect(row(2).querySelector(".prac-f3")).toBeNull();
    expect(row(2).querySelector("[role=progressbar]")).toBeNull();
  });

  it("calls a round done when all of it is answered", () => {
    const eight = getRound("mpre", 8);
    for (const q of eight)
      rememberVisitorAnswer({ course: "mpre", questionId: q.id, chosen: q.answer, mode: "round" });
    mount(list);
    expect(row(8).querySelector(".prac-f3")!.textContent).toBe(`done · ${eight.length} of ${eight.length} correct`);
  });

  it("shows plain rows with nothing kept, or storage blocked", () => {
    mount(list);
    const plain = () => {
      expect(container!.querySelectorAll("a.prac-row")).toHaveLength(rounds.length);
      expect(container!.querySelector(".prac-f3")).toBeNull();
    };
    plain();
    act(() => root!.unmount());
    container!.remove();
    keep(0, true);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    mount(list);
    plain();
  });
});
