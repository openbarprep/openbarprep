// @vitest-environment jsdom

/**
 * "Marked done. Undo" (F3-13 in the October audit).
 *
 * On a phone Done sits beside Open, and a mis-tap used to mark a block
 * finished for good. Now a tick that lands says "Marked done." with an Undo
 * beside it for a few seconds; Undo takes the tick back on the server and
 * puts the button back, and when the seconds run out the row is read again
 * (and comes back done, from the server).
 */

import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DoneTick, UNDO_MS } from "@/components/plan/DoneTick";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

type Action = Parameters<typeof DoneTick>[0]["action"];

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(action: Action, undo: Action) {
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
        undo={undo}
      />,
    );
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  refresh.mockReset();
  vi.useRealTimers();
});

const named = (text: string) =>
  [...container!.querySelectorAll("button")].find((b) =>
    (b.textContent ?? "").includes(text),
  ) ?? null;

async function press(el: Element | null) {
  await act(async () => {
    el!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

const ok = () => vi.fn(async () => ({ ok: true as const }));
const ROW = { course: "mpre", plan: "7-day", day: 4, row: 2 };

describe("DoneTick with Undo", () => {
  it("says Marked done with an Undo, and reads the page again only after the few seconds", async () => {
    const action = ok();
    mount(action, ok());
    await press(named("Done"));
    expect(action).toHaveBeenCalledWith(ROW);
    expect(container!.textContent).toContain("Marked done.");
    expect(named("Undo")).not.toBeNull();
    // Not yet: a refresh now would swap this cell for the done row and take
    // the Undo away before the reader could use it.
    expect(refresh).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(UNDO_MS - 1);
    });
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("Undo takes the tick back on the server and puts the Done button back", async () => {
    const undo = ok();
    mount(ok(), undo);
    await press(named("Done"));
    await press(named("Undo"));
    expect(undo).toHaveBeenCalledWith(ROW);
    expect(named("Done")).not.toBeNull();
    expect(container!.textContent).not.toContain("Marked done.");
    // One read, for the undo; the timer that would have read it again for
    // the tick is gone.
    expect(refresh).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(UNDO_MS * 2);
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("names the row on the Undo, for a reader who cannot see it", async () => {
    mount(ok(), ok());
    await press(named("Done"));
    expect(named("Undo")!.textContent).toContain("Mark Exam strategy done");
    expect(container!.querySelector('[role="status"]')).not.toBeNull();
  });

  it("says so when the Undo does not land, and the row stays done", async () => {
    mount(ok(), vi.fn(async () => ({ ok: false as const })));
    await press(named("Done"));
    await press(named("Undo"));
    expect(container!.textContent).toContain("Could not undo. It stays done.");
    expect(named("Done")).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(UNDO_MS);
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("treats a thrown Undo as the same news", async () => {
    mount(
      ok(),
      vi.fn(async () => {
        throw new Error("network");
      }),
    );
    await press(named("Done"));
    await press(named("Undo"));
    expect(container!.textContent).toContain("Could not undo. It stays done.");
  });

  it("gives two rows marked done close together each its own Undo, for its own time", async () => {
    // Two rows on one page, the way Today lays them out.
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const undoB = ok();
    act(() => {
      root!.render(
        <>
          <div data-row="a">
            <DoneTick course="mpre" plan="7-day" day={4} row={1} label="Mark A done" action={ok()} undo={ok()} />
          </div>
          <div data-row="b">
            <DoneTick course="mpre" plan="7-day" day={4} row={2} label="Mark B done" action={ok()} undo={undoB} />
          </div>
        </>,
      );
    });
    const rowA = () => container!.querySelector('[data-row="a"]')!;
    const rowB = () => container!.querySelector('[data-row="b"]')!;
    const undoIn = (row: Element) =>
      [...row.querySelectorAll("button")].find((b) => (b.textContent ?? "").includes("Undo")) ?? null;
    const doneIn = (row: Element) =>
      [...row.querySelectorAll("button")].find((b) => (b.textContent ?? "").includes("Done")) ?? null;

    await press(doneIn(rowA()));
    await act(async () => {
      vi.advanceTimersByTime(UNDO_MS / 2);
    });
    await press(doneIn(rowB()));
    expect(undoIn(rowA())).not.toBeNull();
    expect(undoIn(rowB())).not.toBeNull();

    // A's six seconds are up. A settles to a plain tick; the page is NOT read
    // again yet, because that would take B's Undo away early.
    await act(async () => {
      vi.advanceTimersByTime(UNDO_MS / 2);
    });
    expect(undoIn(rowA())).toBeNull();
    expect(rowA().querySelector(".tick-set")).not.toBeNull();
    expect(refresh).not.toHaveBeenCalled();
    expect(undoIn(rowB())).not.toBeNull();

    // B's Undo still works, inside B's own six seconds.
    await act(async () => {
      vi.advanceTimersByTime(UNDO_MS / 2 - 1);
    });
    await press(undoIn(rowB()));
    expect(undoB).toHaveBeenCalledWith({ course: "mpre", plan: "7-day", day: 4, row: 2 });
    expect(doneIn(rowB())).not.toBeNull();
    // The last open window has closed, so the page is read again, once.
    expect(refresh).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(UNDO_MS * 2);
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("reads the page once, when the later of two Undo windows ends", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <>
          <DoneTick course="mpre" plan="7-day" day={4} row={1} label="Mark A done" action={ok()} undo={ok()} />
          <DoneTick course="mpre" plan="7-day" day={4} row={2} label="Mark B done" action={ok()} undo={ok()} />
        </>,
      );
    });
    const dones = () =>
      [...container!.querySelectorAll("button")].filter((b) => (b.textContent ?? "").includes("Done"));
    await press(dones()[0]);
    await act(async () => {
      vi.advanceTimersByTime(2_000);
    });
    await press(dones()[0]);
    await act(async () => {
      vi.advanceTimersByTime(UNDO_MS - 2_000);
    });
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(2_000);
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("offers no Undo for a tick that did not land", async () => {
    mount(vi.fn(async () => ({ ok: false as const })), ok());
    await press(named("Done"));
    expect(container!.textContent).toContain("Could not save that tick.");
    expect(named("Undo")).toBeNull();
  });

  /**
   * 25 Dec 2026: a reader who pressed Done and went on to the next page
   * within the few seconds, then pressed Back, met the button again: the
   * browser had kept the page as it was before the press.
   */
  it("reads the page again when the row is left inside its window", async () => {
    mount(async () => ({ ok: true }), async () => ({ ok: true }));
    await act(async () => {
      container!.querySelector<HTMLButtonElement>("button.tick-btn")!.click();
    });
    expect(container!.textContent).toContain("Marked done.");
    expect(refresh).not.toHaveBeenCalled();
    act(() => root!.unmount());
    root = null;
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
