import { describe, it, expect } from "vitest";
import {
  confirmsDeletion,
  validateAttemptInput,
  validateFinishInput,
  validateSessionInput,
  validateEnrollmentInput,
} from "@/lib/study/validate";
import type { Question } from "@/lib/content/questions";

const question = (id: string, answer: string): Question => ({
  id,
  chapter: "03-ch01.md",
  section: "1.1.2",
  stem: "…",
  options: { A: "a", B: "b", C: "c", D: "d" },
  answer,
  why_right: "…",
  why_wrong: { A: "…", B: "…", C: "…" },
});

const bank = new Map([
  ["ch01-e01", question("ch01-e01", "B")],
]);

const deps = {
  courses: ["mpre"],
  findQuestion: (course: string, id: string) =>
    course === "mpre" ? bank.get(id) ?? null : null,
};

const good = {
  course: "mpre",
  questionId: "ch01-e01",
  chosen: "B",
  mode: "inline",
};

describe("validateAttemptInput", () => {
  it("accepts a real question and works out correctness itself", () => {
    const out = validateAttemptInput(good, deps);
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.value.correct).toBe(true);
      expect(out.value.questionId).toBe("ch01-e01");
      expect(out.value.sessionId).toBeNull();
    }
  });

  it("marks a wrong letter wrong, whatever the client says", () => {
    const out = validateAttemptInput(
      { ...good, chosen: "C", correct: true } as Record<string, unknown>,
      deps,
    );
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.value.correct).toBe(false);
  });

  it("rejects a letter outside A-D", () => {
    expect(validateAttemptInput({ ...good, chosen: "E" }, deps).ok).toBe(false);
    expect(validateAttemptInput({ ...good, chosen: "b" }, deps).ok).toBe(false);
    expect(validateAttemptInput({ ...good, chosen: "" }, deps).ok).toBe(false);
  });

  it("rejects a course that does not exist", () => {
    expect(validateAttemptInput({ ...good, course: "nysbar" }, deps).ok).toBe(false);
    expect(validateAttemptInput({ ...good, course: "../mpre" }, deps).ok).toBe(false);
  });

  it("rejects a question id that is not in the course", () => {
    expect(validateAttemptInput({ ...good, questionId: "made-up" }, deps).ok).toBe(false);
  });

  it("rejects exam mode: exams are phase 4 and server gated", () => {
    expect(validateAttemptInput({ ...good, mode: "exam" }, deps).ok).toBe(false);
    expect(validateAttemptInput({ ...good, mode: "misses" }, deps).ok).toBe(false);
  });

  it("rejects a session id that is not a uuid", () => {
    expect(validateAttemptInput({ ...good, sessionId: "3" }, deps).ok).toBe(false);
    const out = validateAttemptInput(
      { ...good, sessionId: "33333333-3333-4333-8333-333333333333" },
      deps,
    );
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.value.sessionId).toBe("33333333-3333-4333-8333-333333333333");
  });

  it("rejects anything that is not an object of strings", () => {
    expect(validateAttemptInput(null, deps).ok).toBe(false);
    expect(validateAttemptInput({ ...good, questionId: 7 }, deps).ok).toBe(false);
  });
});

describe("validateSessionInput", () => {
  it("accepts a round and a mixed set", () => {
    expect(validateSessionInput({ course: "mpre", kind: "round", ref: "3" }, deps).ok).toBe(true);
    expect(validateSessionInput({ course: "mpre", kind: "mixed", ref: "2" }, deps).ok).toBe(true);
  });

  it("rejects exam, an unknown course, and an empty or silly ref", () => {
    expect(validateSessionInput({ course: "mpre", kind: "exam", ref: "1" }, deps).ok).toBe(false);
    expect(validateSessionInput({ course: "nysbar", kind: "round", ref: "1" }, deps).ok).toBe(false);
    expect(validateSessionInput({ course: "mpre", kind: "round", ref: "" }, deps).ok).toBe(false);
    expect(
      validateSessionInput({ course: "mpre", kind: "round", ref: "x".repeat(200) }, deps).ok,
    ).toBe(false);
  });
});

describe("validateFinishInput", () => {
  const run = "6f1d2c3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f";
  const score = { answered: 61, correct: 48, total: 61 };
  const finish = (over: Record<string, unknown> = {}) =>
    validateFinishInput({ course: "mpre", sessionId: run, score, ...over }, deps);

  it("accepts a score a run could actually have", () => {
    const out = finish();
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.value.sessionId).toBe(run);
      expect(out.value.score).toEqual(score);
    }
    // A run left part way through, and one where nothing was right.
    expect(finish({ score: { answered: 12, correct: 9, total: 61 } }).ok).toBe(true);
    expect(finish({ score: { answered: 61, correct: 0, total: 61 } }).ok).toBe(true);
  });

  it("rejects an unknown course and an id that is not a session id", () => {
    expect(finish({ course: "nysbar" }).ok).toBe(false);
    expect(finish({ sessionId: "3" }).ok).toBe(false);
    expect(finish({ sessionId: "" }).ok).toBe(false);
    expect(finish({ sessionId: null }).ok).toBe(false);
  });

  // The score is written to a row and read back onto a screen, so the numbers
  // have to be numbers, and they have to be able to belong to one run.
  it("rejects a score that could not have come from a run", () => {
    expect(finish({ score: undefined }).ok).toBe(false);
    expect(finish({ score: "48" }).ok).toBe(false);
    expect(finish({ score: { answered: 61, correct: 48 } }).ok).toBe(false);
    expect(finish({ score: { answered: 1.5, correct: 1, total: 2 } }).ok).toBe(false);
    expect(finish({ score: { answered: -1, correct: -1, total: 61 } }).ok).toBe(false);
    // More right than answered, and more answered than the run holds.
    expect(finish({ score: { answered: 10, correct: 11, total: 61 } }).ok).toBe(false);
    expect(finish({ score: { answered: 62, correct: 48, total: 61 } }).ok).toBe(false);
  });
});

