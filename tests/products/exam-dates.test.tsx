/**
 * The exam dates page: the file's own dates, and which sitting is next on a
 * given day. A sitting that is over is never "next", and one whose
 * registration has closed is never offered as open.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  lastDayOf,
  ncbeToday,
  nextSittings,
  readSittings,
  sittingsSection,
} from "@/lib/content/exam-dates";
import { getProductDoc } from "@/lib/content/products";
import { getProductMd } from "@/lib/content/loaders";
import { studyAidLinks } from "@/lib/nav";
import ExamDatesPage from "@/app/(study)/[course]/exam-dates/page";
import CoursePage from "@/app/(public)/[course]/page";

vi.mock("@/app/(study)/[course]/enrollment-read", () => ({
  readPlanContext: async () => ({
    userId: null,
    enrollment: null,
    known: false,
    tz: "UTC",
    today: "2027-01-12",
  }),
}));

const table = sittingsSection(getProductDoc("mpre", "exam-dates"))!.table;
const sittings = readSittings(table);
const params = { params: Promise.resolve({ course: "mpre" }) };

async function pageAt(iso: string): Promise<string> {
  vi.useRealTimers();
  vi.useFakeTimers({ now: new Date(iso), toFake: ["Date"] });
  return renderToStaticMarkup(await ExamDatesPage(params));
}
/** The masthead, tags off. */
const opening = (html: string) =>
  /<header class="open-dates">([\s\S]*?)<\/header>/.exec(html)![1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** Each row's first and third cells, tags off. */
const rows = (html: string) =>
  [...html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].slice(1).map((r) => {
    const cells = [...r[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((c) => c[1].replace(/<[^>]+>/g, "|"));
    return [cells[0], cells[2]];
  });

afterEach(() => vi.useRealTimers());

describe("the dates in the file", () => {
  it("are NCBE's three 2027 sittings, as read on 24 December 2026", () => {
    expect(sittings.map((s) => [s.days, s.lastDay, s.closes])).toEqual([
      ["March 23 or 24, 2027", "2027-03-24", "2027-01-21"],
      ["August 18 or 19, 2027", "2027-08-19", "2027-06-17"],
      ["November 4 or 5, 2027", "2027-11-05", "2027-09-21"],
    ]);
  });

  it("are refused when they cannot be read", () => {
    for (const bad of ["23 March 2027", "March 2027", "Marsh 23, 2027", "February 30, 2027", ""])
      expect(() => lastDayOf(bad), bad).toThrow(/exam-dates\.md/);
    const row = ["May 2027", "May 4 or 5, 2027", "May 6, 2027", "March 1, 2027"];
    expect(() => readSittings({ head: [], rows: [row] })).toThrow(/closes after/);
    expect(() => readSittings({ head: [], rows: [...table.rows].reverse() })).toThrow(/out of order/);
  });
});

describe("which sitting is next", () => {
  const at = (today: string) => {
    const { next, open } = nextSittings(sittings, today);
    return [next?.name ?? null, open?.name ?? null];
  };
  it("never names one that is over, or offers one that has closed", () => {
    expect(at("2027-01-12")).toEqual(["March 2027", "March 2027"]);
    expect(at("2027-01-21")).toEqual(["March 2027", "March 2027"]);
    expect(at("2027-01-22")).toEqual(["March 2027", "August 2027"]);
    expect(at("2027-03-24")).toEqual(["March 2027", "August 2027"]);
    expect(at("2027-03-25")).toEqual(["August 2027", "August 2027"]);
    expect(at("2027-09-22")).toEqual(["November 2027", null]);
    expect(at("2027-11-06")).toEqual([null, null]);
  });

  it("counts the day where NCBE counts its deadline, in Central time", () => {
    // 11:59 p.m. Central on 21 January is 05:59 UTC on the 22nd.
    expect(ncbeToday(Date.parse("2027-01-22T05:59:00Z"))).toBe("2027-01-21");
    expect(ncbeToday(Date.parse("2027-01-22T06:00:00Z"))).toBe("2027-01-22");
  });
});

describe("the page", () => {
  it("on launch day offers March and marks it", async () => {
    const html = await pageAt("2027-01-12T18:00:00Z");
    expect(html).toContain('<h1 class="open-h1">MPRE exam dates</h1>');
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(opening(html)).toContain(
      "Next sitting: March 23 or 24, 2027. Register by January 21, 2027, 11:59 p.m. Central time.",
    );
    expect(rows(html)).toEqual([
      ["March 2027|Next|", "January 21, 2027"],
      ["August 2027", "June 17, 2027"],
      ["November 2027", "September 21, 2027"],
    ]);
    expect(html).toContain('href="https://www.ncbex.org/exams/mpre/registering-mpre"');
    expect(html).toContain("Checked December 24, 2026");
    expect(html).not.toContain("Download the PDF");
  });

  it("says March has closed once its deadline is past, and names August", async () => {
    const html = await pageAt("2027-01-22T06:00:00Z");
    expect(opening(html)).toContain("Next sitting: March 23 or 24, 2027. Registration for it has closed.");
    expect(opening(html)).toContain(
      "The next one you can still register for: August 18 or 19, 2027. Register by June 17, 2027",
    );
    expect(rows(html)[0]).toEqual(["March 2027|Next|", "January 21, 2027|Closed|"]);
  });

  it("does not show a past sitting as next", async () => {
    const html = await pageAt("2027-03-25T06:00:00Z");
    expect(opening(html)).not.toContain("March");
    expect(rows(html).map((r) => r[0])).toEqual(["March 2027|Past|", "August 2027|Next|", "November 2027"]);
  });

  it("sends the reader to NCBE when nothing on it is left", async () => {
    expect(opening(await pageAt("2027-10-01T12:00:00Z"))).toContain("No later sitting is listed here yet.");
    const html = await pageAt("2027-11-06T12:00:00Z");
    expect(opening(html)).toContain("Every sitting listed here is over.");
    expect(html).not.toContain(">Next<");
  });
});

describe("the ways to it", () => {
  const href = 'href="/mpre/exam-dates"';
  it("is a study aid, and linked from the course page and the schedules", async () => {
    expect(studyAidLinks("mpre")).toContainEqual({ href: "/mpre/exam-dates", label: "Exam dates" });
    expect(renderToStaticMarkup(await CoursePage(params))).toContain(href);
    const { default: SchedulesPage } = await import("@/app/(study)/[course]/schedules/page");
    expect(renderToStaticMarkup(await SchedulesPage(params))).toContain(href);
  });

  it("is where the book points, which holds no test date of its own", async () => {
    const { readFileSync } = await import("node:fs");
    const md = readFileSync("courses/mpre/products/logistics.md", "utf8").replace(/<!--[\s\S]*?-->/g, "");
    expect(md).toContain("openbarprep.com/mpre/exam-dates");
    expect(md).not.toMatch(/(?:January|March|June|August|September|November) \d{1,2}(?: or \d{1,2})?, 2027/);
    expect(getProductMd("mpre", "exam-dates")).not.toMatch(/[—–]/);
  });
});
