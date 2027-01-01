/**
 * Where a callout box may be cut across two pages, and the guard that stops
 * the build when the test print cannot say where the boxes are
 * (`scripts/pdf/box-gaps.ts`, fix round 1, 27 Oct 2026).
 *
 * Check round 1 found the Rule 1.13(c) box cut between "(1) ... or" and
 * "(2) ...", in the middle of a sentence, with its "Sarbanes-Oxley" sub-heading
 * left behind on the page before; and the Rule 5.5(d) box cut with its
 * "Foreign lawyers" sub-heading left behind. It also found that if Chromium
 * stopped writing link targets, nothing would split and nothing would say so.
 * These are plain functions, so no browser is needed: the parts below copy
 * what the page reports for those two boxes.
 */

import { describe, it, expect } from "vitest";
import type { Page } from "@playwright/test";
import {
  allowedCuts,
  checkMeasured,
  chooseCut,
  cssPageMargin,
  keptWholeWarning,
  printCssPageMargin,
  runsOn,
  splitBoxesAcrossGaps,
  type BoxInfo,
  type DestTop,
  type Measured,
  type PartInfo,
} from "../../scripts/pdf/box-gaps";

const part = (kind: PartInfo["kind"], text: string, extra: Partial<PartInfo> = {}): PartInfo => ({
  kind,
  list: -1,
  listStart: false,
  head: text.slice(0, 40),
  tail: text.slice(-40),
  holdsNext: false,
  subHeading: false,
  ...extra,
});
const p = (text: string, extra: Partial<PartInfo> = {}) => part("p", text, extra);
const row = (list: number, start: boolean, text: string) => part("row", text, { list, listStart: start });
const heading = (text: string) => p(text, { holdsNext: true, subHeading: true });

/** The Rule 1.13(c) box as the page reports it (label, then 16 parts). */
const rule113c: PartInfo[] = [
  p("Rule 1.13(c) — External reporting (permissive)"),
  p("Where the lawyer’s own efforts come up short —", { holdsNext: true }),
  row(0, true, "the highest authority either presses ahead with ... plainly amounts to a violation of law — and"),
  row(0, false, "the lawyer holds a reasonable belief that substantial injury ... is reasonably certain to follow,"),
  p("the lawyer is permitted to reveal information ... against the alleged violation."),
  heading("Sarbanes-Oxley (SOX) — Mandatory duties for securities lawyers"),
  p("Who qualifies: Lawyers representing a securities issuer ... whether filing is required."),
  p("Mandatory initial report: Once the lawyer has credible evidence ... the CLO and the CEO — is required."),
  p("CLO’s duty: The CLO then investigates and reports back to the securities lawyer with either", {
    holdsNext: true,
  }),
  row(1, true, "(1) a finding that no violation took place, or"),
  row(1, false, "(2) an account of the reasonable steps taken to secure an appropriate response from the client."),
  p("Mandatory escalation when CLO fails: ... a committee of outside directors."),
  p("Discretionary SEC disclosure: ... so far as the lawyer reasonably believes necessary:", { holdsNext: true }),
  row(2, true, "to prevent a material violation ... the issuer or its investors;"),
  row(2, false, "to prevent the issuer from committing ... administrative proceeding; or"),
  row(2, false, "to rectify the consequences ... the lawyer’s services were used."),
  p("Protection: A securities lawyer who complies in good faith ... to the board’s attention."),
];

/** The real body of a Letter page under print.css's margins: 792 - 54 - 57.6 points. */
const BODY = 680.4;

describe("runsOn: a part whose sentence goes on into the next part", () => {
  it("reads the end of a sentence, a list row, and a run-on", () => {
    expect(runsOn(p("Ends with a full stop."))).toBe(false);
    expect(runsOn(p("Ends with a bracket (Comment [7])"))).toBe(false);
    expect(runsOn(p("reports back to the securities lawyer with either"))).toBe(true);
    expect(runsOn(p("Where the lawyer’s own efforts come up short —"))).toBe(true);
    expect(runsOn(row(0, false, "(1) a finding that no violation took place, or"))).toBe(true);
    expect(runsOn(row(0, false, "to prevent ... its investors;"))).toBe(true);
    expect(runsOn(row(0, false, "Another lawyer (L); OR"))).toBe(true);
    // A list row with no full stop is a fragment, not a run-on.
    expect(runsOn(row(0, false, "Must still obtain pro hac vice admission before litigating in that state"))).toBe(false);
  });
});

