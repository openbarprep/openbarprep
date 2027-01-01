/**
 * The one sentence that tells a reader who cannot see the screen what the
 * number keys do.
 *
 * Three screens answer to 1–4 — the question card, the exam runner, and the
 * plan list on Start — and each of them says so by printing a small digit
 * beside every row. That digit is `aria-hidden`, and rightly so: read aloud
 * before each choice it would be "one, A, a lawyer may…", four times a
 * question, which is noise. So the fact is said once, above the group, in a
 * line only a screen reader reaches.
 *
 * Deliberately not a `title` or an `aria-describedby` on the group: a
 * described-by is read after the group's own label and role, by which time
 * the reader has already been moved into the first choice. A line before it
 * is heard on the way in.
 *
 * `count` is how many rows there are, because a screen with three plans must
 * not promise four keys.
 */
export function KeyHint({ count = 4 }: { count?: number }) {
  return (
    <p className="sr-only">
      Keys 1 to {count} choose.
    </p>
  );
}
