/**
 * The two characters in the header's account box.
 *
 * A reader who has saved a display name gets their own initials; everyone
 * else gets the first two letters of the address they signed up with, which
 * is what the box held before there was a name to put in it. A visitor with
 * neither gets nothing, and the header prints "Sign in" instead.
 *
 * Here rather than in the layout because it is the one line on that screen
 * with corners worth a test: one-word names, one-letter names, and names
 * written with an initial and a full stop.
 */

/** A letter or a digit — what an initial may be, so "J.R." gives "JR". */
const LETTER = /[\p{L}\p{N}]/u;

/** The first letter or digit of a word, or an empty string. */
function firstLetter(word: string): string {
  return [...word].find((c) => LETTER.test(c)) ?? "";
}

export function initialsFor(
  name: string | null,
  email: string | null,
): string | null {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);

  if (words.length >= 2) {
    const two = firstLetter(words[0]) + firstLetter(words[1]);
    if (two) return two.toUpperCase();
  }
  if (words.length === 1) {
    // One word answers with its own first two letters, the way the address
    // does: "Maya" is "MA", and a name of one letter is that one letter.
    const letters = [...words[0]].filter((c) => LETTER.test(c));
    if (letters.length) return letters.slice(0, 2).join("").toUpperCase();
  }

  return email ? email.slice(0, 2).toUpperCase() : null;
}
