// @vitest-environment jsdom

import { describe, it, expect, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { ExamRunner, type ExamRunnerProps } from "@/components/exams/ExamRunner";
import { examPaper } from "@/lib/content/exams";

/**
 * The sitting itself, driven the way a reader drives it.
 *
 * Mounted rather than rendered to markup, for the same reason
 * `runner-finish.test.tsx` is: everything worth pinning here is a sequence —
 * mark, move, the draft going out, the one confirm before the paper is handed
 * in, and the clock handing it in by itself when there is nothing left on it.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

// Where a handed-in paper goes. On the site it is a full page load that
// replaces the paper in the history (F3-11), so Back from the results skips
// it and the pages this tab held are dropped; here it is a spy, handed in as
// the runner's `openPage`.
const openPage = vi.fn();

const questions = examPaper("mpre", 1).slice(0, 3);

let container: HTMLDivElement | null = null;
let root: Root | null = null;

/** The runner as the tests mount it, with `props` on top. */
function runner(props: Partial<ExamRunnerProps> = {}) {
  return (
    <ExamRunner
      course="mpre"
      name="Practice exam 1"
      sessionId="6f1d2c3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f"
      startedAt={new Date().toISOString()}
      minutes={100}
      questions={questions}
      resultsHref="/mpre/exams/1/results"
      backHref="/mpre/exams"
      saveAfterMs={5}
      openPage={openPage}
      {...props}
    />
  );
}

function mount(props: Partial<ExamRunnerProps> = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(runner(props));
  });
}

/** The same runner drawn again with new props, as a parent re-render does. */
function rerender(props: Partial<ExamRunnerProps> = {}) {
  act(() => {
    root!.render(runner(props));
  });
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  openPage.mockReset();
  vi.restoreAllMocks();
});

// P15 in the pre-beta audit: the paper's name is now the page's own `<h1>`
// (class `exam-name`) rather than the first words of the `.exam-pos`
// paragraph — a heading cannot sit inside a `<p>`, so it is a sibling beside
// it instead (see `ExamRunner.tsx`'s own comment). This joins the two back
// into the one line the tests below still read as a whole:
// `Practice exam 1 · 1 of 3 · 1:40:00 left`.
const head = () => {
  const name = container!.querySelector(".exam-name")?.textContent ?? "";
  const pos = container!.querySelector(".exam-pos")?.textContent ?? "";
  return `${name} · ${pos}`;
};
const cells = () => [...container!.querySelectorAll(".exam-cell")];

async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

async function press(key: string) {
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
}

/** The same press, but landing on an element — which is how the runner knows
 * whether the focus is inside the choices. */
async function pressFrom(el: Element, key: string) {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
}

/** Mark the letter on the question on screen. */
async function markLetter(letter: string) {
  const row = [...container!.querySelectorAll(".qp-choices button")].find(
    (b) => b.querySelector(".qp-ltr")?.textContent === letter,
  );
  if (!row) throw new Error(`no choice ${letter} on screen`);
  await click(row);
}

function button(text: string): HTMLButtonElement {
  const found = [...container!.querySelectorAll("button")].find(
    (b) => (b.textContent ?? "").trim() === text,
  );
  if (!found) throw new Error(`no "${text}" button on screen`);
  return found as HTMLButtonElement;
}

/** A `matchMedia` that says yes (or no) to whatever is asked of it. */
function stubMedia(matches: boolean) {
  const listeners = new Set<() => void>();
  (window as unknown as { matchMedia: unknown }).matchMedia = () => ({
    matches,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  });
  return () => {
    delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  };
}

const jump = () => container!.querySelector("details.exam-jump") as HTMLDetailsElement;

