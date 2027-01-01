/**
 * The one number on Today, and the bar under it. Progress prints the same
 * block, larger and as its heading.
 *
 * Twenty segments rather than a continuous bar: a bar you have to measure
 * against its own end is a bar you read by guessing, and twenty blocks are
 * countable at a glance — each one is five per cent. The filled ones are ink;
 * the one the number is currently standing on is amber, which is the only
 * amber on this half of the screen and the only thing it says is "here".
 *
 * `percent` is clamped and rounded here rather than by the caller, so no page
 * can print a 103% or a `NaN%` however the number was worked out. A `null`
 * percent is the separate case of not having found out — see below.
 */
export function Readiness({
  percent,
  /** Print the label and number as the page's `h1`. Progress does; Today,
   * whose heading is the day, does not. */
  heading = false,
  /** Every condition met. The big line becomes the word rather than the
   * number, because at that point the word is the news; the number moves to
   * the small line above it, where it is still on the screen. */
  ready = false,
  /** Has the reader done anything the number could be read off? False on a
   * brand new account, where the score is the curve's intercept and not a
   * measurement of anybody. */
  evidence = true,
}: {
  /** The score, 0–100 — or null when it could not be read. */
  percent: number | null;
  heading?: boolean;
  ready?: boolean;
  evidence?: boolean;
}) {
  // Not read is not zero. A 0% with a bar under it is a statement about the
  // reader ("you have done none of this"); a database that did not answer has
  // not earned it. So the number goes to a quiet line and the bar goes away
  // entirely — an empty bar is still a bar, and it would read as "zero".
  // Two ways there is no number to print, and they are different facts about
  // different things: `read` is whether the database answered, `evidence` is
  // whether the reader has given it anything to answer with. A new account is
  // the second — the read went fine, and 19% is the logistic's intercept
  // wearing the reader's name. Both print words where the number goes; the
  // failed read says so first, because a summary we could not read cannot
  // tell us whether there was evidence in it either.
  const read = percent !== null && percent !== undefined;
  const known = read && evidence;
  const n = known ? Math.max(0, Math.min(100, Math.round(Number(percent) || 0))) : 0;
  // 20 segments, one per five points. At 0 none are lit and there is no edge:
  // an amber first segment at zero would read as "you have started".
  const lit = Math.ceil(n / 5);

  const head = (
    <>
      <span className="rdy-l">
        {known && ready ? `Readiness ${n}%` : "Readiness"}
      </span>
      {!read ? (
        <span className="rdy-none">not read just now</span>
      ) : !evidence ? (
        <span className="rdy-none rdy-nil">
          Nothing to measure yet. Read a chapter or answer a question.
        </span>
      ) : (
        <span className="rdy-n">
          {ready ? (
            "Ready."
          ) : (
            <>
              {n}
              <sup>%</sup>
            </>
          )}
        </span>
      )}
    </>
  );

  const Head = heading ? "h1" : "div";

  return (
    <div className="rdy">
      <Head className="rdy-head">{head}</Head>
      {known && (
        <div
          className="segbar"
          role="progressbar"
          aria-label="Readiness"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={n}
        >
          {Array.from({ length: 20 }, (_, i) => (
            <i
              key={i}
              aria-hidden="true"
              className={i < lit - 1 ? "on" : i === lit - 1 ? "edge" : ""}
            />
          ))}
        </div>
      )}
    </div>
  );
}