describe("allowedCuts: where the Rule 1.13(c) box may be cut", () => {
  const ok = allowedCuts(rule113c, 1);
  const allowed = ok.flatMap((v, j) => (v ? [j] : []));

  it("never between (1) and (2), nor between their lead-in line and (1)", () => {
    expect(ok[9]).toBe(false);
    expect(ok[10]).toBe(false);
  });

  it("never after a lead-in or sub-heading, nor inside the SEC list's one sentence", () => {
    expect(ok[2]).toBe(false); // after "...come up short —"
    expect(ok[6]).toBe(false); // after the SOX sub-heading
    expect(ok[13]).toBe(false); // after "...believes necessary:"
    expect(ok[14]).toBe(false); // after "...investors;"
    expect(ok[15]).toBe(false); // after "...proceeding; or"
  });

  it("never before a paragraph that finishes the sentence above it", () => {
    expect(ok[4]).toBe(false); // "the lawyer is permitted..." after "...to follow,"
  });

  it("allows the cuts between whole sentences", () => {
    expect(allowed).toEqual([5, 7, 8, 11, 12, 16]);
  });

  it("glues a list to a line that runs straight into it", () => {
    const parts = [
      p("Label"),
      p("The CLO reports back with either", { holdsNext: true }),
      row(0, true, "a finding that no violation took place."),
      row(0, false, "an account of the reasonable steps taken."),
      p("Next sentence."),
    ];
    expect(allowedCuts(parts, 1)).toEqual([false, false, false, false, true]);
  });

  it("glues numbered (1), (2) rows to a lead-in that ends in a colon", () => {
    const parts = [
      p("Label"),
      p("The CLO must report one of two things:", { holdsNext: true }),
      row(0, true, "(1) a finding that no violation took place."),
      row(0, false, "(2) an account of the reasonable steps taken."),
      p("Next sentence."),
    ];
    expect(allowedCuts(parts, 1)[3]).toBe(false);
  });

  it("lets a list right under the label split between whole rows", () => {
    const parts = [
      p("Rule 1.15(e) — Third-party claims", { holdsNext: true }),
      row(0, true, "Comment [4]: third parties may have lawful claims."),
      row(0, false, "The disputed portion must remain in trust."),
      row(0, false, "The undisputed portion must be delivered promptly."),
    ];
    expect(allowedCuts(parts, 1)).toEqual([false, false, true, true]);
  });
});

