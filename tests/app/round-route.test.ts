/**
 * What `/[course]/practice/rounds/[r]` does with a URL that is wrong.
 *
 * Next calls `generateMetadata` before it renders, and it calls it for every
 * URL that matches the segment — including the ones the page itself would
 * answer with `notFound()`. So metadata runs FIRST and with nothing checked,
 * and anything it throws is a 500 on a request whose only fault is being
 * wrong. A wrong URL is a title that says so and a not-found under it.
 *
 * The page module is imported directly. It reaches no database and no
 * Supabase: every path here returns before the page function is called.
 */

import { describe, it, expect } from "vitest";
import {
  generateMetadata,
} from "@/app/(study)/[course]/practice/rounds/[r]/page";
import { roundNumber, roundRef } from "@/lib/study/runs";

const meta = (course: string, r: string) =>
  generateMetadata({ params: Promise.resolve({ course, r }) });

describe("the round page's metadata", () => {
  it("names the round for a URL that is right", async () => {
    await expect(meta("mpre", "1")).resolves.toEqual({
      title: expect.stringContaining("Round 1"),
      description: expect.stringContaining("free MPRE practice questions"),
    });
  });

  // The regression this test exists for: the course was not checked, and the
  // round lookup underneath opens that course's files, so a bad course threw
  // ENOENT out of metadata and Next answered 500.
  it("does not throw for a course that does not exist", async () => {
    for (const r of ["1", "abc", "9", "", "../../etc/passwd"])
      await expect(meta("not-a-course", r)).resolves.toEqual({
        title: "Not found",
      });
  });

  it("does not throw for a ref that is not a round", async () => {
    for (const r of ["abc", "0", "11", "01", "-1", "1e1", "999999999"])
      await expect(meta("mpre", r)).resolves.toEqual({ title: "Not found" });
  });
});

describe("roundNumber, on a junk ref", () => {
  // The shape is judged before the course files are opened, so a ref that
  // could not be a round is answered without a disk read — and therefore
  // without a course having had to be checked first.
  it("answers null without going near the loaders", () => {
    for (const r of ["abc", "", " ", "1.5", "-1", "1e1", "../x", "%2e%2e"])
      expect(roundNumber("not-a-course", r)).toBeNull();
  });

  // A digit-shaped ref DOES reach the course files, which is correct: that is
  // the only way to know whether the round exists. The caller checks the
  // course, the way every page on this site does.
  it("still asks the files when the ref could be a round", () => {
    expect(roundNumber("mpre", "1")).toBe(1);
    expect(() => roundNumber("not-a-course", "1")).toThrow();
  });

  // And the strict judgement is unchanged: the cheap gate only gets out of
  // the way of things that were never refs.
  it("leaves the strict check as the one that decides", () => {
    expect(roundRef("01", [1])).toBeNull();
    expect(roundRef("1", [1])).toBe(1);
  });
});
