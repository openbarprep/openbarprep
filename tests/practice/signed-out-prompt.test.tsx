// @vitest-environment jsdom

/**
 * F3-17 in the October audit: a page loaded signed in whose next save comes
 * back "no user" (the session ran out, or the reader signed out in another
 * tab) used to offer "Create a free account" to someone who has one. Now it
 * says "You have been signed out. Sign in again to keep saving." with a
 * sign-in link that comes back to this page. And the leave confirm's
 * sentence follows whether the last save worked, rather than always saying
 * the answers are saved.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { leaveMessage, Runner, type RunnerProps } from "@/components/practice/Runner";
import { CardPlayer } from "@/components/practice/CardPlayer";
import { getCards, getRound } from "@/lib/content/practice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  usePathname: () => "/mpre/practice/rounds/1",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}));

const questions = getRound("mpre", 1).slice(0, 3);
const SIGNED_OUT = "You have been signed out. Sign in again to keep saving.";

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(node: React.ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(node);
  });
}

function runner(props: Partial<RunnerProps> = {}) {
  mount(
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
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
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
  await click(container!.querySelector(".qp-choices button")!);
  await click(button("Check"));
}

const link = (text: string) =>
  [...container!.querySelectorAll("a")].find((a) => a.textContent === text) ?? null;

describe("signed in, and the server says no one is", () => {
  it("says the reader was signed out, with a sign-in link back to this page", async () => {
    runner({ onRecord: async () => ({ ok: false, needsAccount: true }) });
    await answerOne();
    const a = link(SIGNED_OUT);
    expect(a).not.toBeNull();
    expect(a!.getAttribute("href")).toBe("/sign-in?next=%2Fmpre%2Fpractice%2Frounds%2F1");
    expect(container!.textContent).not.toContain("Create a free account");
  });

  it("still offers a visitor the account, not a sign-in", async () => {
    runner({ signedIn: false, sessionId: null });
    await answerOne();
    expect(link("Create a free account to keep your progress.")).not.toBeNull();
    expect(link(SIGNED_OUT)).toBeNull();
  });

  it("says the same under a flashcard whose rating came back with no one signed in", async () => {
    mount(
      <CardPlayer
        course="mpre"
        cards={getCards("mpre", 7)}
        signedIn
        onRate={async () => ({ ok: false, needsAccount: true })}
        hubHref="/mpre/practice/cards"
      />,
    );
    await click(button("Show the answer"));
    await click(container!.querySelector(".cp-rate")!);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(link(SIGNED_OUT)).not.toBeNull();
    expect(link("Create a free account to save your card ratings from now on.")).toBeNull();
    expect(link("Create a free account to keep your progress.")).toBeNull();
  });

  it("offers a visitor under a flashcard the account for ratings from now on", async () => {
    mount(
      <CardPlayer
        course="mpre"
        cards={getCards("mpre", 7)}
        signedIn={false}
        onRate={async () => ({ ok: false, needsAccount: true })}
        hubHref="/mpre/practice/cards"
      />,
    );
    await click(button("Show the answer"));
    await click(container!.querySelector(".cp-rate")!);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    // Ratings are not kept in the browser, so the questions' "keep your
    // progress" would promise more than happens.
    expect(link("Create a free account to save your card ratings from now on.")).not.toBeNull();
    expect(link("Create a free account to keep your progress.")).toBeNull();
  });
});

describe("the leave sentence follows the last save", () => {
  it("says the last answer was not saved when its save failed", async () => {
    runner({ onRecord: async () => ({ ok: false }) });
    await answerOne();
    await click(button("Leave the round"));
    expect(container!.querySelector(".run-leave-msg")!.textContent).toBe(
      "Leave? Your last answer was not saved.",
    );
  });

  it("says the same when the reader has been signed out", async () => {
    runner({ onRecord: async () => ({ ok: false, needsAccount: true }) });
    await answerOne();
    await click(button("Leave the round"));
    expect(container!.querySelector(".run-leave-msg")!.textContent).toBe(
      "Leave? Your last answer was not saved.",
    );
  });

  it("says the answers are saved when the last save worked", async () => {
    runner({ onRecord: async () => ({ ok: true, correct: true }) });
    await answerOne();
    await click(button("Leave the round"));
    expect(container!.querySelector(".run-leave-msg")!.textContent).toContain(
      "Your answers are saved",
    );
  });

  it("leaveMessage on its own", () => {
    expect(
      leaveMessage({ signedIn: true, drill: false, leaveNoun: "set", lastSaved: false }),
    ).toBe("Leave? Your last answer was not saved.");
    expect(leaveMessage({ signedIn: true, drill: false, leaveNoun: "set" })).toBe(
      "Your answers are saved; you can pick this set up later.",
    );
    // A visitor's sentence does not change: nothing of theirs is saved.
    expect(
      leaveMessage({ signedIn: false, drill: false, leaveNoun: "set", lastSaved: false }),
    ).toBe("Leave? Your answers in this sitting are not saved.");
  });
});
