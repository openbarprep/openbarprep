// @vitest-environment jsdom

/**
 * F3-09 in the October audit: a visitor's round in progress was lost without
 * a word to the tab bar, a reload or closing the tab. While leaving would
 * lose something, closing or reloading asks the browser's own "Leave site?"
 * question (`beforeunload`), and a link to another page asks the round's own
 * leave sentence. The round's own Leave is never asked twice.
 *
 * Since W8 in the December audit a visitor's first time through a round is
 * picked up from this browser, so leaving it loses nothing and nothing is
 * asked; a round begun again is not kept, and an answer the browser would not
 * keep is lost, so both still ask. A signed-in reader is asked nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Runner, type RunnerProps } from "@/components/practice/Runner";
import { rememberVisitorAnswer } from "@/lib/visitor-answers";
import { getRound } from "@/lib/content/practice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  usePathname: () => "/mpre/practice/rounds/1",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}));

const questions = getRound("mpre", 1).slice(0, 2);

let container: HTMLDivElement | null = null;
let root: Root | null = null;
let elsewhere: HTMLAnchorElement | null = null;
const confirm = vi.fn(() => false);

function mount(props: Partial<RunnerProps> = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  // A link outside the round, the way the tab bar's links are.
  elsewhere = document.createElement("a");
  elsewhere.href = "/mpre/today";
  elsewhere.textContent = "Today";
  document.body.appendChild(elsewhere);
  root = createRoot(container);
  act(() => {
    root!.render(
      <Runner
        course="mpre"
        mode="round"
        name="Round 1"
        rail={{ kicker: "Round 1", name: "Confidentiality", note: "read first" }}
        questions={questions}
        signedIn={false}
        backHref="/mpre/practice"
        missesHref="/mpre/practice/misses"
        {...props}
      />,
    );
  });
}

beforeEach(() => {
  confirm.mockReset();
  confirm.mockReturnValue(false);
  window.confirm = confirm;
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  elsewhere?.remove();
  root = null;
  container = null;
  vi.restoreAllMocks();
  window.localStorage.clear();
});

function button(startsWith: string): HTMLButtonElement {
  const found = [...container!.querySelectorAll("button")].find((b) =>
    (b.textContent ?? "").trim().startsWith(startsWith),
  );
  if (!found) throw new Error(`no button starting "${startsWith}" on screen`);
  return found;
}

async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
  });
}

async function answerOne() {
  await click(container!.querySelector(".qp-choices button")!);
  await click(button("Check"));
}

/** A round this visitor has been in before, begun again, with one answer. */
async function answerOneAgain() {
  rememberVisitorAnswer({ course: "mpre", questionId: questions[0].id, chosen: "A", mode: "round" });
  mount();
  await click(button("Start again"));
  await answerOne();
}

/** Fire `beforeunload` and say whether the page asked to stay. */
function unloadAsks(): boolean {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}

/** Click a link and say whether the click was stopped. */
function clickStopped(a: Element): boolean {
  const e = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
  act(() => {
    a.dispatchEvent(e);
  });
  return e.defaultPrevented;
}

describe("a visitor's round and leaving the page", () => {
  it("asks nothing before anything is answered", () => {
    mount();
    expect(unloadAsks()).toBe(false);
    expect(clickStopped(elsewhere!)).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks nothing the first time through: the round is picked up from this browser", async () => {
    mount();
    await answerOne();
    expect(unloadAsks()).toBe(false);
    expect(clickStopped(elsewhere!)).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks nothing of a round picked up, before or after the next answer", async () => {
    rememberVisitorAnswer({ course: "mpre", questionId: questions[0].id, chosen: "A", mode: "round" });
    mount();
    expect(unloadAsks()).toBe(false);
    await answerOne();
    expect(unloadAsks()).toBe(false);
  });

  it("asks the browser's own question on close or reload of a round begun again", async () => {
    await answerOneAgain();
    expect(unloadAsks()).toBe(true);
  });

  it("asks the round's leave sentence on a link to another page, and stays if told to", async () => {
    await answerOneAgain();
    expect(clickStopped(elsewhere!)).toBe(true);
    expect(confirm).toHaveBeenCalledWith(
      "Leave? This browser keeps your first answer to each question, not this new try.",
    );
  });

  it("says the answers are not saved when the browser keeps nothing", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    mount();
    await answerOne();
    expect(clickStopped(elsewhere!)).toBe(true);
    expect(confirm).toHaveBeenCalledWith("Leave? Your answers in this sitting are not saved.");
  });

  it("lets the link go when the reader says leave", async () => {
    await answerOneAgain();
    confirm.mockReturnValue(true);
    expect(clickStopped(elsewhere!)).toBe(false);
  });

  it("does not ask twice through the round's own Leave", async () => {
    await answerOneAgain();
    await click(button("Leave the round"));
    const leave = container!.querySelector("a[data-run-leave]")!;
    expect(leave.textContent).toBe("Leave");
    clickStopped(leave);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks a signed-in reader nothing: their answers are saved as they go", async () => {
    mount({ signedIn: true, onRecord: async () => ({ ok: true, correct: true }) });
    await answerOne();
    expect(unloadAsks()).toBe(false);
    expect(clickStopped(elsewhere!)).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("stops asking once the round is gone from the page", async () => {
    await answerOneAgain();
    act(() => root!.unmount());
    root = null;
    expect(unloadAsks()).toBe(false);
  });
});
