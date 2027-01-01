/**
 * One question-to-screen rule, shared by the loaders and the validator.
 *
 * A question (or a card) names the section it belongs to as a pointer like
 * `7.2.1`, `7.2` or `13.2`. The book's screens do not always carry that exact
 * id: an H2 whose first child is an H3 has no `N.k` screen of its own, and an
 * H2 that does have one can still be followed by H3 screens under it. So a
 * pointer is resolved once, here, and every counter agrees:
 *
 *   1. the DEEPEST screen whose id equals the pointer or is a prefix of it
 *      (`7.2.1` under the screen `7.2.1`; `13.2.1` under `13.2.1` rather than
 *      `13.2`), else
 *   2. when no screen is a prefix of the pointer, the FIRST screen whose id
 *      starts with the pointer and a dot — a pointer left at a group H2 goes
 *      to that group's first section (`7.2` -> `7.2.1`), else
 *   3. null: the pointer names nothing in the chapter, which is an error the
 *      validator reports rather than a question that quietly counts nowhere.
 *
 * Every question lands on exactly one screen, so the per-section counts of a
 * chapter sum to the chapter's own total: no double counting into a parent,
 * no question dropped.
 */
export function screenForPointer(screenIds: string[], pointer: string): string | null {
  let best: string | null = null;
  for (const id of screenIds) {
    if (pointer !== id && !pointer.startsWith(`${id}.`)) continue;
    if (best === null || id.length > best.length) best = id;
  }
  if (best !== null) return best;
  return screenIds.find((id) => id.startsWith(`${pointer}.`)) ?? null;
}
