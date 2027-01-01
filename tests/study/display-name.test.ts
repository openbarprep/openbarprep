/**
 * The display name, as the gate in front of the write sees it.
 *
 * A table rather than a test each: the rule is "trimmed, one to forty
 * characters, something in it a person could read", and a table is the shape
 * that keeps every corner of it on one screen.
 */

import { describe, it, expect } from "vitest";
import { validateDisplayName, DISPLAY_NAME_MAX } from "@/lib/study/validate";

/** `[what was posted, what comes back]` — a string is the cleaned name. */
const TABLE: [unknown, string | { reason: string }][] = [
  [{ displayName: "Maya" }, "Maya"],
  [{ displayName: "  Maya Ortiz  " }, "Maya Ortiz"],
  [{ displayName: "José Ruiz-O'Neill" }, "José Ruiz-O'Neill"],
  [{ displayName: "李明" }, "李明"],
  [{ displayName: "42" }, "42"],
  [{ displayName: "A".repeat(40) }, "A".repeat(40)],

  // Nothing a person could read.
  [{ displayName: "" }, { reason: "name" }],
  [{ displayName: "   " }, { reason: "name" }],
  [{ displayName: "···" }, { reason: "name" }],
  [{ displayName: "🙂" }, { reason: "name" }],
  // Control characters: a bell, a newline or a tab in the middle of a name is
  // not a name, and trimming the ends would not have caught any of them.
  [{ displayName: "Ma\u0007ya" }, { reason: "name" }],
  [{ displayName: "Ma\nya" }, { reason: "name" }],
  [{ displayName: "Ma\tya" }, { reason: "name" }],
  // Not a string at all, which is what a post with no field looks like.
  [{}, { reason: "name" }],
  [{ displayName: 7 }, { reason: "name" }],
  [null, { reason: "name" }],

  // Too long, measured after the trim.
  [{ displayName: "A".repeat(41) }, { reason: "long" }],
  [{ displayName: `  ${"A".repeat(41)}  ` }, { reason: "long" }],
];

describe("validateDisplayName", () => {
  it.each(TABLE)("%o", (input, want) => {
    const got = validateDisplayName(input);
    if (typeof want === "string") {
      expect(got).toEqual({ ok: true, value: want });
    } else {
      expect(got).toEqual({ ok: false, reason: want.reason });
    }
  });

  it("normalises to NFC, so one name has one stored spelling", () => {
    // "José" typed with a combining acute, and typed with the composed letter.
    const decomposed = "José";
    const composed = "José";
    expect(decomposed).not.toBe(composed);
    expect(validateDisplayName({ displayName: decomposed })).toEqual({
      ok: true,
      value: composed,
    });
  });

  it("measures the length after normalising, not before", () => {
    // Forty composed accents is forty characters; decomposed it is eighty
    // code points, and refusing that would be refusing how a keyboard spells.
    const forty = "é".repeat(40);
    expect([...forty].length).toBe(80);
    expect(validateDisplayName({ displayName: forty })).toEqual({
      ok: true,
      value: "é".repeat(40),
    });
  });

  // They reorder what is printed around them, so the name on screen is not the
  // name in the row. Not caught by `\p{Cc}` — they are formatting marks.
  it.each([
    "‪", // LEFT-TO-RIGHT EMBEDDING
    "‫", // RIGHT-TO-LEFT EMBEDDING
    "‬", // POP DIRECTIONAL FORMATTING
    "‭", // LEFT-TO-RIGHT OVERRIDE
    "‮", // RIGHT-TO-LEFT OVERRIDE
    "⁦", // LEFT-TO-RIGHT ISOLATE
    "⁧", // RIGHT-TO-LEFT ISOLATE
    "⁨", // FIRST STRONG ISOLATE
    "⁩", // POP DIRECTIONAL ISOLATE
  ])("refuses a bidirectional mark (%j)", (mark) => {
    expect(validateDisplayName({ displayName: `Ma${mark}ya` })).toEqual({
      ok: false,
      reason: "name",
    });
  });

  // Formatting marks too, and they reorder nothing: both are load-bearing
  // inside real names in Persian, Hindi and elsewhere.
  it("keeps the zero-width joiner and non-joiner", () => {
    for (const mark of ["‌", "‍"]) {
      const name = `Ma${mark}ya`;
      expect(validateDisplayName({ displayName: name })).toEqual({
        ok: true,
        value: name,
      });
    }
  });

  it("counts code points, not UTF-16 units", () => {
    // Forty astral characters is forty characters, however the string is
    // stored. `"𝒜".length` is 2, so `.length` alone would refuse this.
    const forty = "𝒜".repeat(40);
    expect(validateDisplayName({ displayName: forty })).toEqual({
      ok: true,
      value: forty,
    });
    expect(validateDisplayName({ displayName: "𝒜".repeat(41) })).toEqual({
      ok: false,
      reason: "long",
    });
  });

  it("publishes the limit the form puts on its own field", () => {
    expect(DISPLAY_NAME_MAX).toBe(40);
  });
});
