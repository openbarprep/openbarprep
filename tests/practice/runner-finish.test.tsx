// @vitest-environment jsdom

import { describe, it, expect, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Runner, type RunnerProps } from "@/components/practice/Runner";
import { getRound } from "@/lib/content/practice";

/**
 * Closing a run, driven through the card the way a reader does it.
 *
 * The rest of the Runner's tests render to static markup, which is enough for
 * everything that is decided before a reader touches the screen. Finishing is
 * not: it happens on the last answer, it must happen once, and it must not
 * happen for a drill — three facts about a sequence of clicks. So this file
 * mounts the component into a real document (`jsdom`, the one place in this
 * suite that needs one) and clicks. No testing library: React's own `act` and
 * `createRoot` are the whole of the machinery, which keeps the dependency to
 * the document itself.
 *
 * Two questions, not sixty-one — the run's length is `questions.length`
 * everywhere it matters, so a short round proves the same thing in two clicks.
 */

// React 19 asks to be told this is a test, or every `act` warns.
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
});

/** Every button on screen, by the text it carries. */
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

/** Pick a letter on the question on screen and check it. */
async function answer(letter: string) {
  const row = [...container!.querySelectorAll(".qp-choices button")].find(
    (b) => b.querySelector(".qp-ltr")?.textContent === letter,
  );
  if (!row) throw new Error(`no choice ${letter} on screen`);
  await click(row);
  await click(button("Check"));
}

/** The letter this question's file does NOT call the answer. */
const wrongFor = (q: (typeof questions)[number]) =>
  Object.keys(q.options).find((l) => l !== q.answer)!;

describe("Runner, closing the run", () => {
  it("closes it on the last answer, once, and scores it against the run", async () => {
    const onRecord = vi.fn(async () => ({ ok: true, correct: true }));
    const onFinish = vi.fn(async () => ({ ok: true }));
    mount({
      onRecord,
      onFinish,
      // An answer on file for a question this run does not carry. It is not
      // part of this run's score, and it is not part of its length either.
      initialAnswers: { "not-in-this-round": { chosen: "A", correct: true } },
    });

    // The first of two: answered, saved, and the run stays open.
    await answer(questions[0].answer);
    expect(onRecord).toHaveBeenCalledTimes(1);
    expect(onFinish).not.toHaveBeenCalled();

    await click(button("Next question"));
    await answer(wrongFor(questions[1]));

    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish).toHaveBeenCalledWith({
      course: "mpre",
      sessionId: "6f1d2c3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f",
      // One right of two answered, out of a run that is two long. `total` is
      // the run's own length, not the number of answers handed in.
      score: { answered: 2, correct: 1, total: 2 },
    });

    // Pressing Done puts the end screen up; it does not close the run again.
    await click(button("Done"));
    expect(container!.querySelector(".run-end")).not.toBeNull();
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("closes nothing for a drill: a second pass belongs to no run", async () => {
    const onRecord = vi.fn(async () => ({ ok: true, correct: true }));
    const onFinish = vi.fn(async () => ({ ok: true }));
    // The drill is the control a VISITOR gets in place of the misses queue,
    // so that is who runs one here. (With an account the same control is a
    // link to the queue; the `drill` guard in `onAnswer` is what keeps a
    // second pass out of the run if the end screen ever offers both.)
    // A run that arrives with both questions answered opens on its end
    // screen, which is where the drill is offered.
    mount({
      signedIn: false,
      onRecord,
      onFinish,
      startAt: questions.length,
      initialAnswers: {
        [questions[0].id]: { chosen: questions[0].answer, correct: true },
        [questions[1].id]: { chosen: wrongFor(questions[1]), correct: false },
      },
    });

    await click(button("Drill the 1 you missed here"));
    await answer(questions[1].answer);

    // Nothing is saved for a visitor, and the drill's last question — which
    // is also its first — closes no run.
    await click(button("Done"));
    expect(container!.querySelector(".run-end")).not.toBeNull();
    expect(onRecord).not.toHaveBeenCalled();
    expect(onFinish).not.toHaveBeenCalled();
  });

  // The server refuses to open a second run when the one already open has
  // nothing answered in it — that IS the fresh run. The screen clears itself
  // and goes on filing under the run it was already filing under, rather than
  // dropping the id and saving the next answers under no run at all.
  it("keeps the run it has when a restart is refused as already open", async () => {
    const onRecord = vi.fn(async () => ({ ok: true, correct: true }));
    const onFinish = vi.fn(async () => ({ ok: true }));
    const onRestart = vi.fn(async () => ({ ok: false, reason: "open" }));
    mount({ onRecord, onFinish, onRestart, startAt: questions.length,
      initialAnswers: {
        [questions[0].id]: { chosen: questions[0].answer, correct: true },
        [questions[1].id]: { chosen: questions[1].answer, correct: true },
      },
    });

    await click(button("Start again"));
    expect(onRestart).toHaveBeenCalledTimes(1);
    // Back at question one with nothing marked.
    expect(container!.querySelector(".run-end")).toBeNull();

    await answer(questions[0].answer);
    expect(onRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "6f1d2c3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f",
      }),
    );
  });

  it("files under the second run when one is opened", async () => {
    const onRecord = vi.fn(async () => ({ ok: true, correct: true }));
    const onRestart = vi.fn(async () => ({ ok: true, id: "second-run" }));
    mount({ onRecord, onRestart, startAt: questions.length,
      initialAnswers: {
        [questions[0].id]: { chosen: questions[0].answer, correct: true },
        [questions[1].id]: { chosen: questions[1].answer, correct: true },
      },
    });

    await click(button("Start again"));
    await answer(questions[0].answer);
    expect(onRecord).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: "second-run" }),
    );
  });

  it("closes nothing when there is no run to close", async () => {
    const onRecord = vi.fn(async () => ({ ok: true, correct: true }));
    const onFinish = vi.fn(async () => ({ ok: true }));
    // Signed in, but the database was not answering when the page was drawn,
    // so there is no session: the round still runs and still scores itself.
    mount({ onRecord, onFinish, sessionId: null });

    await answer(questions[0].answer);
    await click(button("Next question"));
    await answer(questions[1].answer);

    expect(onRecord).toHaveBeenCalledTimes(2);
    expect(onFinish).not.toHaveBeenCalled();
  });
});
