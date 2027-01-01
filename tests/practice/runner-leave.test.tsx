// @vitest-environment jsdom

import { describe, it, expect, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { leaveMessage, Runner, type RunnerProps } from "@/components/practice/Runner";
import { getRound } from "@/lib/content/practice";

/**
 * The leave-confirm dialog (B4 in the pre-beta audit), driven through
 * clicks the way `runner-finish.test.tsx` drives the finishing sequence —
 * `renderToStaticMarkup` cannot click anything, and what is under test here
 * (which words print, and where focus goes) only exists after a click.
 *
 * Three things a reviewer asked for once the static half shipped: the words
 * name the round or the set rather than always saying "round"; a drill (no
 * session to resume — see `Runner.tsx`'s own comment on `run` in `onAnswer`)
 * does not promise the sitting can be picked up later; and focus goes to
 * Stay when the confirm opens; and back to the control that opened it when
 * the confirm closes, so a keyboard or screen-reader reader is not dropped
 * on the document body either way.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const questions = getRound("mpre", 1).slice(0, 2);

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(props: Partial<RunnerProps> = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <Runner
        course="mpre"
        mode="round"
        name="Round 1"
        rail={{ kicker: "Round 1", name: "Confidentiality", note: "read first" }}
        questions={questions}
        signedIn
        sessionId="6f1d2c3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f"
        runRef="1"
        backHref="/mpre/practice"
        missesHref="/mpre/practice/misses"
        {...props}
      />,
    );
  });
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  // A visitor's answers are kept in this browser (F3-08); each test starts
  // with none kept.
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
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

async function answerOne() {
  const row = container!.querySelector(".qp-choices button")!;
  await click(row);
  await click(button("Check"));
}

describe("Runner, the leave confirm", () => {
  it("names the round, not the set, in round mode", async () => {
    mount({ mode: "round" });
    await answerOne();
    await click(button("Leave the round"));
    expect(container!.querySelector(".run-leave-msg")!.textContent).toContain(
      "pick this round up later",
    );
    expect(
      container!.querySelector('[role="group"]')!.getAttribute("aria-label"),
    ).toBe("Leave the round?");
  });

  it("names the set, not the round, in mixed mode", async () => {
    mount({ mode: "mixed" });
    await answerOne();
    await click(button("Leave the set"));
    expect(container!.querySelector(".run-leave-msg")!.textContent).toContain(
      "pick this set up later",
    );
    expect(
      container!.querySelector('[role="group"]')!.getAttribute("aria-label"),
    ).toBe("Leave the set?");
  });

  /**
   * `leaveMessage` on its own: the current UI never reaches signed-in AND
   * drilling in one screen (`RunEnd` only wires its drill button for a
   * visitor — a signed-in reader's equivalent is the misses queue, a
   * different screen), so this is a plain function call rather than a click
   * sequence. See the function's own comment in `Runner.tsx`.
   */
  it("leaveMessage: says the answers are saved, but not that the sitting can be resumed, in a drill", () => {
    expect(
      leaveMessage({ signedIn: true, drill: true, leaveNoun: "round" }),
    ).toBe("Your answers are saved.");
    expect(
      leaveMessage({ signedIn: true, drill: false, leaveNoun: "round" }),
    ).toBe("Your answers are saved; you can pick this round up later.");
    expect(
      leaveMessage({ signedIn: true, drill: false, leaveNoun: "set" }),
    ).toBe("Your answers are saved; you can pick this set up later.");
    expect(
      leaveMessage({ signedIn: false, drill: true, leaveNoun: "round" }),
    ).toBe("Leave? Your answers in this sitting are not saved.");
  });

  it("leaveMessage: tells a visitor what this browser kept", () => {
    const visitor = { signedIn: false, drill: false };
    expect(leaveMessage({ ...visitor, leaveNoun: "round", kept: "all" })).toBe(
      "Your answers are kept in this browser; you can pick this round up later.",
    );
    expect(leaveMessage({ ...visitor, leaveNoun: "set", kept: "all" })).toBe(
      "Your answers are kept in this browser; you can pick this set up later.",
    );
    // Begun again, or a drill: only first answers are kept.
    const notThisTry =
      "Leave? This browser keeps your first answer to each question, not this new try.";
    expect(leaveMessage({ ...visitor, leaveNoun: "round", kept: "all", again: true })).toBe(notThisTry);
    expect(leaveMessage({ ...visitor, drill: true, leaveNoun: "round", kept: "all" })).toBe(notThisTry);
    expect(leaveMessage({ ...visitor, leaveNoun: "round", kept: "some" })).toBe(
      "Leave? Some of your answers in this sitting are not saved.",
    );
    expect(leaveMessage({ ...visitor, leaveNoun: "round", kept: "none" })).toBe(
      "Leave? Your answers in this sitting are not saved.",
    );
  });

  it("tells a visitor their answers are kept in this browser and the round can be picked up", async () => {
    mount({ signedIn: false });
    await answerOne();
    await click(button("Leave the round"));
    expect(container!.querySelector(".run-leave-msg")!.textContent).toBe("Your answers are kept in this browser; you can pick this round up later.");
  });

  it("tells a visitor their answers are not saved when the browser keeps nothing", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    mount({ signedIn: false });
    await answerOne();
    await click(button("Leave the round"));
    expect(container!.querySelector(".run-leave-msg")!.textContent).toBe(
      "Leave? Your answers in this sitting are not saved.",
    );
  });

  it("moves focus to Stay when the confirm opens, and back to Leave when it closes", async () => {
    mount();
    await answerOne();
    const trigger = button("Leave the round");
    await click(trigger);

    const stay = button("Stay");
    expect(document.activeElement).toBe(stay);

    await click(stay);
    expect(container!.querySelector(".run-leave-ask")).toBeNull();
    expect(document.activeElement).toBe(button("Leave the round"));
  });
});
