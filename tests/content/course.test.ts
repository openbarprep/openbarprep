import { describe, it, expect } from "vitest";
import { loadManifest, listCourses, coursePath, coursePathIn, setCourseRoot, resetCourseRoot, courseRoot, clearCourseCache } from "@/lib/content/course";
describe("course manifest", () => {
  it("lists mpre and loads its manifest", () => {
    expect(listCourses()).toContain("mpre");
    const m = loadManifest("mpre");
    expect(m.name).toBe("The MPRE, Complete");
    expect(m.subjects).toHaveLength(12);
    expect(m.subjects.flatMap((s) => s.chapters).sort((a, b) => a - b)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
  });

  it("carries house, edition, plans, features, coursePath, and rejects an unknown course", () => {
    const m = loadManifest("mpre");
    expect(m.house).toBe("Open Bar Prep");
    expect(m.edition).toBe("First edition, 2027");
    expect(m.plans).toEqual(["7-day", "14-day", "1-month", "self-paced"]);
    expect(m.features).toEqual({ audio: false, locales: ["en"] });
    expect(coursePath("mpre", "manifest.yaml")).toMatch(/courses\/mpre\/manifest\.yaml$/);
    expect(coursePath("mpre", "questions", "bank")).toMatch(/courses\/mpre\/questions\/bank$/);
    expect(() => loadManifest("nope")).toThrow();
  });

  it("builds paths under an overridden root, and puts the root back", () => {
    expect(coursePathIn("/tmp/elsewhere", "mpre", "manifest.yaml")).toBe(
      "/tmp/elsewhere/mpre/manifest.yaml",
    );
    const before = courseRoot();
    try {
      setCourseRoot("/tmp/elsewhere");
      expect(coursePath("mpre", "manifest.yaml")).toBe("/tmp/elsewhere/mpre/manifest.yaml");
      // An explicit root still wins over the module-level one.
      expect(coursePathIn(undefined, "mpre", "x")).toBe("/tmp/elsewhere/mpre/x");
    } finally {
      resetCourseRoot();
    }
    expect(courseRoot()).toBe(before);
  });
});

describe("course caching", () => {
  it("hands back the same manifest and list until the cache is cleared", () => {
    const first = loadManifest("mpre");
    expect(loadManifest("mpre")).toBe(first);
    expect(listCourses()).toBe(listCourses());
    clearCourseCache();
    expect(loadManifest("mpre")).not.toBe(first);
    expect(loadManifest("mpre")).toEqual(first);
  });

  it("keys the cache on the folder it read, and never caches a failure", () => {
    loadManifest("mpre");
    try {
      setCourseRoot("/tmp/elsewhere");
      expect(() => loadManifest("mpre")).toThrow();
      expect(() => loadManifest("mpre")).toThrow();
    } finally {
      resetCourseRoot();
    }
    expect(loadManifest("mpre").id).toBe("mpre");
  });
});
