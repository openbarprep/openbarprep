// @vitest-environment jsdom

/**
 * F3-12 on the plan form, in a browser-like DOM.
 *
 * Once an exam date is typed, plans that end on or after it are greyed out
 * and cannot be chosen, each with a line saying why, and the longest plan
 * that fits is picked for the reader. A pick that still fits is left alone.
 * An empty date field is marked `data-empty`, which the stylesheet uses to
 * hide the date Safari is thought to draw in an empty field (the Start page
 * used to look as if today was already chosen). A half-typed date is not
 * empty, and the rule is kept to WebKit browsers so the others keep their
 * own format hint.
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { EnrollmentForm } from "@/components/plan/EnrollmentForm";
import { planChoices } from "@/components/plan/choices";
import { getPlans } from "@/lib/content/plans";
import type { EnrollmentFormState } from "@/components/plan/form-state";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const choices = planChoices(getPlans("mpre"));
const noop = async (): Promise<EnrollmentFormState> => ({});

let container: HTMLDivElement | null = null;
let root: Root | null = null;

/** `YYYY-MM-DD`, `days` from the browser's today: what the form counts from. */
function inDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("en-CA");
}

function mount(over: Partial<Parameters<typeof EnrollmentForm>[0]> = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <EnrollmentForm
        course="mpre"
        plans={choices}
        examDate={null}
        plan={null}
        submit="Start the plan"
        action={noop}
        {...over}
      />,
    );
  });
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.restoreAllMocks();
});

const field = () => container!.querySelector<HTMLInputElement>('input[name="examDate"]')!;
const radioFor = (id: string) =>
  container!.querySelector<HTMLInputElement>(`input[name="plan"][value="${id}"]`)!;
const rowFor = (id: string) => radioFor(id).closest("label")!;

