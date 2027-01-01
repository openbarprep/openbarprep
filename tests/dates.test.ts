import { describe, it, expect, vi } from "vitest";
import { todayIn, daysBetween, addDays, isDateString } from "@/lib/dates";

/** 16 Sep 2026, 20:00 UTC — already the 17th in Kolkata, still the 16th in New York. */
const EVENING = Date.UTC(2026, 8, 16, 20, 0);

describe("todayIn", () => {
  it("reads the calendar date in the asked-for zone, not the process zone", () => {
    expect(todayIn("Asia/Kolkata", EVENING)).toBe("2026-09-17");
    expect(todayIn("UTC", EVENING)).toBe("2026-09-16");
    expect(todayIn("America/New_York", EVENING)).toBe("2026-09-16");
  });

  it("rolls the date back across the date line where the zone is behind UTC", () => {
    const justAfterMidnightUtc = Date.UTC(2026, 8, 17, 1, 0);
    expect(todayIn("UTC", justAfterMidnightUtc)).toBe("2026-09-17");
    expect(todayIn("America/Los_Angeles", justAfterMidnightUtc)).toBe("2026-09-16");
  });

  it("falls back to UTC for a zone Intl does not know", () => {
    expect(todayIn("Mars/Olympus", EVENING)).toBe("2026-09-16");
    expect(todayIn("", EVENING)).toBe("2026-09-16");
  });

  it("defaults to now, and reads as a date string", () => {
    expect(isDateString(todayIn("UTC"))).toBe(true);
  });

  /**
   * The streak calls `todayIn` once per answered question. A formatter built
   * per call cost 20.5 ms over one reader's 455 rows and 0.2 ms reused, so
   * "one formatter per zone" is the thing under test, not a detail of it.
   */
  it("builds one formatter per zone, however many times it is called", () => {
    const spy = vi.spyOn(Intl, "DateTimeFormat");
    try {
      // The first call may or may not build one — an earlier test in this
      // process may already hold Lisbon. Every call after it must build none.
      expect(todayIn("Europe/Lisbon", EVENING)).toBe("2026-09-16");
      const built = spy.mock.calls.length;
      for (let i = 0; i < 100; i++) todayIn("Europe/Lisbon", EVENING);
      expect(spy.mock.calls.length).toBe(built);

      // A zone that is not in the map is one more formatter, and one only.
      expect(todayIn("Pacific/Auckland", EVENING)).toBe("2026-09-17");
      todayIn("Pacific/Auckland", EVENING);
      expect(spy.mock.calls.length).toBe(built + 1);
    } finally {
      spy.mockRestore();
    }
  });

  it("does not grow without end: past 64 zones the map is emptied", () => {
    todayIn("Europe/Lisbon", EVENING);
    // 64 zones Intl does not know — each is cached under the name that asked
    // for it, so this is 64 entries and the bound is struck.
    for (let i = 0; i < 64; i++) todayIn(`Mars/Crater-${i}`, EVENING);

    const spy = vi.spyOn(Intl, "DateTimeFormat");
    try {
      expect(todayIn("Europe/Lisbon", EVENING)).toBe("2026-09-16");
      expect(spy.mock.calls.length).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("daysBetween", () => {
  it("counts the calendar days from the first date to the second", () => {
    expect(daysBetween("2026-09-16", "2026-11-07")).toBe(52);
    expect(daysBetween("2026-09-16", "2026-09-17")).toBe(1);
  });

  it("is zero on the same day and negative once the date has passed", () => {
    expect(daysBetween("2026-09-16", "2026-09-16")).toBe(0);
    expect(daysBetween("2026-11-07", "2026-09-16")).toBe(-52);
  });

  it("counts whole days across a clock change, where an hour goes missing", () => {
    // US clocks go forward on 8 March 2026 and back on 1 November 2026.
    expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2);
    expect(daysBetween("2026-10-31", "2026-11-02")).toBe(2);
  });

  it("counts across a year end and a leap day", () => {
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
  });
});

describe("addDays", () => {
  it("moves forward and back by whole days", () => {
    expect(addDays("2026-09-16", 1)).toBe("2026-09-17");
    expect(addDays("2026-09-16", 0)).toBe("2026-09-16");
    expect(addDays("2026-09-16", -16)).toBe("2026-08-31");
  });

  it("crosses months, years and a leap day", () => {
    expect(addDays("2026-09-16", 52)).toBe("2026-11-07");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
  });

  it("undoes daysBetween", () => {
    expect(daysBetween("2026-09-16", addDays("2026-09-16", 30))).toBe(30);
  });
});

describe("isDateString", () => {
  it("accepts a real YYYY-MM-DD date", () => {
    expect(isDateString("2026-09-16")).toBe(true);
    expect(isDateString("2028-02-29")).toBe(true);
  });

  it("rejects a date that does not exist, rather than rolling it over", () => {
    expect(isDateString("2026-02-30")).toBe(false);
    expect(isDateString("2027-02-29")).toBe(false);
    expect(isDateString("2026-13-01")).toBe(false);
    expect(isDateString("2026-00-10")).toBe(false);
    expect(isDateString("2026-09-00")).toBe(false);
    expect(isDateString("2026-09-31")).toBe(false);
  });

  it("rejects anything that is not exactly a YYYY-MM-DD string", () => {
    expect(isDateString("2026-9-16")).toBe(false);
    expect(isDateString("2026-09-16T00:00:00Z")).toBe(false);
    expect(isDateString(" 2026-09-16")).toBe(false);
    expect(isDateString("")).toBe(false);
    expect(isDateString(20260916)).toBe(false);
    expect(isDateString(null)).toBe(false);
    expect(isDateString(undefined)).toBe(false);
    expect(isDateString(new Date())).toBe(false);
  });
});
