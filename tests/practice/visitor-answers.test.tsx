// @vitest-environment jsdom

/**
 * F3-08 in the October audit: a visitor's answers used to be thrown away at
 * sign-up, though the line under them said "Create a free account to keep
 * your progress." Now they are kept in this browser, and the first signed-in
 * visit that finds them offers "Add the N answers you gave before signing
 * up?" with Add and No thanks. Either choice clears what was kept.
 *
 * Storage is jsdom's own `localStorage`; one test blocks it to prove the
 * site still works with storage blocked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import {
  forgetVisitorAnswers,
  readVisitorAnswers,
  rememberVisitorAnswer,
  VISITOR_ANSWERS_KEY,
  visitorAnswersFor,
} from "@/lib/visitor-answers";
import { VisitorAnswersOffer, type AddAnswerFn } from "@/components/practice/VisitorAnswersOffer";
import { Runner } from "@/components/practice/Runner";
import { InlineQuestions } from "@/components/practice/InlineQuestions";
import { getRound } from "@/lib/content/practice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  usePathname: () => "/mpre/practice/rounds/1",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}));

const questions = getRound("mpre", 1).slice(0, 3);
const a = (questionId: string, chosen = "A") => ({
  course: "mpre",
  questionId,
  chosen,
  mode: "round" as const,
});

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

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.restoreAllMocks();
});

const button = (text: string) =>
  [...container!.querySelectorAll("button")].find((b) => b.textContent === text) ?? null;

async function click(el: Element | null) {
  await act(async () => {
    el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

describe("what the browser keeps", () => {
  it("keeps one answer per question, the first one given", () => {
    rememberVisitorAnswer(a("q1", "A"));
    rememberVisitorAnswer(a("q1", "B"));
    rememberVisitorAnswer(a("q2", "C"));
    expect(readVisitorAnswers().map((x) => [x.questionId, x.chosen])).toEqual([
      ["q1", "A"],
      ["q2", "C"],
    ]);
  });

  it("keeps nothing that is not an answer the record action could take", () => {
    rememberVisitorAnswer({ ...a("q1"), chosen: "E" });
    rememberVisitorAnswer({ ...a("q2"), mode: "exam" as "round" });
    rememberVisitorAnswer({ ...a(""), chosen: "A" });
    expect(readVisitorAnswers()).toEqual([]);
  });

  it("drops entries it cannot read, and survives a value edited by hand", () => {
    window.localStorage.setItem(
      VISITOR_ANSWERS_KEY,
      JSON.stringify([{ nonsense: true }, { ...a("q1"), at: 1 }]),
    );
    expect(readVisitorAnswers().map((x) => x.questionId)).toEqual(["q1"]);
    window.localStorage.setItem(VISITOR_ANSWERS_KEY, "{not json");
    expect(readVisitorAnswers()).toEqual([]);
  });

  it("forgets one course's answers, named or all, and leaves other courses alone", () => {
    rememberVisitorAnswer(a("q1"));
    rememberVisitorAnswer(a("q2"));
    rememberVisitorAnswer({ ...a("q9"), course: "other" });
    forgetVisitorAnswers("mpre", ["q1"]);
    expect(visitorAnswersFor("mpre").map((x) => x.questionId)).toEqual(["q2"]);
    forgetVisitorAnswers("mpre");
    expect(visitorAnswersFor("mpre")).toEqual([]);
    expect(visitorAnswersFor("other")).toHaveLength(1);
  });

  it("works with storage blocked: nothing kept, nothing thrown", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(() => rememberVisitorAnswer(a("q1"))).not.toThrow();
    expect(readVisitorAnswers()).toEqual([]);
    expect(() => forgetVisitorAnswers("mpre")).not.toThrow();
  });

  it("says whether the answer is kept, so the leave sentence can be true", () => {
    expect(rememberVisitorAnswer(a("q1", "A"))).toBe(true);
    // Already kept (its first answer stands): still kept.
    expect(rememberVisitorAnswer(a("q1", "B"))).toBe(true);
    // An answer that does not check out is not kept.
    expect(rememberVisitorAnswer({ ...a("q2"), chosen: "E" })).toBe(false);
    // The browser refuses to keep it (quota full, site data blocked).
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(rememberVisitorAnswer(a("q3"))).toBe(false);
  });
});

describe("a visitor's answers are kept as they are given", () => {
  it("in a round", async () => {
    mount(
      <Runner
        course="mpre"
        mode="round"
        name="Round 1"
        rail={{ kicker: "Round 1", name: "Confidentiality", note: "read first" }}
        questions={questions}
        signedIn={false}
        backHref="/mpre/practice"
        missesHref="/mpre/practice/misses"
      />,
    );
    await click(container!.querySelector(".qp-choices button"));
    await click(button("Check"));
    expect(readVisitorAnswers()).toEqual([
      expect.objectContaining({
        course: "mpre",
        questionId: questions[0].id,
        chosen: "A",
        mode: "round",
      }),
    ]);
    // And the line under it still offers the account.
    expect(container!.textContent).toContain("Create a free account to keep your progress.");
  });

  it("at the end of a section", async () => {
    mount(<InlineQuestions course="mpre" questions={questions} signedIn={false} />);
    await click(container!.querySelector(".qp-choices button"));
    await click(button("Check"));
    expect(readVisitorAnswers()).toEqual([
      expect.objectContaining({ questionId: questions[0].id, mode: "inline" }),
    ]);
  });

  it("but not for a signed-in reader, whose answers go to the account", async () => {
    mount(
      <InlineQuestions
        course="mpre"
        questions={questions}
        signedIn
        onRecord={async () => ({ ok: true, correct: true })}
      />,
    );
    await click(container!.querySelector(".qp-choices button"));
    await click(button("Check"));
    expect(readVisitorAnswers()).toEqual([]);
  });
});

describe("the offer after sign-in", () => {
  it("shows nothing when nothing was kept", () => {
    mount(<VisitorAnswersOffer course="mpre" record={vi.fn()} />);
    expect(container!.textContent).toBe("");
  });

  it("offers to add what was kept, by count", () => {
    rememberVisitorAnswer(a("q1"));
    rememberVisitorAnswer(a("q2"));
    mount(<VisitorAnswersOffer course="mpre" record={vi.fn()} />);
    expect(container!.textContent).toContain("Add the 2 answers you gave before signing up?");
    expect(button("Add")).not.toBeNull();
    expect(button("No thanks")).not.toBeNull();
  });

  it("No thanks clears them and sends nothing", async () => {
    rememberVisitorAnswer(a("q1"));
    const record = vi.fn();
    mount(<VisitorAnswersOffer course="mpre" record={record} />);
    await click(button("No thanks"));
    expect(record).not.toHaveBeenCalled();
    expect(readVisitorAnswers()).toEqual([]);
    expect(container!.textContent).toBe("");
  });

  it("Add sends each through the record action, only if new, and clears them", async () => {
    rememberVisitorAnswer(a("q1", "B"));
    rememberVisitorAnswer(a("q2", "C"));
    rememberVisitorAnswer(a("q3", "D"));
    const record = vi.fn<AddAnswerFn>(async (input) =>
      input.questionId === "q2"
        ? { ok: true, correct: true, skipped: true }
        : { ok: true, correct: false },
    );
    mount(<VisitorAnswersOffer course="mpre" record={record} />);
    await click(button("Add"));
    expect(record).toHaveBeenCalledTimes(3);
    expect(record).toHaveBeenCalledWith({
      course: "mpre",
      questionId: "q1",
      chosen: "B",
      mode: "round",
      onlyIfNew: true,
    });
    expect(readVisitorAnswers()).toEqual([]);
    expect(container!.textContent).toContain("Added 2 answers to your account.");
    expect(container!.textContent).toContain("A round you had begun starts from question 1.");
    expect(container!.textContent).toContain("1 was already on your account.");
  });

  it("keeps what could not be sent, and offers it again", async () => {
    rememberVisitorAnswer(a("q1"));
    rememberVisitorAnswer(a("q2"));
    const record = vi.fn<AddAnswerFn>(async (input) =>
      input.questionId === "q2" ? { ok: false } : { ok: true, correct: true },
    );
    mount(<VisitorAnswersOffer course="mpre" record={record} />);
    await click(button("Add"));
    expect(visitorAnswersFor("mpre").map((x) => x.questionId)).toEqual(["q2"]);
    expect(container!.textContent).toContain("Could not add 1 answer. Try again?");
    expect(button("Add")).not.toBeNull();
  });

  it("stops and says so when the reader has been signed out", async () => {
    rememberVisitorAnswer(a("q1"));
    const record = vi.fn<AddAnswerFn>(async () => ({ ok: false, needsAccount: true }));
    mount(<VisitorAnswersOffer course="mpre" record={record} />);
    await click(button("Add"));
    expect(container!.textContent).toContain("You have been signed out.");
    expect(visitorAnswersFor("mpre")).toHaveLength(1);
  });

  it("draws nothing in the server's markup, and offers once the page has hydrated", () => {
    rememberVisitorAnswer(a("q1"));
    rememberVisitorAnswer(a("q2"));
    const node = <VisitorAnswersOffer course="mpre" record={vi.fn()} />;
    const html = renderToString(node);
    expect(html).toBe("");
    container = document.createElement("div");
    container.innerHTML = html;
    document.body.appendChild(container);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    act(() => {
      root = hydrateRoot(container!, node);
    });
    expect(errors).not.toHaveBeenCalled();
    expect(container!.textContent).toContain("Add the 2 answers you gave before signing up?");
  });

  it("stays closed after No thanks, even when the browser would not let go of them", async () => {
    rememberVisitorAnswer(a("q1"));
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    const record = vi.fn();
    mount(<VisitorAnswersOffer course="mpre" record={record} />);
    await click(button("No thanks"));
    expect(container!.textContent).toBe("");
    // The parent draws it again (a move to another page under the same
    // layout): the reader's answer stands.
    act(() => {
      root!.render(<VisitorAnswersOffer course="mpre" record={record} />);
    });
    expect(container!.textContent).toBe("");
  });

  it("shows nothing, and throws nothing, with storage blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    mount(<VisitorAnswersOffer course="mpre" record={vi.fn()} />);
    expect(container!.textContent).toBe("");
  });
});
