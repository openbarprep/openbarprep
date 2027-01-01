/**
 * The rail beside the reading column.
 *
 * It does not summarise the screen — the screen is right there — it says what
 * the screen is made of: the titles of the rule boxes on this page as a mono
 * list, and the mnemonic as a small inverted block. Nothing else. Where the
 * reader sits in the chapter is the footer's line, said once at the foot of
 * the page rather than twice.
 *
 * Two content states it has to survive: a screen with no rule box (the list
 * and its head are not printed at all) and a mnemonic with no sub-bullets
 * (the word alone). A screen with neither is a rail with nothing in it, and
 * `hasRailContent` is how the page knows not to draw the column at all.
 *
 * The same component serves the sticky desktop rail and the collapsed block
 * under the title on narrow screens; only the wrapper differs.
 */

import type { Mnemonic } from "@/lib/content/loaders";

/**
 * The mark in front of each mnemonic item: its letter, so the word and the
 * list read as one thing. A word of one repeated letter would give identical
 * marks, so those are numbered as well. A word whose letters do not match the
 * items one for one (a run of hooks, "Warn, wait, hand over, pay back") falls
 * back to plain numbers.
 */
function marks(word: string, count: number): string[] {
  const letters = word.replace(/[^A-Za-z]/g, "").toUpperCase().split("");
  if (letters.length !== count)
    return Array.from({ length: count }, (_, i) => String(i + 1));
  const allSame = letters.every((l) => l === letters[0]);
  return letters.map((l, i) => (allSame ? `${l}${i + 1}` : l));
}

/** Past this many letters a mnemonic is a phrase, and prints at a sentence's size. */
export const MNEMONIC_WORD_MAX = 12;

export type RailProps = {
  /** Titles of the rule boxes on the screen. */
  rules: string[];
  mnemonic: Mnemonic | null;
};

/** True when there is anything to put in the rail. */
export function hasRailContent({ rules, mnemonic }: RailProps): boolean {
  return rules.length > 0 || mnemonic !== null;
}

/**
 * `heading` prints the rail's own "Rules on this page" line; the collapsed
 * block on narrow screens turns it off, because its `<summary>` already says
 * what it holds.
 */
export function Rail({
  rules,
  mnemonic,
  heading = true,
}: RailProps & { heading?: boolean }) {
  const marked = mnemonic ? marks(mnemonic.word, mnemonic.items.length) : [];
  return (
    <>
      {rules.length > 0 && (
        <>
          {heading && <p className="rail-head">Rules on this page</p>}
          <ul className="rail-rules">
            {rules.map((rule, i) => (
              <li key={i}>{rule}</li>
            ))}
          </ul>
        </>
      )}
      {mnemonic && (
        <div className="rail-mnem">
          <p className={mnemonic.word.length > MNEMONIC_WORD_MAX ? "rail-mnem-word is-phrase" : "rail-mnem-word"}>{mnemonic.word}</p>
          {mnemonic.items.length > 0 && (
            <ul>
              {mnemonic.items.map((item, i) => (
                <li key={i}>
                  <b>{marked[i]}</b>
                  {item}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}
