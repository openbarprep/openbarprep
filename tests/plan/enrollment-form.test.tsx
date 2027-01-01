import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { t } from "@/lib/messages";
import { EnrollmentForm } from "@/components/plan/EnrollmentForm";
import { planChoices, type PlanChoice } from "@/components/plan/choices";
import type { EnrollmentFormState } from "@/components/plan/form-state";
import { getPlans } from "@/lib/content/plans";
import { getFacts } from "@/lib/content/facts";

const choices = planChoices(getPlans("mpre"));
const facts = getFacts("mpre").plans!;

/** The action is a prop, so the form renders here with nothing behind it. */
const noop = async (): Promise<EnrollmentFormState> => ({});

function markup(over: Partial<Parameters<typeof EnrollmentForm>[0]> = {}) {
  return renderToStaticMarkup(
    <EnrollmentForm
      course="mpre"
      plans={choices}
      examDate={null}
      plan={null}
      submit="Start the plan"
      action={noop}
      {...over}
    />,
  );
}

/** What the rendered markup says, with its tags and runs of space gone. */
function text(html: string) {
  return html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

describe("planChoices", () => {
  it("is the four plans the manifest lists, named without the word plan", () => {
    expect(choices.map((c) => c.id)).toEqual([
      "7-day",
      "14-day",
      "1-month",
      "self-paced",
    ]);
    expect(choices.map((c) => c.name)).toEqual([
      "7-day",
      "14-day",
      "1-month",
      "Self-paced",
    ]);
  });

  // The numbers on this screen are the book's numbers. If FACTS moves, this
  // test moves with it and the page moves with both; nothing here carries a
  // second copy of an hour count.
  it("prices each timed plan from FACTS, and the fourth from what it does", () => {
    const line = (id: string) =>
      choices.find((c) => c.id === id)!.line;
    expect(line("7-day")).toBe(
      `about ${facts["7"].per_day_h} h ${facts["7"].per_day_m} m a day · ${facts["7"].hours} hours`,
    );
    // Only the 7-day line hedges; the other two quote their figure flat.
    expect(line("14-day")).toBe(
      `${facts["14"].per_day_h} h ${facts["14"].per_day_m} m a day · ${facts["14"].hours} hours`,
    );
    expect(line("1-month")).toBe(
      `${facts["30"].per_day_h} h ${facts["30"].per_day_m} m a day · ${facts["30"].hours} hours`,
    );
    expect(line("self-paced")).toBe(
      "no clock; Today shows the next chapter, due cards and misses",
    );
  });

  // The four lines the brief writes, as they stand today. Pinned literally as
  // well as by formula: a FACTS edit should break the test above and say so,
  // not quietly reprice the screen.
  it("reads, today, as the four lines the brief wrote", () => {
    const html = markup();
    for (const line of [
      "7-day · about 6 h 57 m a day · 49 hours",
      "14-day · 3 h 42 m a day · 52 hours",
      "1-month · 1 h 49 m a day · 55 hours",
      "Self-paced · no clock; Today shows the next chapter, due cards and misses",
    ]) {
      expect(text(html)).toContain(line);
    }
  });
});

describe("EnrollmentForm", () => {
  const html = markup();

  it("asks the second question and lays the four plans out as rows", () => {
    expect(html).toContain("How much time do you have?");
    expect(html.match(/class="planrow"/g)?.length).toBe(4);
    expect(html.match(/name="plan"/g)?.length).toBe(4);
    for (const choice of choices) expect(html).toContain(`value="${choice.id}"`);
  });

  it("numbers the rows 1 to 4, which is what the number keys pick", () => {
    const keys = [...html.matchAll(/class="plankey"[^>]*>(\d)</g)].map(
      (m) => m[1],
    );
    expect(keys).toEqual(["1", "2", "3", "4"]);
  });

  it("carries a native date field, the course, and a zone that starts at UTC", () => {
    expect(html).toContain('type="date"');
    expect(html).toContain('name="examDate"');
    expect(html).toContain('name="course" value="mpre"');
    expect(html).toContain('name="tz" value="UTC"');
  });

  // The browser's own date was a field once. It is not one now: the server
  // works the day out from the zone, and a field nothing reads is a field
  // that will one day be read.
  it("posts no date of the browser's own", () => {
    expect(html).not.toContain('name="today"');
  });

  it("marks nothing as chosen for a reader with no plan yet", () => {
    expect(html).not.toContain("planrow-on");
    expect(html).toContain("Start the plan");
  });

  it("comes back to a reader with a plan on their own row and their own date", () => {
    const saved = markup({
      plan: "14-day",
      examDate: "2026-11-04",
      submit: "Save",
      note: t("plan.changeNote"),
    });
    expect(saved.match(/class="planrow planrow-on"/g)?.length).toBe(1);
    expect(saved).toContain('value="2026-11-04"');
    expect(saved).toContain("Save");
    expect(saved).toContain(
      t("plan.changeNote"),
    );
  });

  // Onboarding lands on Today; Settings stays where it is. That difference is
  // one hidden field, and it is the server that acts on it.
  it("carries where to land only when it was given one", () => {
    expect(markup({ next: "/mpre/today" })).toContain(
      'name="next" value="/mpre/today"',
    );
    expect(html).not.toContain('name="next"');
  });

  it("takes a plan list of its own without reading FACTS again", () => {
    const one: PlanChoice[] = [{ id: "7-day", name: "7-day", line: "a line" }];
    const html = markup({ plans: one });
    expect(html.match(/class="planrow"/g)?.length).toBe(1);
    expect(html).toContain("a line");
  });
});