describe("allowedCuts: a list under a sub-heading or a plain title line (fix round 2)", () => {
  const rows = [
    row(0, true, "Judges must comply."),
    row(0, false, "Magistrates must comply."),
    row(0, false, "Referees must comply."),
    row(0, false, "Special masters must comply."),
  ];

  it("cuts between whole-sentence rows under a bold sub-heading with no colon", () => {
    const parts = [p("Label"), p("Who the rule reaches", { holdsNext: true, subHeading: true }), ...rows];
    // Never right after the sub-heading (2); between any two rows (3, 4, 5).
    expect(allowedCuts(parts, 1)).toEqual([false, false, false, true, true, true]);
  });

  it("cuts between rows under a bold sub-heading that ends in a colon, even numbered ones", () => {
    const parts = [
      p("Label"),
      p("How remittal is done:", { holdsNext: true, subHeading: true }),
      row(0, true, "(1) The judge discloses the basis on the record."),
      row(0, false, "(2) The parties and lawyers confer without the judge."),
      row(0, false, "(3) The agreement is put on the record."),
    ];
    expect(allowedCuts(parts, 1)).toEqual([false, false, false, true, true]);
  });

  it("cuts between whole-sentence rows under a plain line with no full stop", () => {
    const parts = [p("Label"), p("Four triggers count under CJC Terminology", { holdsNext: true }), ...rows];
    expect(allowedCuts(parts, 1)).toEqual([false, false, false, true, true, true]);
  });

  it("still glues a real run-on: '...with either', then (1) and (2)", () => {
    const parts = [
      p("Label"),
      p("The CLO reports back to the securities lawyer with either", { holdsNext: true }),
      row(0, true, "(1) a finding that no violation took place, or"),
      row(0, false, "(2) an account of the reasonable steps taken."),
      p("Next sentence."),
    ];
    expect(allowedCuts(parts, 1)).toEqual([false, false, false, false, true]);
  });

  it("still glues a bold line that runs on ('...with either' in bold)", () => {
    const parts = [
      p("Label"),
      p("The CLO reports back with either", { holdsNext: true, subHeading: true }),
      row(0, true, "a finding that no violation took place."),
      row(0, false, "an account of the reasonable steps taken."),
      p("Next sentence."),
    ];
    expect(allowedCuts(parts, 1)).toEqual([false, false, false, false, true]);
  });

  it("still glues rows that finish a plain line's sentence", () => {
    const parts = [
      p("Label"),
      p("A lawyer may reveal information to the extent necessary", { holdsNext: true }),
      row(0, true, "to prevent reasonably certain death;"),
      row(0, false, "to prevent a crime or fraud; or"),
      row(0, false, "to secure legal advice."),
      p("Next sentence."),
    ];
    expect(allowedCuts(parts, 1)).toEqual([false, false, false, false, false, true]);
  });
});

describe("allowedCuts: a bold line that is half a sentence (round 3 gap 1, 1 Nov 2026)", () => {
  it("glues lower-case rows to a bold sentence stem with no end mark", () => {
    // Before, any bold line read as a title, so a cut could fall between
    // these rows, inside the sentence.
    const parts = [
      p("Label"),
      p("A lawyer may reveal information to prevent", { holdsNext: true, subHeading: true }),
      row(0, true, "reasonably certain death"),
      row(0, false, "substantial bodily harm"),
      row(0, false, "a crime or fraud"),
      p("Next sentence."),
    ];
    expect(allowedCuts(parts, 1)).toEqual([false, false, false, false, false, true]);
  });

  it("glues two lower-case rows to a bold line ending in 'that'", () => {
    const parts = [
      p("Label"),
      p("The judge must disclose on the record that", { holdsNext: true, subHeading: true }),
      row(0, true, "the judge has an interest in the case"),
      row(0, false, "the parties may waive the conflict"),
      p("Next sentence."),
    ];
    expect(allowedCuts(parts, 1)).toEqual([false, false, false, false, true]);
  });

  it("glues numbered rows that start in lower case under a bold line ending in a colon, as a plain line would", () => {
    const rows = [
      row(0, true, "(1) the client persists in a crime"),
      row(0, false, "(2) the client insists on a repugnant course"),
      row(0, false, "(3) other good cause exists"),
    ];
    const bold = [p("Label"), p("The lawyer MAY withdraw if:", { holdsNext: true, subHeading: true }), ...rows];
    const plain = [p("Label"), p("The lawyer MAY withdraw if:", { holdsNext: true }), ...rows];
    expect(allowedCuts(bold, 1)).toEqual([false, false, false, false, false]);
    expect(allowedCuts(bold, 1)).toEqual(allowedCuts(plain, 1));
  });

  it("still cuts between capitalised rows under a bold title with no end mark", () => {
    const parts = [
      p("Label"),
      p("Categories the rule does not reach", { holdsNext: true, subHeading: true }),
      row(0, true, "Services rendered without pay"),
      row(0, false, "Activities of a bar association"),
    ];
    expect(allowedCuts(parts, 1)).toEqual([false, false, false, true]);
  });
});

