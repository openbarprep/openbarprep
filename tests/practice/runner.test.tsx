import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RunEnd, Runner } from "@/components/practice/Runner";
import { getRound, getRounds } from "@/lib/content/practice";

const round = getRounds("mpre").find((r) => r.n === 1)!;
const questions = getRound("mpre", 1);

function runner(props: Partial<Parameters<typeof Runner>[0]> = {}) {
  return renderToStaticMarkup(
    <Runner
      course="mpre"
      mode="round"
      name="Round 1"
      rail={{
        kicker: "Round 1",
        name: round.name,
        note: `try it after chapter ${round.readFirst} in your plan`,
      }}
      questions={questions}
      signedIn={false}
      backHref="/mpre/practice"
      missesHref="/mpre/practice/misses"
      {...props}
    />,
  );
}

describe("Runner, the head of the run", () => {
  it("puts the position and the score on one line, above the card", () => {
    expect(questions.length).toBe(round.count);
    const html = runner();
    expect(html).toContain(`1 of ${round.count}`);
    // Nothing answered yet, so there is no score to print beside it.
    expect(html).not.toContain("correct");
  });

  it("resumes where the session got to", () => {
    expect(runner({ startAt: 11 })).toContain(`12 of ${round.count}`);
  });

  it("shows the running score beside the position once answers are on file", () => {
    const html = runner({
      signedIn: true,
      initialAnswers: {
        [questions[0].id]: { chosen: questions[0].answer, correct: true },
        [questions[1].id]: { chosen: questions[1].answer, correct: true },
        [questions[2].id]: { chosen: "Z", correct: false },
      },
    });
    expect(html).toContain("2 correct");
  });

  it("offers an explicit way out of the run, to the hub", () => {
    expect(runner()).toContain("Leave the round");
    expect(runner({ mode: "mixed" })).toContain("Leave the set");
    expect(runner()).toContain('href="/mpre/practice"');
  });

  /**
   * B4 in the pre-beta audit: leaving used to discard a bank round's answers
   * with no warning. `renderToStaticMarkup` cannot click anything, so this
   * pins only the static half of the fix — the way out is a plain link with
   * nothing to lose, and a button (no `href`, so nothing navigates on its
   * own) the moment there is something on file. The button's own click, and
   * the confirm it opens, are asserted end to end in
   * `e2e/practice-rounds.spec.ts`.
   */
  it("guards the way out once something has been answered this sitting", () => {
    // Nothing answered: leaving costs nothing, so it stays a plain link.
    const clean = runner();
    expect(clean).toContain('<a class="run-leave" href="/mpre/practice">Leave the round</a>');
    expect(clean).not.toMatch(/<button[^>]*>\s*Leave the round/);

    // One answer on file: the same words, but no longer a link a reader
    // could follow straight off the round by mistake.
    const withAnswer = runner({
      initialAnswers: {
        [questions[0].id]: { chosen: questions[0].answer, correct: true },
      },
    });
    expect(withAnswer).toMatch(/<button[^>]*>\s*Leave the round/);
    expect(withAnswer).not.toContain('href="/mpre/practice">Leave the round<');
  });

  // The bar is how long the run is without the reader counting. It is also
  // the one thing on the screen that has to agree with the head exactly.
  it("draws a progress bar that reports the same count the head does", () => {
    const html = runner({
      initialAnswers: {
        [questions[0].id]: { chosen: "Z", correct: false },
        [questions[1].id]: { chosen: "Z", correct: false },
      },
    });
    expect(html).toContain(`aria-valuenow="2"`);
    expect(html).toContain(`aria-valuemax="${round.count}"`);
    expect(html).toContain(`2 of ${round.count} answered`);
  });
});

describe("Runner, the rail", () => {
  it("names the run and where it fits in the plan", () => {
    const html = runner();
    expect(html).toContain("Round 1");
    expect(html).toContain(round.name);
    expect(html).toContain(`try it after chapter ${round.readFirst} in your plan`);
  });

  it("prints the keys, which a run is worked with", () => {
    const html = runner();
    expect(html).toContain("1 – 4");
    expect(html).toContain("Enter");
    expect(html).toContain("next question");
  });

  // Misses are answers, and a visitor has none: the line would always read
  // zero and would say nothing true about them.
  it("counts the misses so far for an account, and not for a visitor", () => {
    const answers = {
      [questions[0].id]: { chosen: questions[0].answer, correct: true },
      [questions[1].id]: { chosen: "Z", correct: false },
    };
    expect(runner({ signedIn: true, initialAnswers: answers })).toContain(
      "Misses so far: 1",
    );
    expect(runner({ initialAnswers: answers })).not.toContain("Misses so far");
  });
});

describe("Runner, the card inside it", () => {
  it("carries the question, and leaves the position to the head", () => {
    const html = runner();
    expect(html).toContain(questions[0].stem.slice(0, 40));
    // The card's own label is the rule cite alone: the head says where the
    // reader is, and the rail says which run this is, so neither fact is
    // printed a second time on the card.
    expect(html).toContain('class="qp-lab">Rule ');
    expect(html).not.toContain(`${round.name} · 1 of`);
  });
});