describe("the strip, and the way past it", () => {
  it("wraps the strip in a disclosure that is open on a wide screen", () => {
    mount();
    const box = jump();
    expect(box).toBeTruthy();
    expect(box.open).toBe(true);
    // The strip is inside it, so there is one map and not two.
    expect(box.querySelector(".exam-strip")).toBeTruthy();
    expect(cells()).toHaveLength(3);
  });

  it("names the disclosure with what is answered so far", async () => {
    mount();
    const summary = jump().querySelector("summary")!;
    expect(summary.textContent).toContain("Jump");
    expect(summary.textContent).toContain("0 of 3");
    await markLetter("B");
    expect(summary.textContent).toContain("1 of 3");
  });

  it("folds the strip away on a phone, so the question is first", () => {
    const undo = stubMedia(true);
    try {
      mount();
      expect(jump().open).toBe(false);
    } finally {
      undo();
    }
  });

  it("hands the reader to the question when a cell is pressed", async () => {
    const undo = stubMedia(true);
    try {
      mount();
      const box = jump();
      // Open it the way a thumb does, then jump.
      await act(async () => {
        box.open = true;
        box.dispatchEvent(new Event("toggle", { bubbles: false }));
      });
      expect(box.open).toBe(true);
      await click(cells()[2]);
      expect(head()).toContain("3 of 3");
      // Folded again, and the focus went with the reader rather than being
      // left on a button that is no longer on the screen.
      expect(box.open).toBe(false);
      expect(document.activeElement).toBe(container!.querySelector("#exam-stem"));
    } finally {
      undo();
    }
  });

  // The mirror of the test above. On a wide screen the strip never folds, so
  // the cell the reader pressed is still there — taking the focus off it would
  // take away the arrow keys they were walking the strip with.
  it("leaves the focus on the cell pressed on a wide screen", async () => {
    mount();
    const cell = cells()[2] as HTMLButtonElement;
    cell.focus();
    await click(cell);
    expect(head()).toContain("3 of 3");
    expect(jump().open).toBe(true);
    expect(document.activeElement).toBe(cell);
  });

  it("puts a skip link before the strip, aimed at the stem", () => {
    mount();
    const skip = container!.querySelector("a.exam-skip") as HTMLAnchorElement;
    expect(skip).toBeTruthy();
    expect(skip.textContent?.trim()).toBe("Skip to the question");
    expect(skip.getAttribute("href")).toBe("#exam-stem");
    // It comes first, and the thing it names is there to land on.
    expect(skip.compareDocumentPosition(jump()) & Node.DOCUMENT_POSITION_FOLLOWING).
      toBeTruthy();
    const stem = container!.querySelector("#exam-stem")!;
    expect(stem.getAttribute("tabindex")).toBe("-1");
    expect(stem.className).toContain("qp-stem");
  });
});

