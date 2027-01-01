/**
 * The last cell of a plan row — the one cell on it that is a control.
 *
 * Three states: a row that is done shows a set tick, a self-paced row shows
 * its verb, and a dated row that is not done shows both an Open link and the
 * Done button (P3 in the pre-beta audit) — Open is the row's own link made
 * visible, Done is the second thing in the cell. Both the verb and the Open
 * link are the row's own link twice over, so the thing worth pinning is that
 * they are hidden from the keyboard and from a screen reader: one row, one
 * tab stop, one destination.
 */

import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PlanRow } from "@/components/plan/PlanRow";
import type { RowState } from "@/lib/study/plan-progress";

// The Done button reaches for the router the moment it renders; nothing in
// this file presses it, so the stub only has to exist.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const action = async () => ({ ok: true as const });

const html = (state: RowState) =>
  renderToStaticMarkup(
    <PlanRow
      course="mpre"
      plan="self-paced"
      state={state}
      index={1}
      action={action}
    />,
  );

const selfPaced = (over: Partial<RowState> = {}): RowState => ({
  day: 0,
  row: 0,
  title: "Read Ch 3",
  meta: "6 sections left",
  href: "/mpre/chapters/3/3.1",
  done: false,
  source: "none",
  verb: "Start",
  ...over,
});

describe("a self-paced row", () => {
  const out = html(selfPaced());

  it("puts the verb in the cell a dated row keeps its Done button in", () => {
    expect(out).toContain('class="ta"');
    expect(out).toContain('class="tick-verb"');
    expect(out).toContain(">Start</a>");
  });

  it("hides the verb from the keyboard and the screen reader", () => {
    // The title is the control; the verb is the same link made visible.
    expect(out).toContain('tabindex="-1"');
    expect(out).toContain('aria-hidden="true"');
    expect(out).toContain('href="/mpre/chapters/3/3.1"');
  });

  it("marks the row so its hover arrow stands down", () => {
    expect(out).toContain("trow-verb");
  });

  it("stretches the title over the whole row, and only the title", () => {
    expect(out).toContain('class="tt-go tt-stretch"');
    // One link over the row, not one per cell: still a single tab stop.
    expect([...out.matchAll(/<a /g)]).toHaveLength(2); // the title, and the verb
    expect([...out.matchAll(/tt-stretch/g)]).toHaveLength(1);
  });

  it("shows no verb on a row with nowhere to go", () => {
    const out = html(
      selfPaced({ title: "Every chapter read", href: "", done: true, verb: undefined }),
    );
    expect(out).not.toContain("tick-verb");
    expect(out).toContain("tick-set");
  });
});

describe("a dated row", () => {
  const dated = (over: Partial<RowState> = {}): RowState => ({
    day: 4,
    row: 1,
    title: "Round 1 · Confidentiality and privilege",
    meta: "30 q",
    href: "/mpre/practice/rounds/1",
    done: false,
    source: "none",
    ...over,
  });

  it("adds an Open link beside its Done button (P3 pre-beta audit)", () => {
    const out = html(dated());
    expect(out).toContain("tick-btn");
    expect(out).toContain('class="tick-verb"');
    expect(out).toContain(">Open</a>");
    // the row's arrow stands down the same way it does for a self-paced verb
    expect(out).toContain("trow-verb");
    // The row is stretched here too, and the Done button is raised back over
    // it: opening a row and ticking it are different intentions.
    expect(out).toContain("tt-stretch");
    expect(out).toContain('class="tick-raise"');
    expect(out.indexOf("tick-raise")).toBeLessThan(out.indexOf("tick-btn"));
  });

  it("hides the Open link from the keyboard and the screen reader", () => {
    const out = html(dated());
    expect(out).toContain('tabindex="-1"');
    expect(out).toContain('aria-hidden="true"');
    // both the title and the Open link point at the row's own target
    const hrefs = out.match(/href="\/mpre\/practice\/rounds\/1"/g) ?? [];
    expect(hrefs).toHaveLength(2);
  });

  it("shows only the Done button when the row has nowhere to open", () => {
    const out = html(dated({ href: "" }));
    expect(out).toContain("tick-btn");
    expect(out).not.toContain("tick-verb");
    expect(out).not.toContain("trow-verb");
  });
});
