import { describe, expect, it } from "vitest";
import { courseHref, isCurrent, type StudyPath } from "@/lib/nav";

const SIDEBAR_PATHS: StudyPath[] = [
  "today",
  "chapters",
  "practice",
  "exams",
  "progress",
  "settings",
];

describe("isCurrent", () => {
  it("marks exactly one of the six course hrefs current, and it is chapters", () => {
    const path = "/mpre/chapters/7/7.1";
    const hrefs = SIDEBAR_PATHS.map((p) => courseHref("mpre", p));
    const current = hrefs.filter((href) => isCurrent(path, href));
    expect(current).toEqual([courseHref("mpre", "chapters")]);
  });

  it("does not mark settings current for a settings-help path", () => {
    const path = "/mpre/settings-help";
    for (const p of SIDEBAR_PATHS) {
      expect(isCurrent(path, courseHref("mpre", p))).toBe(false);
    }
  });

  it("does not let another course's same path light up", () => {
    const path = "/mbe/chapters";
    expect(isCurrent(path, courseHref("mpre", "chapters"))).toBe(false);
  });

  it("marks today current only for the today href", () => {
    const path = "/mpre/today";
    for (const p of SIDEBAR_PATHS) {
      const href = courseHref("mpre", p);
      expect(isCurrent(path, href)).toBe(p === "today");
    }
  });
});