describe("validateEnrollmentInput", () => {
  // The whole world the checker is allowed to know: one course, its plans,
  // the zones Intl accepts, and what today is in a given zone.
  const edeps = {
    courses: ["mpre"],
    plans: (course: string) => (course === "mpre" ? ["7-day", "14-day", "self-paced"] : []),
    knownZone: (tz: string) => ["UTC", "America/New_York", "Asia/Kolkata"].includes(tz),
    today: (tz: string) => (tz === "Asia/Kolkata" ? "2026-09-17" : "2026-09-16"),
  };

  // No `today`: the form does not have that field. The day the plan starts
  // from is the server's, worked out from the zone.
  const form = {
    course: "mpre",
    plan: "7-day",
    examDate: "2026-11-04",
    tz: "America/New_York",
  };

  const check = (over: Record<string, unknown>) =>
    validateEnrollmentInput({ ...form, ...over }, edeps);

  it("accepts a plan the manifest lists, with the server's own today", () => {
    const out = check({});
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value).toEqual({
      course: "mpre",
      plan: "7-day",
      examDate: "2026-11-04",
      tz: "America/New_York",
      today: "2026-09-16",
    });
  });

  it("takes an empty exam date as no exam date", () => {
    const out = check({ examDate: "" });
    expect(out.ok && out.value.examDate).toBeNull();
  });

  it("rejects an unknown course and a plan this course does not have", () => {
    expect(check({ course: "nysbar" }).ok).toBe(false);
    expect(check({ course: 7 }).ok).toBe(false);
    expect(check({ plan: "3-day" }).ok).toBe(false);
    expect(check({ plan: "" }).ok).toBe(false);
  });

  it("rejects an exam date that is not a date, or is already past", () => {
    expect(check({ examDate: "next tuesday" }).ok).toBe(false);
    expect(check({ examDate: "2026-02-30" }).ok).toBe(false);
    expect(check({ examDate: "2026-09-15" }).ok).toBe(false);
    // Today itself is still a date you can sit the exam on.
    expect(check({ examDate: "2026-09-16" }).ok).toBe(true);
  });

  // A reader whose exam has been and gone still has to be able to change
  // their plan, and the plan form carries the date field with it, untouched.
  // So the date already on file is always allowed back in, however old; a
  // date that was not there before still has to be in the future.
  it("lets the date already on file through, however far past it is", () => {
    const stored = (examDate: string | null, posted: string) =>
      validateEnrollmentInput(
        { ...form, examDate: posted },
        { ...edeps, storedExamDate: examDate },
      );
    expect(stored("2026-08-01", "2026-08-01").ok).toBe(true);
    expect(stored("2026-08-01", "2026-08-02").ok).toBe(false);
    expect(stored(null, "2026-08-01").ok).toBe(false);
    // And a future date is a future date whatever is on file.
    expect(stored("2026-08-01", "2026-12-01").ok).toBe(true);
  });

  it("reads the exam date against today in the zone that was chosen", () => {
    // 17 September in Kolkata: the 16th is yesterday there.
    expect(check({ tz: "Asia/Kolkata", examDate: "2026-09-16" }).ok).toBe(false);
    expect(check({ tz: "Asia/Kolkata", examDate: "2026-09-17" }).ok).toBe(true);
  });

  it("falls back to UTC for a zone Intl does not know", () => {
    const out = check({ tz: "Mars/Olympus" });
    expect(out.ok && out.value.tz).toBe("UTC");
    const missing = check({ tz: undefined });
    expect(missing.ok && missing.value.tz).toBe("UTC");
  });

  // The browser's clock is not evidence, so the form no longer offers one:
  // the day a plan starts from is the server's date in the reader's zone,
  // and it is the only date that reaches the enrollment.
  it("takes today from the zone, and from nowhere else", () => {
    const here = check({});
    expect(here.ok && here.value.today).toBe("2026-09-16");
    const kolkata = check({ tz: "Asia/Kolkata" });
    expect(kolkata.ok && kolkata.value.today).toBe("2026-09-17");
  });
});

describe("confirmsDeletion", () => {
  it("accepts the word, however it is cased", () => {
    expect(confirmsDeletion("delete")).toBe(true);
    expect(confirmsDeletion("Delete")).toBe(true);
    expect(confirmsDeletion("DELETE")).toBe(true);
  });

  it("ignores surrounding space", () => {
    expect(confirmsDeletion(" delete ")).toBe(true);
    expect(confirmsDeletion("\tdelete\n")).toBe(true);
  });

  it("rejects anything that is not exactly the word", () => {
    expect(confirmsDeletion("")).toBe(false);
    expect(confirmsDeletion("delet")).toBe(false);
    expect(confirmsDeletion("please delete")).toBe(false);
    expect(confirmsDeletion("delete my account")).toBe(false);
    expect(confirmsDeletion("yes")).toBe(false);
  });
});