describe("chooseCut: the sub-heading travels with its rows", () => {
  const n = rule113c.length;
  // The test print where the box breaks freely (book file page 221): every
  // part up to "(1)" lands on page 218, "(2)" and the rest on 219.
  const tops = [272, 290, 312, 362, 418, 469, 492, 529, 579, 602];
  const pos: (DestTop | undefined)[] = rule113c.map((_, j) =>
    j < tops.length ? { page: 218, top: tops[j] } : { page: 219, top: (j - tops.length) * 40 },
  );
  const heights = rule113c.map((_, j) => (j < tops.length - 1 ? tops[j + 1] - tops[j] - 4 : 36));
  const u = { pos, heights, marginsBelow: Array(n).fill(4), padBottom: 8, parts: rule113c, firstContent: 1 };

  // Moved down the page by so many points: how much is left blank by a cut
  // before the sub-heading depends on it.
  const moved = (by: number) => ({
    ...u,
    pos: pos.map((d) => d && (d.page === 218 ? { page: 218, top: d.top + by } : d)),
  });

  it("cuts before the SOX sub-heading when that leaves no more than a quarter of the page blank", () => {
    expect(chooseCut(moved(40), BODY)).toBe(5);
  });

  it("takes the last allowed cut when the sub-heading would leave more than that blank", () => {
    // The cut falls later, but still at a sentence's end (before "CLO's
    // duty"), never between (1) and (2).
    expect(chooseCut(moved(0), BODY)).toBe(8);
    expect(chooseCut(moved(-250), BODY)).toBe(8);
  });

  it("never leaves less than two lines of the box on either page", () => {
    const three = {
      parts: [p("A label"), p("First sentence."), p("Second sentence."), p("Third sentence.")],
      marginsBelow: [0, 0, 0, 0],
      padBottom: 0,
      firstContent: 1,
    };
    const at = (page: number, top: number): DestTop => ({ page, top });
    // The last part is one line: the cut before it would leave that line
    // alone under "(continued)", so the cut falls one part earlier.
    expect(
      chooseCut({ ...three, heights: [12, 40, 40, 13], pos: [at(1, 500), at(1, 512), at(1, 552), at(2, 0)] }, BODY),
    ).toBe(2);
    // And a one-line first part is not left alone under the label.
    expect(
      chooseCut({ ...three, heights: [12, 13, 400, 40], pos: [at(1, 600), at(1, 612), at(2, 0), at(2, 400)] }, BODY),
    ).toBeNull();
  });

  it("keeps the box whole when no allowed cut fits", () => {
    const tight = { ...u, pos: pos.map((d, j) => (j <= 1 ? d : { page: 219, top: j })) };
    expect(chooseCut(tight, BODY)).toBeNull();
  });
});

describe("checkMeasured: the build stops when the boxes cannot be found", () => {
  const box = (i: number): BoxInfo => ({
    i,
    label: `BOX ${i}`,
    section: 0,
    hasBefore: true,
    chainId: `box-gaps-c${i}`,
    prevId: null,
    prevHeight: 0,
    prevDrawn: false,
    boxId: `box-gaps-b${i}`,
    contId: null,
    at: null,
    firstContent: 1,
    parts: [],
  });
  const measured = (ids: string[], text = 100): Measured => ({
    dests: new Map(ids.map((id) => [id, { page: 3, top: 10 }])),
    lastTextBottom: () => text,
  });

  it("passes when every box and chain has a position and the page shows text", () => {
    expect(() => checkMeasured([box(0), box(1)], measured(["box-gaps-c0", "box-gaps-b0", "box-gaps-c1", "box-gaps-b1"]))).not.toThrow();
  });

  it("stops when Chromium wrote no link targets at all", () => {
    expect(() => checkMeasured([box(0)], measured([]))).toThrow(/no position for 2 of 2 box targets/);
  });

  it("stops when one box's target is missing", () => {
    expect(() => checkMeasured([box(0), box(1)], measured(["box-gaps-c0", "box-gaps-b0", "box-gaps-c1"]))).toThrow(
      /box-gaps-b1/,
    );
  });

  it("stops when a split's (continued) part has no position", () => {
    const split = { ...box(0), contId: "box-gaps-k0", at: 3 };
    expect(() => checkMeasured([split], measured(["box-gaps-c0", "box-gaps-b0"]))).toThrow(/box-gaps-k0/);
  });

  it("stops when the text reader finds no text on a page that holds a box", () => {
    expect(() => checkMeasured([box(0)], measured(["box-gaps-c0", "box-gaps-b0"], 0))).toThrow(/found no text/);
  });

  it("does nothing on a page with no boxes", () => {
    expect(() => checkMeasured([], measured([]))).not.toThrow();
  });
});

