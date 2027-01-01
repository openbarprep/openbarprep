import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/safe-next";

const TAB = decodeURIComponent("%09");
const LF = decodeURIComponent("%0A");
const CR = "\r";
const BACKSLASH = decodeURIComponent("%5C");

describe("safeNext", () => {
  it("keeps a path on this site", () => {
    expect(safeNext("/mpre/today")).toBe("/mpre/today");
    expect(safeNext("/practice/set-3")).toBe("/practice/set-3");
  });

  it("keeps the query and the fragment on a path of ours", () => {
    expect(safeNext("/practice?set=3#q2")).toBe("/practice?set=3#q2");
  });

  it("refuses a URL to another host", () => {
    expect(safeNext("https://evil.example/steal")).toBe("/mpre/today");
    expect(safeNext("//evil.example/steal")).toBe("/mpre/today");
    expect(safeNext("//evil.example")).toBe("/mpre/today");
    expect(safeNext("javascript:alert(1)")).toBe("/mpre/today");
  });

  // The URL parser reads a backslash as a slash and drops tabs, newlines and
  // carriage returns before it parses. Each of these reaches another host.
  it("refuses a backslash, which the parser reads as a slash", () => {
    expect(safeNext("/\\evil.example")).toBe("/mpre/today");
    expect(safeNext(`/${BACKSLASH}evil.example`)).toBe("/mpre/today");
    expect(safeNext(`/${BACKSLASH}${BACKSLASH}evil.example`)).toBe("/mpre/today");
  });

  it("refuses a tab, a newline or a carriage return", () => {
    expect(safeNext(`/${TAB}evil.example`)).toBe("/mpre/today");
    expect(safeNext(`/${TAB}/evil.example`)).toBe("/mpre/today");
    expect(safeNext(`/${LF}/evil.example`)).toBe("/mpre/today");
    expect(safeNext(`/${CR}/evil.example`)).toBe("/mpre/today");
  });

  it("falls back when there is nothing to go back to", () => {
    expect(safeNext("")).toBe("/mpre/today");
    expect(safeNext(null)).toBe("/mpre/today");
    expect(safeNext("", "/")).toBe("/");
  });
});

describe("withNext", () => {
  it("adds a path of ours as `next`, encoded", async () => {
    const { withNext } = await import("@/lib/safe-next");
    expect(withNext("/sign-up", "/mpre/chapters/7/7.1")).toBe(
      "/sign-up?next=%2Fmpre%2Fchapters%2F7%2F7.1",
    );
    expect(withNext("/reset", "/mpre/exams/1/results?session=a")).toBe(
      "/reset?next=%2Fmpre%2Fexams%2F1%2Fresults%3Fsession%3Da",
    );
  });

  it("adds nothing when there is no `next`, or when it is not ours", async () => {
    const { withNext } = await import("@/lib/safe-next");
    expect(withNext("/sign-in", "")).toBe("/sign-in");
    expect(withNext("/sign-in", null)).toBe("/sign-in");
    expect(withNext("/sign-in", "https://evil.example/")).toBe("/sign-in");
    expect(withNext("/sign-in", "//evil.example")).toBe("/sign-in");
  });
});
