import Link from "next/link";

/**
 * The four small cards down the right of Today: the streak, the misses, the
 * weakest subject, and the keys.
 *
 * Each is a 2px ink rule with a label, a number and a line — the same object
 * four times, so the eye learns it once. Only one of them ever goes amber,
 * and only for one reason: there are misses to fix. That is the one thing on
 * this page that is asking to be acted on rather than reported.
 */

/** The shell each card is. `sig` is the amber rule; nothing else moves. */
function Card({
  label,
  sig = false,
  children,
}: {
  label: string;
  sig?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className={sig ? "tcard tcard-sig" : "tcard"} aria-label={label}>
      <p className="tcard-l">{label}</p>
      {children}
    </section>
  );
}

export type TodayCardsProps = {
  course: string;
  /** Days running with a question answered, or null when we could not read. */
  streak: number | null;
  /** Questions whose latest answer is wrong, or null when we could not read. */
  misses: number | null;
  /** The weakest subject and its band, or null until there is enough to say. */
  weakest: { name: string; band: string; index: number } | null;
  /** Where the S key goes, printed in the keyboard card. Null when nothing is
   * left to start. */
  firstHref: string | null;
  /** C14 (pre-beta audit): true once a read came back with no evidence in it
   * at all — a brand new account, not a failed read. The page prints one
   * line in its place instead of these three cards reporting the same
   * "nothing yet" three separate ways; Keyboard still has a job either way. */
  noEvidenceYet?: boolean;
};

export function TodayCards({
  course,
  streak,
  misses,
  weakest,
  firstHref,
  noEvidenceYet = false,
}: TodayCardsProps) {
  const missesHref = `/${course}/practice/misses`;
  return (
    <div className="tcards">
      {!noEvidenceYet && (
        <>
          {/* A streak of 0 is a claim about the reader, and on a failed read
              we do not have it to make — same posture as the misses below. */}
          <Card label="Streak">
            <p className={streak === null ? "tcard-v tcard-v-sm" : "tcard-v"}>
              {streak === null ? "Not now" : `${streak} ${streak === 1 ? "day" : "days"}`}
            </p>
            <p className="tcard-s">
              {streak === null
                ? "We could not read your answers this second."
                : streak === 0
                  ? "Answer one question today to start one."
                  : "Keep it by finishing one block."}
            </p>
          </Card>

          <Card label="Misses to fix" sig={misses !== null && misses > 0}>
            <p className={misses === null ? "tcard-v tcard-v-sm" : "tcard-v"}>
              {misses === null ? "Not now" : misses}
            </p>
            <p className="tcard-s">
              {misses === null
                ? "We could not read your answers this second."
                : misses > 0
                  ? "Questions you got wrong and have not seen again."
                  : "Nothing wrong on file. Answer some questions."}
            </p>
            {misses !== null && misses > 0 && (
              <Link className="tcard-a" href={missesHref}>
                Fix them now
              </Link>
            )}
          </Card>

          <Card label="Weakest subject">
            {weakest ? (
              <>
                <p className="tcard-v tcard-v-sm">{weakest.name}</p>
                <p className="tcard-s">{weakest.band} of the exam.</p>
                <Link
                  className="tcard-a"
                  href={`/${course}/practice/mixed/${weakest.index}`}
                >
                  Drill this subject
                </Link>
              </>
            ) : (
              /* Twenty answers is the floor `strongestWeakest` holds to: a
                 handful of lucky guesses in one subject should not crown the
                 other eleven "weakest". */
              <p className="tcard-s tcard-s-top">Answer 20 questions to see this.</p>
            )}
          </Card>
        </>
      )}

      <Card label="Keyboard">
        <dl className="tkeys">
          <div>
            <dt>
              <span className="kbd">S</span>
            </dt>
            <dd>{firstHref ? "start the first block" : "nothing left today"}</dd>
          </div>
          <div>
            <dt>
              <span className="kbd">M</span>
            </dt>
            <dd>open misses</dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}