describe("cssPageMargin: the page edges come from print.css (fix round 2)", () => {
  it("reads one to four lengths the CSS way, in points", () => {
    expect(cssPageMargin("@page { size: Letter; margin: 0.85in 0.85in 0.9in 0.85in; }")).toEqual({
      top: 0.85 * 72,
      right: 0.85 * 72,
      bottom: 0.9 * 72,
      left: 0.85 * 72,
    });
    expect(cssPageMargin("@page { margin: 36pt; }")).toEqual({ top: 36, right: 36, bottom: 36, left: 36 });
    expect(cssPageMargin("@page { margin: 10pt 20pt; }")).toEqual({ top: 10, right: 20, bottom: 10, left: 20 });
    expect(cssPageMargin("@page { margin: 10pt 20pt 30pt; }")).toEqual({ top: 10, right: 20, bottom: 30, left: 20 });
  });

  it("stops rather than guess", () => {
    expect(() => cssPageMargin("body { margin: 0; }")).toThrow(/no plain @page/);
    expect(() => cssPageMargin("@page { size: Letter; }")).toThrow(/sets no margin/);
    expect(() => cssPageMargin("@page { margin: auto; }")).toThrow(/cannot read/);
    expect(() => cssPageMargin("@page { margin: 1in; margin-top: 2in; }")).toThrow(/margin-top/);
  });

  it("stops on a comment inside @page or a second @page block (round 3 gap 2, 1 Nov 2026)", () => {
    // Before, both read a wrong number with no error: the comment's old 1 in,
    // or only the first of two blocks.
    expect(() => cssPageMargin("@page { /* was margin: 1in; */ margin: 0.85in; }")).toThrow(/holds a comment/);
    expect(() => cssPageMargin("@page { margin: 0.85in; /* old: 1in */ }")).toThrow(/holds a comment/);
    expect(() => cssPageMargin("@page { margin: 0.85in; }\n.x { color: red; }\n@page { margin: 1in; }")).toThrow(
      /more than one plain @page/,
    );
    // A comment outside the block, and a named page rule, are still fine.
    expect(cssPageMargin("/* page edges */ @page { margin: 36pt; } @page :first { margin-top: 0; }").top).toBe(36);
  });

  it("gives the real body of the book's pages: 0.75 in top, 0.8 in bottom", () => {
    const m = printCssPageMargin();
    expect(m.top).toBeCloseTo(54, 5);
    expect(m.bottom).toBeCloseTo(57.6, 5);
    expect(792 - m.top - m.bottom).toBeCloseTo(BODY, 5);
  });
});

/**
 * A stand-in for the browser page: it answers the four page calls the way
 * the real page would for one box, so the whole split loop runs without a
 * browser (fix round 2).
 */