describe("RunEnd", () => {
  const end = (props: Partial<Parameters<typeof RunEnd>[0]> = {}) =>
    renderToStaticMarkup(
      <RunEnd
        name="Round 1"
        correct={52}
        answered={61}
        total={61}
        signedIn={true}
        backHref="/mpre/practice"
        missesHref="/mpre/practice/misses"
        {...props}
      />,
    );

  it("scores the run as one big number", () => {
    const html = end();
    expect(html).toContain("Round 1 complete");
    expect(html).toContain(`<b class="run-score-n">52</b> of`);
    expect(html).toContain(`<b class="run-score-n">61</b> correct`);
  });

  // The one thing to do with a finished run is work on what went wrong, so
  // that is the filled control and it carries the count.
  // The count is this run's own misses. The queue behind the link is every
  // miss on file, which is a different and usually larger number, so the
  // control says where the nine came from.
  it("leads with the misses, and says how many of them this run made", () => {
    const html = end();
    expect(html).toContain("Drill the 9 you missed here");
    expect(html).toContain('href="/mpre/practice/misses"');
    expect(html).toContain("Back to practice");
  });

  // A finished round is not a spent one: the third control runs it again.
  it("offers to run the whole thing again, quietly", () => {
    const html = end();
    expect(html).toContain("Start again");
    expect(html).toContain("run-out-quiet");
  });

  // A visitor has no queue to be sent to, so the same control runs this run's
  // own misses again, here.
  it("gives a visitor the same drill as a button, not a link to a queue", () => {
    const html = end({ signedIn: false });
    expect(html).toContain("Drill the 9 you missed here");
    expect(html).not.toContain('href="/mpre/practice/misses"');
    expect(html).toContain("Back to practice");
  });

  it("says so plainly when nothing was missed, and offers no drill", () => {
    const html = end({ correct: 61 });
    expect(html).toContain("Nothing missed.");
    expect(html).not.toContain("you missed");
    expect(end({ correct: 60 })).toContain("Drill the 1 you missed here");
  });

  // A clean run is not a reason for the way to the queue to disappear: with
  // nothing to drill, the link that WAS the lead comes back as a quiet one.
  it("keeps a way to the queue for a signed-in reader who missed nothing", () => {
    const html = end({ correct: 61 });
    expect(html).toContain("Your misses");
    expect(html).toContain('href="/mpre/practice/misses"');
    // Never both: with misses to drill, the lead control is that same link.
    expect(end()).not.toContain("Your misses");
    // And a visitor has no queue at all.
    expect(end({ correct: 61, signedIn: false })).not.toContain("Your misses");
  });

  describe("the run, marked", () => {
    const marks = (html: string) =>
      (html.match(/class="run-tick(?!s)[^"]*"/g) ?? []).map((s) => s);

    it("draws one cell per question, in the run's own order", () => {
      const html = end({
        answered: 4,
        correct: 2,
        total: 5,
        marks: ["right", "wrong", "right", "wrong", null],
      });
      expect(marks(html)).toEqual([
        'class="run-tick run-tick-right"',
        'class="run-tick run-tick-wrong"',
        'class="run-tick run-tick-right"',
        'class="run-tick run-tick-wrong"',
        'class="run-tick"',
      ]);
    });

    it("is a picture of the lines under it, so it is not read out", () => {
      const html = end({ marks: ["right", "wrong"] });
      expect(html).toContain('<ul class="run-ticks" aria-hidden="true">');
      // Above the score, which is what it is a picture of.
      expect(html.indexOf("run-ticks")).toBeLessThan(html.indexOf("run-score"));
    });

    it("draws nothing at all when there are no marks to draw", () => {
      expect(marks(end())).toEqual([]);
      expect(marks(end({ marks: [] }))).toEqual([]);
    });
  });

  // A reader who stopped at twelve got nine of twelve, not nine of sixty-one:
  // the score is measured against what they answered, and what they never
  // reached is counted separately rather than folded into "missed".
  it("scores against what was answered, and counts what was never reached", () => {
    const html = end({ correct: 9, answered: 12 });
    expect(html).toContain(`<b class="run-score-n">9</b> of`);
    expect(html).toContain(`<b class="run-score-n">12</b> correct`);
    expect(html).toContain("Drill the 3 you missed here");
    expect(html).toContain("49 questions not answered.");
  });

  it("says nothing about unanswered questions when the run was finished", () => {
    expect(end()).not.toContain("not answered");
  });

  it("counts one unanswered question in the singular", () => {
    expect(end({ correct: 55, answered: 60 })).toContain(
      "1 question not answered.",
    );
  });
});

describe("Runner, a round run more than once", () => {
  // A reader who has finished round 1 twice is on their third pass, and the
  // rail says so rather than going on calling it Round 1 flat.
  it("says which pass this is once there has been one", () => {
    expect(runner({ passes: 1 })).toContain("Round 1 · second pass");
    expect(runner({ passes: 2 })).toContain("Round 1 · third pass");
    // The first time through, there is nothing to say.
    expect(runner()).not.toContain("pass");
  });
});

describe("Runner, the score it keeps", () => {
  // The Runner is handed the answers this RUN has on file. An answer to a
  // question the run does not carry cannot be one of them, and counting it
  // would put a score on the head that the bar underneath disagrees with.
  it("counts only the answers to its own questions", () => {
    const html = runner({
      signedIn: true,
      initialAnswers: {
        [questions[0].id]: { chosen: questions[0].answer, correct: true },
        "not-in-this-round": { chosen: "A", correct: true },
      },
    });
    expect(html).toContain("1 correct");
    expect(html).toContain(`aria-valuenow="1"`);
  });
});

describe("Runner, a run that is already finished", () => {
  // The session's position is the count of its saved answers, so a finished
  // run arrives with a `startAt` past the last question. Walking the reader
  // back through sixty-one answered questions to reach the score is not a way
  // to show them the score.
  it("opens on the end screen rather than on the last question", () => {
    const html = runner({ startAt: questions.length });
    expect(html).toContain("Round 1 complete");
    expect(html).not.toContain("Check");
  });

  it("still opens on the question when there is one left", () => {
    const html = runner({ startAt: questions.length - 1 });
    expect(html).not.toContain("Round 1 complete");
    expect(html).toContain(`${questions.length} of ${round.count}`);
  });
});
