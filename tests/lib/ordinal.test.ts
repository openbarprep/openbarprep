import { describe, it, expect } from "vitest";
import { ordinalWord } from "@/lib/ordinal";

describe("ordinalWord", () => {
  it("says the small ones the way a reader would", () => {
    expect(ordinalWord(1)).toBe("first");
    expect(ordinalWord(2)).toBe("second");
    expect(ordinalWord(3)).toBe("third");
    expect(ordinalWord(10)).toBe("tenth");
  });

  // "Twenty-first pass" is not a phrase this site needs to spell, and a
  // reader who is there is counting, not reading.
  it("falls back to the numeral past the words", () => {
    expect(ordinalWord(11)).toBe("11th");
    expect(ordinalWord(12)).toBe("12th");
    expect(ordinalWord(13)).toBe("13th");
    expect(ordinalWord(21)).toBe("21st");
    expect(ordinalWord(22)).toBe("22nd");
    expect(ordinalWord(23)).toBe("23rd");
    expect(ordinalWord(24)).toBe("24th");
    expect(ordinalWord(111)).toBe("111th");
    expect(ordinalWord(101)).toBe("101st");
  });

  // Nothing here counts from zero or by halves, but a helper that throws on
  // one is a helper that takes a screen down over a label.
  it("prints something for a number that is not a count", () => {
    expect(ordinalWord(0)).toBe("0th");
    expect(ordinalWord(-1)).toBe("-1st");
    expect(ordinalWord(1.5)).toBe("1.5th");
  });
});
