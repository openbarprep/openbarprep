import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { QuestionPlayer } from "@/components/practice/QuestionPlayer";
import { getQuestions } from "@/lib/content/loaders";

const questions = getQuestions("mpre", 7, "7.1");
const first = questions[0];

function markup(props: Partial<Parameters<typeof QuestionPlayer>[0]> = {}) {
  return renderToStaticMarkup(
    <QuestionPlayer
      questions={questions}
      mode="inline"
      signedIn={false}
      {...props}
    />,
  );
}

describe("QuestionPlayer, unanswered", () => {
  const html = markup();

  it("names the question's place and its rule", () => {
    expect(questions.length).toBe(2);
    expect(html).toContain("Question 1 of 2");
    expect(html).toContain("Rule 1.6(a)");
  });

  it("prints the stem and the four choices in the file's order", () => {
    expect(html).toContain(first.stem.slice(0, 40));
    const letters = html.match(/class="qp-ltr"[^>]*>([A-D])</g);
    expect(letters?.length).toBe(4);
    for (const letter of ["A", "B", "C", "D"]) {
      expect(html).toContain(first.options[letter].slice(0, 30));
    }
  });

  it("offers Check, disabled until a choice is picked", () => {
    expect(html).toMatch(/class="qp-check"[^>]*disabled/);
    expect(html).toContain("Check");
  });

  // The digit printed beside each row is `aria-hidden`, because read out
  // before every choice it is noise. The fact still has to be said once.
  it("says what the number keys do, above the group, for a screen reader", () => {
    expect(html).toContain("Keys 1 to 4 choose.");
    const hint = html.indexOf("Keys 1 to 4 choose.");
    const group = html.indexOf('role="radiogroup"');
    expect(hint).toBeGreaterThan(-1);
    expect(hint).toBeLessThan(group);
    // Said once, not once per choice.
    expect(html.split("Keys 1 to").length - 1).toBe(1);
  });

  it("gives nothing away: no explanation and no answer letter mark", () => {
    expect(html).not.toMatch(/Why [A-D] is right/);
    expect(html).not.toMatch(/Why [A-D] is wrong/);
    expect(html).not.toContain("qp-row-correct");
  });
});

describe("QuestionPlayer, answered", () => {
  it("marks the chosen wrong row and the correct row, chosen letter's reason first", () => {
    const wrong = first.answer === "A" ? "B" : "A";
    const html = markup({
      signedIn: true,
      initialAnswers: { [first.id]: { chosen: wrong, correct: false } },
    });
    expect(html).toContain("qp-row-chosen-wrong");
    expect(html).toContain("qp-row-correct");
    expect(html).toContain(`Why ${first.answer} is right`);
    const chosenAt = html.indexOf(`Why ${wrong} is wrong`);
    const others = ["A", "B", "C", "D"]
      .filter((l) => l !== first.answer && l !== wrong)
      .map((l) => html.indexOf(`Why ${l} is wrong`));
    expect(chosenAt).toBeGreaterThan(-1);
    for (const at of others) expect(at).toBeGreaterThan(chosenAt);
  });

  it("marks a right answer on one row only, and still explains all four", () => {
    const html = markup({
      signedIn: true,
      initialAnswers: { [first.id]: { chosen: first.answer, correct: true } },
    });
    expect(html).not.toContain("qp-row-chosen-wrong");
    expect(html).toContain("qp-row-correct");
    expect(html).toContain(`Why ${first.answer} is right`);
    expect(html.match(/Why [A-D] is wrong/g)?.length).toBe(3);
  });

  it("says Next question while a question is left, and Done on the last", () => {
    const answered = (i: number) => ({
      [questions[i].id]: { chosen: questions[i].answer, correct: true },
    });
    expect(markup({ initialAnswers: answered(0) })).toContain("Next question");
    expect(
      markup({ startAt: 1, initialAnswers: answered(1) }),
    ).toContain("Done");
  });
});

describe("QuestionPlayer, the line under the card", () => {
  it("asks a visitor to make an account once they have answered", () => {
    const html = markup({
      initialAnswers: { [first.id]: { chosen: first.answer, correct: true } },
    });
    expect(html).toContain("Create a free account to keep your progress.");
    expect(html).toContain("/sign-up");
  });

  it("says nothing to a visitor who has not answered yet", () => {
    expect(markup()).not.toContain("Create a free account");
  });
});
