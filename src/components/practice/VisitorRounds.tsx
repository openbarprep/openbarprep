"use client";

import { keptRun, visitorAnswersFor } from "@/lib/visitor-answers";
import { RoundRow, readRoundKey, type RoundFacts } from "./RoundRow";
import { useInBrowser } from "./use-in-browser";

/**
 * The bank rounds as a visitor sees them: the rows a signed-in reader gets,
 * with the counts read off the answers this browser kept (W8 in the December
 * audit). The server draws them with no counts, the same for everybody; with
 * nothing kept, or storage blocked, they stay that way.
 *
 * A round is done here when every question in it has a kept answer, which is
 * when opening it shows its score.
 */
export function VisitorRounds({
  course,
  base,
  rounds,
}: {
  course: string;
  base: string;
  /** Each round, with its questions and answers as `roundKey` writes them. */
  rounds: (RoundFacts & { key: string })[];
}) {
  const kept = useInBrowser() ? visitorAnswersFor(course) : [];
  return rounds.map(({ key, ...round }) => {
    const run = kept.length ? keptRun(kept, readRoundKey(key)) : null;
    return (
      <RoundRow
        key={round.n}
        round={round}
        base={base}
        late
        stat={
          run
            ? { answered: run.answered, correct: run.correct, done: run.answered >= round.count }
            : undefined
        }
      />
    );
  });
}