function fakeRun(o: { parts: PartInfo[]; units: { heights: number[]; pos: DestTop[] }; textBefore: number; contPage?: number }) {
  let tagged: [number, number][] = [];
  const box = (): BoxInfo => ({
    i: 0,
    label: "RULE 9.9 — A TEST BOX",
    section: 0,
    hasBefore: true,
    chainId: "c0",
    prevId: null,
    prevHeight: 0,
    prevDrawn: false,
    boxId: "b0",
    contId: tagged.length ? "k0" : null,
    at: tagged.length ? tagged[0][1] : null,
    firstContent: 1,
    parts: o.parts,
  });
  const ids = o.parts.map((_, j) => `u${j}`);
  const page = {
    evaluate: async (fn: unknown, arg?: { op: string; plan: [number, number][] }) => {
      if (typeof fn === "string" || !arg) return undefined;
      if (arg.op === "count") return 1;
      if (arg.op === "tag") {
        tagged = arg.plan;
        return [box()];
      }
      if (arg.op === "units")
        return [{ i: 0, ids, heights: o.units.heights, marginsBelow: ids.map(() => 0), parts: o.parts, firstContent: 1, padBottom: 0 }];
      return 0; // "clean"
    },
  } as unknown as Page;
  const measure = async (): Promise<Measured> => {
    const dests = new Map<string, DestTop>([
      // The box was pushed to the top of page 5.
      ["c0", { page: 5, top: 0 }],
      ["b0", { page: 5, top: 0 }],
      ...ids.map((id, j): [string, DestTop] => [id, o.units.pos[j]]),
    ]);
    if (tagged.length) dests.set("k0", { page: o.contPage ?? 6, top: 0 });
    return { dests, lastTextBottom: (pg: number) => (pg === 4 ? o.textBefore : 300) };
  };
  const warnings: string[] = [];
  const run = () =>
    splitBoxesAcrossGaps(page, { prepare: async () => {}, measure, bodyHeight: BODY, warn: (m) => warnings.push(m) });
  return { run, warnings };
}

describe("splitBoxesAcrossGaps: a box that needs a split but has no allowed cut says so (fix round 2)", () => {
  it("warns, naming the box, its page and how blank, when no cut is found", async () => {
    // A label and one long paragraph: nothing to cut between.
    const { run, warnings } = fakeRun({
      parts: [p("Rule 9.9 — A test box"), p("One very long paragraph that fills more than a page.")],
      units: { heights: [20, 900], pos: [{ page: 4, top: 600 }, { page: 4, top: 620 }] },
      textBefore: 100,
    });
    expect(await run()).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"RULE 9.9 — A TEST BOX" stays whole');
    expect(warnings[0]).toContain("page 4");
    expect(warnings[0]).toContain(`${(((BODY - 100) / BODY) * 100).toFixed(1)}% blank`);
  });

  it("warns when a split that did not hold has no allowed cut before it", async () => {
    // The cut before "Second sentence." is allowed, but the "(continued)"
    // half lands two pages on, so the split does not hold; there is no
    // allowed cut before it, so the box stays whole.
    const { run, warnings } = fakeRun({
      parts: [p("Rule 9.9 — A test box"), p("First sentence."), p("Second sentence.")],
      units: { heights: [20, 20, 400], pos: [{ page: 4, top: 600 }, { page: 4, top: 620 }, { page: 5, top: 0 }] },
      textBefore: 100,
      contPage: 7,
    });
    expect(await run()).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("page 4");
  });

  it("keeps the box whole without a word when the page before is part blank, but not half", async () => {
    const { run, warnings } = fakeRun({
      parts: [p("Rule 9.9 — A test box"), p("One very long paragraph.")],
      units: { heights: [20, 900], pos: [{ page: 4, top: 600 }, { page: 4, top: 620 }] },
      textBefore: BODY * 0.7,
    });
    expect(await run()).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("splits nothing when the page before is nearly full", async () => {
    const { run, warnings } = fakeRun({
      parts: [p("Rule 9.9 — A test box"), p("One very long paragraph.")],
      units: { heights: [20, 900], pos: [{ page: 4, top: 600 }, { page: 4, top: 620 }] },
      textBefore: BODY * 0.9,
    });
    expect(await run()).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("formats the warning with the label, page and share", () => {
    expect(keptWholeWarning("RULE 1.9 — X", { page: 12, blank: 0.6234 })).toMatch(
      /"RULE 1\.9 — X" stays whole, but page 12 before it .* is 62\.3% blank, more than half/,
    );
  });
});
