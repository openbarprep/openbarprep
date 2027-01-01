import { describe, it, expect } from "vitest";
import { validateExamPost } from "@/lib/study/validate";

const deps = { courses: ["mpre"] };
const SESSION = "6f1d2c3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f";

/**
 * The shape gate in front of a draft and a handed-in paper. It cannot know
 * which ids belong to the paper — that needs the session row — so what it
 * proves is narrower and worth pinning: a course on disk, a session id that
 * is at least a uuid, and an object of short keys against A, B, C or D.
 */
describe("validateExamPost", () => {
  const post = (over: Record<string, unknown> = {}) =>
    validateExamPost(
      { course: "mpre", sessionId: SESSION, answers: { "sim1-01": "B" }, ...over },
      deps,
    );

  it("takes a well-formed post", () => {
    expect(post()).toEqual({
      ok: true,
      value: { course: "mpre", sessionId: SESSION, answers: { "sim1-01": "B" } },
    });
  });

  it("takes an empty paper: nothing chosen is a thing that happens", () => {
    expect(post({ answers: {} })).toEqual({
      ok: true,
      value: { course: "mpre", sessionId: SESSION, answers: {} },
    });
  });

  it("refuses a course that does not exist", () => {
    expect(post({ course: "nope" })).toEqual({ ok: false, reason: "course" });
  });

  it("refuses a session id that is not a uuid", () => {
    expect(post({ sessionId: "1" })).toEqual({ ok: false, reason: "sessionId" });
    expect(post({ sessionId: null })).toEqual({ ok: false, reason: "sessionId" });
  });

  it("refuses anything that is not an object of letters", () => {
    for (const answers of [
      undefined,
      null,
      "B",
      ["B"],
      { "sim1-01": "E" },
      { "sim1-01": 2 },
      { "sim1-01": "b" },
      { "": "B" },
      { ["x".repeat(65)]: "B" },
    ])
      expect(post({ answers })).toEqual({ ok: false, reason: "answers" });
  });

  it("refuses a post carrying more answers than any paper has", () => {
    const answers: Record<string, string> = {};
    for (let i = 0; i < 201; i++) answers[`q-${i}`] = "A";
    expect(post({ answers })).toEqual({ ok: false, reason: "answers" });
  });
});
