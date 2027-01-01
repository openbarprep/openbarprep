// @vitest-environment jsdom

/**
 * What the Done button does when the tick does not land.
 *
 * The row's tick is server-rendered, so the press only shows after the page
 * is read again. That means a refused write and a button that goes quietly
 * back to saying "Done" is the worst of both: the row is unticked on the next
 * read, and the reader was told nothing and thinks it is saved. So the
 * action's answer is read, and a refusal puts a line where the button was —
 * with the way back beside it, because the usual reason a tick does not land
 * is a moment of no network and the reader should not have to reload the day
 * to get their button back.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DoneTick } from "@/components/plan/DoneTick";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

let container: HTMLDivElement | null = null;
let root: Root | null = null;

type Action = Parameters<typeof DoneTick>[0]["action"];

function mount(action: Action) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <DoneTick
        course="mpre"
        plan="7-day"
        day={4}
        row={2}
        label="Mark Exam strategy done"
        action={action}
      />,
    );
  });
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  refresh.mockReset();
});

const button = () => container!.querySelector("button");

/** The button carrying this text, or null. */
const named = (text: string) =>
  [...container!.querySelectorAll("button")].find((b) =>
    (b.textContent ?? "").includes(text),
  ) ?? null;

async function press(el: Element | null) {
  await act(async () => {
    el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

const pressDone = () => press(button());

describe("DoneTick", () => {
  it("ticks the row and reads the page again", async () => {
    const action = vi.fn(async () => ({ ok: true as const }));
    mount(action);
    await pressDone();
    expect(action).toHaveBeenCalledWith({
      course: "mpre",
      plan: "7-day",
      day: 4,
      row: 2,
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(button()).not.toBeNull();
  });

  it("says so, in place of the button, when the write is refused", async () => {
    mount(async () => ({ ok: false as const, reason: "no" }));
    await pressDone();
    expect(container!.textContent).toContain("Could not save that tick.");
    // The button is gone; what is there in its place is the way back.
    expect(named("Done")).toBeNull();
    expect(named("Try again")).not.toBeNull();
    // And it does NOT read the page again: a refresh would redraw the row
    // untouched under a reader who was just told nothing.
    expect(refresh).not.toHaveBeenCalled();
  });

  it("gives the button back when Try again is pressed, and ticks on the retry", async () => {
    let fail = true;
    const action = vi.fn(async () =>
      fail ? { ok: false as const } : { ok: true as const },
    );
    mount(action);
    await pressDone();
    expect(named("Try again")).not.toBeNull();

    fail = false;
    await press(named("Try again"));
    // Pressing it only puts the form back: nothing is posted until the reader
    // says Done again, so a retry is never a tick they did not ask for.
    expect(action).toHaveBeenCalledTimes(1);
    expect(named("Done")).not.toBeNull();

    await pressDone();
    expect(action).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("names the row on the way back, for a reader who cannot see it", async () => {
    mount(async () => ({ ok: false as const }));
    await pressDone();
    expect(named("Try again")!.textContent).toContain(
      "Mark Exam strategy done",
    );
  });

  it("treats a thrown action as the same news", async () => {
    mount(async () => {
      throw new Error("connection terminated unexpectedly");
    });
    await pressDone();
    expect(container!.textContent).toContain("Could not save that tick.");
    expect(refresh).not.toHaveBeenCalled();
  });
});
