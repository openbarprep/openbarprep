/**
 * The readiness block's three states, as markup.
 *
 * The one that matters is the third: a readiness that could not be read must
 * not print as 0% under an empty bar. Nought per cent is a statement about the
 * reader, and a database that did not answer has not earned it — so the number
 * goes and the bar goes with it, because an empty bar is still a bar and reads
 * as zero to anyone looking rather than reading.
 */

import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Readiness } from "@/components/plan/Readiness";

const html = (props: Parameters<typeof Readiness>[0]) =>
  renderToStaticMarkup(<Readiness {...props} />);

/** How many segments the bar drew, lit and unlit. */
const segments = (s: string) => (s.match(/<i /g) ?? []).length;

describe("Readiness with a number", () => {
  const out = html({ percent: 48 });

  it("prints the number, the label and twenty segments", () => {
    expect(out).toContain("Readiness");
    expect(out).toContain("48");
    expect(segments(out)).toBe(20);
    expect(out).toContain('aria-valuenow="48"');
  });

  it("clamps and rounds whatever it is handed", () => {
    expect(html({ percent: 103 })).toContain('aria-valuenow="100"');
    expect(html({ percent: -8 })).toContain('aria-valuenow="0"');
    expect(html({ percent: 48.6 })).toContain('aria-valuenow="49"');
    expect(html({ percent: Number.NaN })).toContain('aria-valuenow="0"');
  });

  // Zero is a real answer and keeps its bar; what it does not get is a lit
  // edge segment, which would read as "you have started".
  it("draws no lit segment at zero", () => {
    const zero = html({ percent: 0 });
    expect(segments(zero)).toBe(20);
    expect(zero).not.toContain('class="on"');
    expect(zero).not.toContain('class="edge"');
  });

  it("is an h1 only when the page asks for one", () => {
    expect(html({ percent: 48, heading: true })).toContain("<h1");
    expect(out).not.toContain("<h1");
  });
});

describe("Readiness when every condition is met", () => {
  const out = html({ percent: 96, ready: true, heading: true });

  it("says the word and keeps the number on the small line", () => {
    expect(out).toContain("Ready.");
    expect(out).toContain("Readiness 96%");
    expect(out).toContain('aria-valuenow="96"');
  });
});

describe("Readiness when it could not be read", () => {
  const out = html({ percent: null });

  it("prints no number and no bar", () => {
    expect(out).toContain("not read just now");
    expect(out).not.toContain('class="rdy-n"');
    expect(out).not.toContain("segbar");
    expect(segments(out)).toBe(0);
  });

  // The whole point: nothing on the block may read as a zero.
  it("never says nought per cent", () => {
    expect(out).not.toContain("0%");
    expect(out).not.toContain("aria-valuenow");
    expect(out).not.toContain('role="progressbar"');
  });

  it("keeps its label and its place on the page", () => {
    expect(out).toContain("Readiness");
    expect(out).toContain('class="rdy"');
  });

  it("is still the heading when the page asked for one", () => {
    expect(html({ percent: null, heading: true })).toContain("<h1");
  });
});

/**
 * The other reason there is no number: a reader who has done nothing yet.
 *
 * The read went fine. What comes back is the logistic's intercept with the
 * 0.3 mastery prior on top of it — about 19% — and printing that over an
 * empty page would be telling a reader who has just signed up how ready they
 * are for an exam they have not opened a page of. So the block says what
 * would make it measurable instead, and it says it where the number was.
 */
describe("Readiness with nothing to measure", () => {
  const out = html({ percent: 19, evidence: false });

  it("prints the line and no number", () => {
    expect(out).toContain("Nothing to measure yet.");
    expect(out).toContain("Read a chapter or answer a question.");
    expect(out).not.toContain("19");
    expect(out).not.toContain('class="rdy-n"');
  });

  it("draws no bar", () => {
    expect(out).not.toContain("aria-valuenow");
    expect(out).not.toContain('role="progressbar"');
    expect(out).not.toContain("segbar");
    expect(segments(out)).toBe(0);
  });

  it("keeps its label, its shape and its place on the page", () => {
    expect(out).toContain("Readiness");
    expect(out).toContain('class="rdy"');
    expect(out).toContain("rdy-none");
    expect(html({ percent: 19, evidence: false, heading: true })).toContain("<h1");
  });

  // A failed read is the older state and the truer one: a summary that never
  // arrived cannot tell us whether there was anything in it to measure.
  it("says it could not be read when there was no read at all", () => {
    const none = html({ percent: null, evidence: false });
    expect(none).toContain("not read just now");
    expect(none).not.toContain("Nothing to measure yet.");
  });

  // The default is the way round that cannot invent this state by accident.
  it("prints the number when nobody says otherwise", () => {
    expect(html({ percent: 19 })).toContain('aria-valuenow="19"');
  });
});
