import { describe, it, expect } from "vitest";
import {
  clock,
  clockLong,
  examKeyAction,
  inField,
} from "@/components/exams/keys";

describe("the exam's keys", () => {
  it("marks with 1 to 4 and moves with the arrows, N and P", () => {
    expect(examKeyAction("1")).toEqual({ kind: "pick", index: 0 });
    expect(examKeyAction("4")).toEqual({ kind: "pick", index: 3 });
    expect(examKeyAction("5")).toBeNull();
    for (const key of ["ArrowRight", "n", "N"])
      expect(examKeyAction(key)).toEqual({ kind: "move", step: 1 });
    for (const key of ["ArrowLeft", "p", "P"])
      expect(examKeyAction(key)).toEqual({ kind: "move", step: -1 });
    expect(examKeyAction("Enter")).toBeNull();
  });

  it("gives up and down to the choices, but only inside them", () => {
    // Outside the group they stay the page's scroll keys: a sixty-cell strip
    // and a long stem mean there is always something to scroll to.
    expect(examKeyAction("ArrowUp")).toBeNull();
    expect(examKeyAction("ArrowDown")).toBeNull();
    // Inside it they are the radio group's own keys, which is what ARIA says
    // a focused radio group owns.
    expect(examKeyAction("ArrowDown", true)).toEqual({ kind: "step", step: 1 });
    expect(examKeyAction("ArrowUp", true)).toEqual({ kind: "step", step: -1 });
    // Left and right stay the paper's, in the group or out of it: the group
    // is vertical, so the two never want the same press.
    expect(examKeyAction("ArrowRight", true)).toEqual({ kind: "move", step: 1 });
    expect(examKeyAction("ArrowLeft", true)).toEqual({ kind: "move", step: -1 });
    expect(examKeyAction("2", true)).toEqual({ kind: "pick", index: 1 });
  });

  it("leaves a key alone when it was typed into a field", () => {
    expect(inField(null)).toBe(false);
    expect(inField({ tagName: "BUTTON" } as unknown as EventTarget)).toBe(false);
    expect(inField({ tagName: "INPUT" } as unknown as EventTarget)).toBe(true);
    expect(inField({ tagName: "TEXTAREA" } as unknown as EventTarget)).toBe(true);
    expect(
      inField({ tagName: "DIV", isContentEditable: true } as unknown as EventTarget),
    ).toBe(true);
  });

  it("prints hours only once there is an hour, and never a negative", () => {
    expect(clock(100 * 60)).toBe("1:40:00");
    expect(clock(4990)).toBe("1:23:10");
    expect(clock(3599)).toBe("59:59");
    expect(clock(64)).toBe("1:04");
    expect(clock(0)).toBe("0:00");
    expect(clock(-90)).toBe("0:00");
  });

  it("prints the long clock with the hour always on it", () => {
    // The results line puts the time taken beside the time allowed, and two
    // clocks of different shapes in one sentence is a sentence to re-read.
    expect(clockLong(104)).toBe("0:01:44");
    expect(clockLong(100 * 60)).toBe("1:40:00");
    expect(clockLong(0)).toBe("0:00:00");
    expect(clockLong(-5)).toBe("0:00:00");
  });
});
