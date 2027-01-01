/**
 * The two lines at the top of Today.
 *
 * `today` arrives as a calendar date that has ALREADY had the reader's zone
 * applied to it, which is the one thing these three have to get right: apply
 * the zone a second time and a reader in Kiritimati is told it is Friday all
 * day Thursday.
 */

import { describe, it, expect } from "vitest";
import { countdownLine, dayMonth, weekday } from "@/components/plan/greeting";
import { todayIn } from "@/lib/dates";

describe("weekday", () => {
  it("prints the weekday and the date of the day it is given", () => {
    expect(weekday("2026-09-16")).toBe("Wednesday · 16 September");
    expect(weekday("2026-09-17")).toBe("Thursday · 17 September");
  });

  // The bug this pins: the date is already the reader's own, so formatting it
  // in their zone again moves it forward a day at UTC+13 and UTC+14.
  it("does not move the date on for a reader a day ahead of UTC", () => {
    // Noon UTC on the 16th is already 02:00 on the 17th in Kiritimati (+14).
    const at = Date.UTC(2026, 8, 16, 12, 0, 0);
    const there = todayIn("Pacific/Kiritimati", at);
    expect(there).toBe("2026-09-17");
    // And the line says that day, not the one after it.
    expect(weekday(there)).toBe("Thursday · 17 September");
    expect(weekday(todayIn("Pacific/Apia", at))).toBe("Thursday · 17 September");
    // The other end of the world, for the same reason in reverse: 05:00 UTC
    // on the 16th is still the evening of the 15th in Midway (-11).
    const early = Date.UTC(2026, 8, 16, 5, 0, 0);
    expect(todayIn("Pacific/Midway", early)).toBe("2026-09-15");
    expect(weekday(todayIn("Pacific/Midway", early))).toBe("Tuesday · 15 September");
  });

  it("hands back what it was given rather than throwing on a bad date", () => {
    expect(weekday("not a date")).toBe("not a date");
  });
});

describe("dayMonth", () => {
  it("is the date without its weekday", () => {
    expect(dayMonth("2026-09-16")).toBe("16 September");
    expect(dayMonth("2026-01-01")).toBe("1 January");
  });
});

describe("countdownLine", () => {
  const today = "2026-09-16";

  it("counts the days to the exam", () => {
    expect(countdownLine("MPRE", today, "2026-11-07")).toBe("MPRE in 52 days");
  });

  it("says day, not days, on the last one", () => {
    expect(countdownLine("MPRE", today, "2026-09-17")).toBe("MPRE in 1 day");
  });

  it("says the exam is today rather than counting zero of anything", () => {
    expect(countdownLine("MPRE", today, today)).toBe("MPRE today");
  });

  it("says the two things there are to say when there is no number", () => {
    expect(countdownLine("MPRE", today, null)).toBe("no exam date set");
    expect(countdownLine("MPRE", today, "2026-09-15")).toBe("exam date has passed");
  });
});
