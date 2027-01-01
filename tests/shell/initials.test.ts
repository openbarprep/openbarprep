/**
 * The two characters in the header's box.
 *
 * A reader who has saved a name should see their own initials there rather
 * than the first two letters of the address they signed up with, and the
 * fall-back has to keep working for everyone who has not.
 */

import { describe, it, expect } from "vitest";
import { initialsFor } from "@/components/shell/initials";

describe("initialsFor", () => {
  it("takes the first letter of each of the first two words", () => {
    expect(initialsFor("Maya Ortiz", "y@example.com")).toBe("MO");
    expect(initialsFor("jo anne smith", "y@example.com")).toBe("JA");
  });

  it("takes the first two letters of a single word", () => {
    expect(initialsFor("Maya", "y@example.com")).toBe("MA");
  });

  it("gives back what there is when a name is one letter long", () => {
    expect(initialsFor("A", "y@example.com")).toBe("A");
  });

  it("skips punctuation, so an initialled name is still two letters", () => {
    expect(initialsFor("J.R. Tolkien", "y@example.com")).toBe("JT");
    expect(initialsFor("  'Alia  ", "y@example.com")).toBe("AL");
  });

  it("falls back to the address when there is no name", () => {
    expect(initialsFor(null, "maya@example.com")).toBe("MA");
    expect(initialsFor("", "maya@example.com")).toBe("MA");
    expect(initialsFor("   ", "maya@example.com")).toBe("MA");
  });

  it("is nothing at all for a visitor with neither", () => {
    expect(initialsFor(null, null)).toBe(null);
    expect(initialsFor(null, "")).toBe(null);
  });
});
