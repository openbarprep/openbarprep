/**
 * F3-12: a plan has to end before the exam. The schedules sit the last
 * practice exam two days before the test and give the final day to review,
 * so the plan's last day must fall before exam day.
 */
import { describe, expect, it } from "vitest";
import { longestFitting, planEnd, planFits } from "@/lib/study/plan-fit";

describe("planEnd", () => {
  it("is the start plus the plan's days, less one", () => {
    expect(planEnd("2026-10-01", 7)).toBe("2026-10-07");
    expect(planEnd("2026-10-25", 14)).toBe("2026-11-07");
  });
});

describe("planFits", () => {
  it("fits when the last day is the day before the exam", () => {
    expect(planFits(7, "2026-10-01", "2026-10-08")).toBe(true);
  });

  it("does not fit when the last day is the exam day or later", () => {
    expect(planFits(7, "2026-10-01", "2026-10-07")).toBe(false);
    expect(planFits(14, "2026-10-01", "2026-10-10")).toBe(false);
  });

  it("always fits with no exam date, and for a plan with no days", () => {
    expect(planFits(30, "2026-10-01", null)).toBe(true);
    expect(planFits(0, "2026-10-01", "2026-10-02")).toBe(true);
  });

  it("counts across a month end", () => {
    expect(planFits(30, "2026-10-15", "2026-11-14")).toBe(true);
    expect(planFits(30, "2026-10-15", "2026-11-13")).toBe(false);
  });
});

describe("longestFitting", () => {
  const plans = [
    { id: "7-day", days: 7 },
    { id: "14-day", days: 14 },
    { id: "1-month", days: 30 },
    { id: "self-paced", days: 0 },
  ];
  const by = (exam: string) => (p: { days: number }) => planFits(p.days, "2026-10-01", exam);

  it("picks the longest timed plan that ends before the exam", () => {
    expect(longestFitting(plans, by("2026-12-01"))?.id).toBe("1-month");
    expect(longestFitting(plans, by("2026-10-20"))?.id).toBe("14-day");
    expect(longestFitting(plans, by("2026-10-10"))?.id).toBe("7-day");
  });

  it("falls back to the plan with no clock when no timed plan fits", () => {
    expect(longestFitting(plans, by("2026-10-03"))?.id).toBe("self-paced");
  });
});
