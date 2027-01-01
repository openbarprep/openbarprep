import { describe, expect, it } from "vitest";
import { courseHref } from "@/lib/nav";

describe("courseHref", () => {
  it("puts the course first", () => {
    expect(courseHref("mpre", "chapters")).toBe("/mpre/chapters");
    expect(courseHref("mpre", "today")).toBe("/mpre/today");
    expect(courseHref("mbe", "settings")).toBe("/mbe/settings");
  });

  it("returns the course root for the empty path", () => {
    expect(courseHref("mpre", "")).toBe("/mpre");
  });
});
