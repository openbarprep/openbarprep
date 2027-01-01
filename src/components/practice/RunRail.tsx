"use client";

/**
 * The rail beside a run: what this run is, and how to work it.
 *
 * Moved out of `Runner.tsx` whole — the Runner owns the state of a run, and
 * the rail owns none of it, so the two read better apart than they did at 500
 * lines together. `Runner.tsx` re-exports the `RunRail` type, so nothing that
 * imported it has to change.
 */

/**
 * The three lines the rail heads a run with: what kind of run it is, what it
 * is called, and the one fact that says how to come at it — the chapter a
 * round is drawn from, or a subject's share of the exam.
 */
export type RunRail = { kicker: string; name: string; note: string };

/** The keys this screen answers to, printed where a toolbar would be. */
const KEYS: [string, string][] = [
  ["1 – 4", "choose"],
  ["Enter", "check"],
  ["N", "next question"],
];

/**
 * The rail: what this run is, and how to work it.
 *
 * One element at every width. Beside the card from 1180px up, where it sticks
 * while the reader scrolls the explanations; above the card below that, where
 * it is simply the screen's heading and the keys drop out because there is no
 * keyboard to legend.
 */
export function Rail({
  rail,
  signedIn,
  missed,
}: {
  rail: RunRail;
  signedIn: boolean;
  missed: number;
}) {
  return (
    <aside className="run-rail" aria-label="About this run">
      <p className="run-rail-kick">{rail.kicker}</p>
      {/* P15 in the pre-beta audit: the round runner had no h1 at all. This
          is the one place its name — "Confidentiality and privilege", not
          the "Round 1" kicker above it — is printed on the screen, so it is
          the page's heading; same class, so nothing about how it looks
          changes. */}
      <h1 className="run-rail-name">{rail.name}</h1>
      <p className="run-rail-note">{rail.note}</p>
      {signedIn && (
        <p className="run-rail-note run-rail-miss">Misses so far: {missed}</p>
      )}
      <dl className="run-keys">
        {KEYS.map(([key, what]) => (
          <div className="run-key" key={key}>
            <dt>{key}</dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