describe("sitting an exam", () => {
  it("heads the screen with the paper, the place and the clock", () => {
    mount();
    expect(head()).toMatch(/^Practice exam 1 · 1 of 3 · 1:(39|40):\d\d left$/);
    // Sixty cells would need sixty questions; three here, none answered.
    expect(cells()).toHaveLength(3);
    expect(container!.querySelectorAll(".exam-cell-done")).toHaveLength(0);
    expect(cells()[0].className).toContain("exam-cell-now");
  });

  it("marks with a click and with 1 to 4, and the strip follows", async () => {
    mount();
    await markLetter("B");
    expect(container!.querySelectorAll(".qp-row-picked")).toHaveLength(1);
    expect(cells()[0].className).toContain("exam-cell-done");

    // Nothing is checked and nothing is explained: no marking, no reasons.
    expect(container!.querySelectorAll(".qp-row-correct")).toHaveLength(0);
    expect(container!.textContent).not.toMatch(/is right/);

    await press("3");
    const picked = container!.querySelector(".qp-row-picked .qp-ltr");
    expect(picked?.textContent).toBe("C");
  });

  it("is a radio group with one tab stop, and arrows inside it move the mark", async () => {
    mount();
    const group = container!.querySelector(".qp-choices")!;
    expect(group.getAttribute("role")).toBe("radiogroup");
    expect(group.getAttribute("aria-orientation")).toBe("vertical");

    const rows = () => [...group.querySelectorAll("button")];
    // Nothing marked: the first row is the group's tab stop and the other
    // three are out of the tab order, the way the question player does it.
    expect(rows().map((b) => b.tabIndex)).toEqual([0, -1, -1, -1]);
    expect(rows().map((b) => b.getAttribute("aria-checked"))).toEqual([
      "false",
      "false",
      "false",
      "false",
    ]);

    await markLetter("C");
    expect(rows().map((b) => b.tabIndex)).toEqual([-1, -1, 0, -1]);
    expect(rows()[2].getAttribute("aria-checked")).toBe("true");

    // With the focus in the group, Down and Up walk the four and wrap, and
    // the focus travels with the mark.
    rows()[2].focus();
    await pressFrom(rows()[2], "ArrowDown");
    expect(
      container!.querySelector(".qp-row-picked .qp-ltr")?.textContent,
    ).toBe("D");
    expect(document.activeElement).toBe(rows()[3]);
    await pressFrom(rows()[3], "ArrowDown");
    expect(
      container!.querySelector(".qp-row-picked .qp-ltr")?.textContent,
    ).toBe("A");

    // Outside the group the same keys are nobody's: the page scrolls.
    await press("ArrowUp");
    expect(
      container!.querySelector(".qp-row-picked .qp-ltr")?.textContent,
    ).toBe("A");

    // Left and right still move between questions, even from inside it.
    await pressFrom(rows()[0], "ArrowRight");
    expect(head()).toContain("2 of 3");
  });

  it("says so, quietly, when the draft stops landing", async () => {
    const onSaveDraft = vi
      .fn<() => Promise<{ ok: boolean }>>()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValue({ ok: true });
    // Only the moves post: with the debounce left at the mount default the
    // clock could fire first and take the one failure for itself.
    mount({ onSaveDraft, saveAfterMs: 100_000 });

    await markLetter("A");
    await press("n");
    expect(container!.textContent).toContain("Answers not saved yet");
    // The one fact that matters is in the line: the paper is posted whole.
    expect(container!.textContent).toContain("They will be when you submit");

    await markLetter("B");
    await press("n");
    expect(container!.textContent).not.toContain("Answers not saved yet");
  });

  it("posts the draft that was waiting on the clock when the screen goes", async () => {
    const onSaveDraft = vi.fn(async () => ({ ok: true }));
    mount({ onSaveDraft, saveAfterMs: 100_000 });
    await markLetter("B");
    expect(onSaveDraft).not.toHaveBeenCalled();
    // Leaving the exam unmounts the runner; the page it leaves for is still
    // there, so the post finishes.
    act(() => root!.unmount());
    root = null;
    expect(onSaveDraft).toHaveBeenCalledTimes(1);
    expect(onSaveDraft).toHaveBeenCalledWith(
      expect.objectContaining({ draft: { [questions[0].id]: "B" } }),
    );
  });

  it("counts down against the server's clock, not the browser's", async () => {
    // A browser ten minutes fast, on a sitting that has only just opened.
    // Both stamps come from the server and both say the same moment; it is
    // this browser that disagrees with them.
    const serverTime = new Date(Date.now() - 10 * 60_000).toISOString();

    // Told nothing about the server's clock, the runner believes its own and
    // takes ten minutes off the paper.
    mount({ startedAt: serverTime });
    expect(head()).toMatch(/1:(29|30):\d\d left/);
    act(() => root!.unmount());
    container!.remove();

    // Told, it counts the hundred minutes the grader will count.
    mount({ startedAt: serverTime, serverNow: serverTime });
    expect(head()).toMatch(/1:(39|40):\d\d left/);
  });

  it("counts against the server's clock in the server's own markup too", () => {
    // The first render of all, on the server: the offset is taken there as
    // well, so the page arrives with the hundred minutes on it.
    const serverTime = new Date(Date.now() - 10 * 60_000).toISOString();
    const html = renderToString(runner({ startedAt: serverTime, serverNow: serverTime }));
    expect(html).toMatch(/1:(39|40):\d\d<!-- --> left/);
  });

  it("takes the clock's offset once: a later render with a new server moment does not move it", () => {
    const serverTime = new Date(Date.now() - 10 * 60_000).toISOString();
    mount({ startedAt: serverTime, serverNow: serverTime });
    expect(head()).toMatch(/1:(39|40):\d\d left/);
    // A parent drawing the runner again with another moment (a value that
    // moved would make the countdown jump): the clock stays where it was.
    rerender({ startedAt: serverTime, serverNow: new Date().toISOString() });
    expect(head()).toMatch(/1:(39|40):\d\d left/);
  });

  it("posts the draft with the props of the latest render", async () => {
    const first = vi.fn(async () => ({ ok: true }));
    const second = vi.fn(async () => ({ ok: true }));
    mount({ onSaveDraft: first, saveAfterMs: 100_000 });
    rerender({ onSaveDraft: second, saveAfterMs: 100_000 });
    await markLetter("C");
    await press("n");
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith(
      expect.objectContaining({ draft: { [questions[0].id]: "C" } }),
    );
  });

  it("moves with the keys and jumps from the strip, saving the draft on each move", async () => {
    const onSaveDraft = vi.fn(async () => ({ ok: true }));
    mount({ onSaveDraft });
    await markLetter("A");

    await press("n");
    expect(head()).toContain("2 of 3");
    // A move is a save point: the question just left is what a closed tab
    // would otherwise cost.
    expect(onSaveDraft).toHaveBeenCalledWith({
      course: "mpre",
      sessionId: "6f1d2c3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f",
      draft: { [questions[0].id]: "A" },
    });

    await press("p");
    expect(head()).toContain("1 of 3");
    await click(cells()[2]);
    expect(head()).toContain("3 of 3");
    // The first question is still marked: nothing is lost by walking away.
    await click(cells()[0]);
    expect(container!.querySelector(".qp-row-picked .qp-ltr")?.textContent).toBe(
      "A",
    );
  });

  it("never has two draft posts in the air at once", async () => {
    // The whole draft replaces what is on the row, so two posts racing each
    // other is a coin toss over which lands last — and the loser can be the
    // older and smaller one, which is a reader's answers going backwards.
    // (It was: three answers went in and one came back on a reload.)
    const landed: (() => void)[] = [];
    let open = 0;
    let most = 0;
    const onSaveDraft = vi.fn(async () => {
      open++;
      most = Math.max(most, open);
      await new Promise<void>((resolve) =>
        landed.push(() => {
          open--;
          resolve();
        }),
      );
      return { ok: true };
    });
    mount({ onSaveDraft });

    await markLetter("A");
    await press("n");
    expect(onSaveDraft).toHaveBeenCalledTimes(1);

    // A second move while the first post is still in the air: noted, not sent.
    await markLetter("B");
    await press("n");
    expect(onSaveDraft).toHaveBeenCalledTimes(1);

    // The first lands; the noted one goes out carrying BOTH answers.
    await act(async () => {
      landed[0]();
    });
    expect(onSaveDraft).toHaveBeenCalledTimes(2);
    expect(most).toBe(1);
    expect(onSaveDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({
        draft: { [questions[0].id]: "A", [questions[1].id]: "B" },
      }),
    );
    await act(async () => {
      landed[1]();
    });
  });

  it("posts the draft a moment after the last change", async () => {
    vi.useFakeTimers();
    const onSaveDraft = vi.fn(async () => ({ ok: true }));
    mount({ onSaveDraft, saveAfterMs: 2000 });
    await markLetter("D");
    expect(onSaveDraft).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(onSaveDraft).toHaveBeenCalledTimes(1);
    expect(onSaveDraft).toHaveBeenCalledWith(
      expect.objectContaining({ draft: { [questions[0].id]: "D" } }),
    );
    vi.useRealTimers();
  });

  it("opens on what the draft already holds", () => {
    mount({ initialDraft: { [questions[0].id]: "C" } });
    expect(container!.querySelector(".qp-row-picked .qp-ltr")?.textContent).toBe(
      "C",
    );
    expect(cells()[0].className).toContain("exam-cell-done");
  });

  it("asks once before handing the paper in, and goes to the results", async () => {
    const onSubmit = vi.fn(async () => ({ ok: true }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    mount({ onSubmit });
    await markLetter("B");
    await click(button("Submit"));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith("Submit 1 of 3 answered?");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      course: "mpre",
      sessionId: "6f1d2c3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f",
      answers: { [questions[0].id]: "B" },
    });
    expect(openPage).toHaveBeenCalledWith("/mpre/exams/1/results");
  });

  it("goes to the results once, and stays on \"Submitting\" until they load", async () => {
    const onSubmit = vi.fn(async () => ({ ok: true }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mount({ onSubmit });
    await click(button("Submit"));
    expect(openPage).toHaveBeenCalledTimes(1);
    // The full load takes the page away; until it does, the button says so
    // and cannot be pressed again.
    expect(button("Submitting…").disabled).toBe(true);
    expect(container!.textContent).not.toContain("Could not hand the paper in");
  });

  // F3-11: the paper came back from the browser's memory after Back, or an
  // earlier press got home without its answer arriving. The server says the
  // sitting is already in; pressing Submit again would be told so forever.
  for (const reason of ["submitted", "closed"])
    it(`goes to this sitting's results when the server says "${reason}"`, async () => {
      const onSubmit = vi.fn(async () => ({ ok: false, reason }));
      vi.spyOn(window, "confirm").mockReturnValue(true);
      mount({ onSubmit });
      await click(button("Submit"));
      expect(openPage).toHaveBeenCalledTimes(1);
      expect(openPage).toHaveBeenCalledWith(
        "/mpre/exams/1/results?session=6f1d2c3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f",
      );
      expect(container!.textContent).not.toContain("Could not hand the paper in");
    });

  it("hands nothing in when the reader says no", async () => {
    const onSubmit = vi.fn(async () => ({ ok: true }));
    vi.spyOn(window, "confirm").mockReturnValue(false);
    mount({ onSubmit });
    await click(button("Submit"));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(openPage).not.toHaveBeenCalled();
  });

  it("hands it in by itself at 0:00, with nothing to confirm", async () => {
    const onSubmit = vi.fn(async () => ({ ok: true }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    // Started two hours ago: the clock ran out an hour before this render.
    mount({
      onSubmit,
      startedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    });
    // The hand-in starts in an effect on mount; this lets it settle.
    await act(async () => {});
    expect(head()).toContain("0:00 left");
    expect(confirm).not.toHaveBeenCalled();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(openPage).toHaveBeenCalledWith("/mpre/exams/1/results");
  });

  /**
   * The clock's hand-in gets one more go.
   *
   * A reader pressing Submit is a reader watching, and the failure line tells
   * them to press it again. The clock firing is not: the paper can fail into
   * a screen nobody is in front of. A blip on one request is the ordinary
   * case, so it asks once more five seconds later — and once only, so a
   * server that is actually refusing the paper is not hammered by a tab left
   * open.
   */
  it("asks again five seconds later when the clock's hand-in fails", async () => {
    vi.useFakeTimers();
    const onSubmit = vi
      .fn<() => Promise<{ ok: boolean }>>()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValue({ ok: true });
    mount({
      onSubmit,
      retryAfterMs: 5000,
      startedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    });
    await act(async () => {});
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(openPage).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(openPage).toHaveBeenCalledWith("/mpre/exams/1/results");
    vi.useRealTimers();
  });

  it("gives up after the one retry and leaves the failure line", async () => {
    vi.useFakeTimers();
    const onSubmit = vi.fn(async () => ({ ok: false as const }));
    mount({
      onSubmit,
      retryAfterMs: 5000,
      startedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    });
    await act(async () => {});
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(openPage).not.toHaveBeenCalled();
    expect(container!.textContent).toContain("Could not hand the paper in");
    vi.useRealTimers();
  });

  it("keeps the paper on screen when the hand-in fails", async () => {
    const onSubmit = vi.fn(async () => ({ ok: false, reason: "save" }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mount({ onSubmit });
    await markLetter("A");
    await click(button("Submit"));
    expect(openPage).not.toHaveBeenCalled();
    expect(container!.textContent).toContain("Could not hand the paper in");
    // And it can be pressed again — the sitting is not lost to one request.
    await click(button("Submit"));
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });
});

/**
 * "Leave the exam" asks first (F3-10): the clock is the server's and runs on
 * after the page is gone. The practice runner's confirm, copied with its
 * focus rules — Stay takes the focus when the question opens, and the
 * control that opened it gets it back when it closes.
 */
describe("leaving a sitting", () => {
  const leaveLink = () =>
    [...container!.querySelectorAll("a")].find(
      (a) => (a.textContent ?? "").trim() === "Leave",
    );

  it("asks before leaving, even with nothing answered", async () => {
    mount();
    // Not a link any more: pressing it leaves nothing yet.
    expect(leaveLink()).toBeUndefined();
    await click(button("Leave the exam"));
    expect(container!.textContent).toContain(
      "The clock keeps running. Leave anyway?",
    );
    const group = container!.querySelector('[role="group"][aria-label="Leave the exam?"]');
    expect(group).not.toBeNull();
    // Leave is the way out, to the exams list; Stay is the way back.
    expect(leaveLink()?.getAttribute("href")).toBe("/mpre/exams");
    expect(button("Stay")).toBeTruthy();
  });

  it("puts the focus on Stay, and gives it back to the control on Stay", async () => {
    mount();
    await click(button("Leave the exam"));
    expect(document.activeElement).toBe(button("Stay"));
    await click(button("Stay"));
    expect(container!.textContent).not.toContain("Leave anyway?");
    expect(document.activeElement).toBe(button("Leave the exam"));
  });

  it("keeps the paper where it was while the question is open", async () => {
    const onSubmit = vi.fn(async () => ({ ok: true }));
    mount({ onSubmit });
    await markLetter("B");
    await click(button("Leave the exam"));
    await click(button("Stay"));
    // Nothing handed in, nothing navigated, and the mark still on it.
    expect(onSubmit).not.toHaveBeenCalled();
    expect(openPage).not.toHaveBeenCalled();
    expect(cells()[0].className).toContain("exam-cell-done");
  });
});