/** Type a date the way a reader does: the value changes, then the event. */
function typeDate(value: string) {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
    field().dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("the plan form and the exam date", () => {
  it("greys out the plans that end after the exam, says why, and picks the longest that fits", () => {
    mount();
    typeDate(inDays(10));
    expect(radioFor("1-month").disabled).toBe(true);
    expect(radioFor("14-day").disabled).toBe(true);
    expect(radioFor("7-day").disabled).toBe(false);
    expect(radioFor("self-paced").disabled).toBe(false);
    expect(rowFor("14-day").className).toContain("planrow-off");
    expect(rowFor("14-day").textContent).toContain("The 14-day plan ends after your exam.");
    expect(rowFor("1-month").textContent).toContain("The 1-month plan ends after your exam.");
    expect(rowFor("7-day").textContent).not.toContain("ends after your exam");
    // Picked for the reader: the 7-day plan, the longest that fits.
    expect(radioFor("7-day").checked).toBe(true);
    expect(rowFor("7-day").className).toContain("planrow-on");
  });

  it("picks the 1-month plan when the exam is far enough off", () => {
    mount();
    typeDate(inDays(60));
    expect(container!.textContent).not.toContain("ends after your exam");
    expect(radioFor("1-month").checked).toBe(true);
  });

  it("falls back to self-paced when no timed plan fits", () => {
    mount();
    typeDate(inDays(3));
    expect(radioFor("7-day").disabled).toBe(true);
    expect(radioFor("self-paced").checked).toBe(true);
  });

  it("leaves a pick that still fits alone", () => {
    mount({ plan: "7-day" });
    typeDate(inDays(60));
    expect(radioFor("7-day").checked).toBe(true);
    expect(radioFor("1-month").checked).toBe(false);
  });

  it("moves a pick that no longer fits to the longest that does", () => {
    mount({ plan: "1-month" });
    typeDate(inDays(20));
    expect(radioFor("1-month").disabled).toBe(true);
    expect(radioFor("14-day").checked).toBe(true);
  });

  it("counts the reader's own plan from the day it started", () => {
    // Day 10 of 14: five days left, so an exam in six days still fits it.
    mount({ plan: "14-day", planStart: inDays(-9), examDate: inDays(6) });
    expect(radioFor("14-day").disabled).toBe(false);
    expect(radioFor("14-day").checked).toBe(true);
  });

  it("marks the date field empty until a date is in it", () => {
    mount();
    expect(field().getAttribute("data-empty")).toBe("true");
    expect(field().value).toBe("");
    typeDate(inDays(30));
    expect(field().hasAttribute("data-empty")).toBe(false);
  });

  it("keeps a half-typed date on screen: a date the browser holds in part is not empty", () => {
    mount();
    expect(field().getAttribute("data-empty")).toBe("true");
    // Only the month typed: the value is still "", but the browser holds the
    // part as bad input. No change event comes; leaving the field is when it
    // is read.
    Object.defineProperty(field(), "validity", {
      configurable: true,
      value: { badInput: true },
    });
    act(() => {
      field().dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(field().value).toBe("");
    expect(field().hasAttribute("data-empty")).toBe(false);
    // Cleared again, truly empty: marked again.
    Object.defineProperty(field(), "validity", {
      configurable: true,
      value: { badInput: false },
    });
    act(() => {
      field().dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(field().getAttribute("data-empty")).toBe("true");
  });

  it("hides an empty date only in WebKit browsers, and only when the reader is not in it", () => {
    const css = readFileSync("src/app/styles/plan.css", "utf8");
    const block = /@supports \(font: -apple-system-body\) \{([\s\S]*?)\n\}/.exec(css);
    expect(block).not.toBeNull();
    const rules = css.split("\n").filter((l) => l.includes("#examDate") && l.includes("transparent"));
    expect(rules).toHaveLength(2);
    for (const rule of rules) {
      expect(block![1]).toContain(rule.trim());
      expect(rule).toContain('[data-empty="true"]:not(:focus)');
    }
  });

  it("greys nothing out before a date is typed", () => {
    mount();
    expect(container!.querySelectorAll("input[name=plan]:disabled")).toHaveLength(0);
    expect(container!.querySelector('input[name="plan"]:checked')).toBeNull();
  });
});

/**
 * 5 Nov lint-rules work: the zone and the day are read through React's
 * `useSyncExternalStore` rather than set in an effect. The server's markup
 * and the first browser render must still agree (UTC, no `min`), and the
 * browser's own values must still arrive straight after.
 */
describe("the plan form's zone and today, server markup then browser", () => {
  function form() {
    return (
      <EnrollmentForm
        course="mpre"
        plans={choices}
        examDate={null}
        plan={null}
        submit="Start the plan"
        action={noop}
      />
    );
  }

  function stubZone(timeZone: string) {
    const real = Intl.DateTimeFormat.prototype.resolvedOptions;
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(
      function (this: Intl.DateTimeFormat) {
        return { ...real.call(this), timeZone };
      },
    );
  }

  const tz = () => container!.querySelector<HTMLInputElement>('input[name="tz"]')!.value;

  it("hydrates on the server's UTC and no min, then takes the reader's zone and today", () => {
    stubZone("Asia/Kolkata");
    const html = renderToString(form());
    expect(html).toContain('name="tz" value="UTC"');
    expect(html).not.toContain("min=");
    container = document.createElement("div");
    container.innerHTML = html;
    document.body.appendChild(container);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    act(() => {
      root = hydrateRoot(container!, form());
    });
    expect(errors).not.toHaveBeenCalled();
    expect(tz()).toBe("Asia/Kolkata");
    expect(field().min).toBe(inDays(0));
  });

  it("has the reader's zone and today on a page drawn in the browser", () => {
    stubZone("America/New_York");
    mount();
    expect(tz()).toBe("America/New_York");
    expect(field().min).toBe(inDays(0));
  });

  it("falls back to UTC when the browser names no zone", () => {
    stubZone("");
    mount();
    expect(tz()).toBe("UTC");
  });
});
