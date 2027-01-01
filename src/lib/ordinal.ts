/**
 * "second pass", "third pass" — the one ordinal this site says out loud.
 *
 * Kept here rather than in the component that prints it because it is a pure
 * decision about English with no React in it, and because the second screen
 * that needs an ordinal should find one rather than write another.
 */

/** As far as the words go. Past this a reader is counting, not reading. */
const WORDS = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
];

/** `1st`, `2nd`, `11th`, `21st` — the numeral with the right two letters. */
function numeral(n: number): string {
  const tens = Math.abs(n) % 100;
  const ones = Math.abs(n) % 10;
  // Eleven, twelve and thirteen take "th" whatever their last digit says.
  const suffix =
    tens >= 11 && tens <= 13
      ? "th"
      : ones === 1
        ? "st"
        : ones === 2
          ? "nd"
          : ones === 3
            ? "rd"
            : "th";
  return `${n}${suffix}`;
}

/**
 * The ordinal a reader would say for a small count — `first`, `second`,
 * `third` — and the numeral past the words, because "twenty-first pass" is
 * not a phrase this site needs to spell. Anything that is not a whole count
 * prints as a numeral too: a label is not worth throwing over.
 */
export function ordinalWord(n: number): string {
  if (!Number.isInteger(n) || n < 1) return numeral(n);
  return WORDS[n - 1] ?? numeral(n);
}
