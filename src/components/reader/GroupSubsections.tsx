/**
 * A group's own subsections, listed under its lead — B6 in the pre-beta
 * audit, refined.
 *
 * A group heading sometimes carries only a short paragraph before its first
 * H3 — a one-sentence scope note ("Source: common law..."), or a definition
 * that applies to the whole group but is not itself a page's worth of
 * reading. Dropping that screen from the previous/next chain (the fix's
 * first pass) cost the reader the one paragraph explaining what its
 * subsections have in common; this list is the other half of the fix, so the
 * page is never a title, the chrome, and one short paragraph with nowhere
 * else to go.
 *
 * `screens` is the group's OTHER screens — its own lead is not repeated in
 * its own list — each already loaded, so the title and the first line come
 * off the same data the page itself reads rather than a second lookup.
 */

import Link from "next/link";

/** The first line of a screen's first block, stripped down to plain words. */
function firstLine(md: string): string {
  const plain = md
    .replace(/\n+/g, " ")
    .replace(/^>\s?/, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/`(.+?)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  const LIMIT = 120;
  if (plain.length <= LIMIT) return plain;
  // Cut at the last whole word inside the limit, so the snippet never ends
  // mid-word.
  const cut = plain.slice(0, LIMIT);
  const atWord = cut.slice(0, cut.lastIndexOf(" "));
  return `${atWord || cut}…`;
}

export function GroupSubsections({
  course,
  chapterNo,
  screens,
}: {
  course: string;
  chapterNo: number;
  screens: { id: string; title: string; blocks: { md: string }[] }[];
}) {
  if (!screens.length) return null;
  const base = `/${course}/chapters/${chapterNo}`;
  return (
    <nav aria-label="This group's sections" className="sec-subs">
      <p className="label sec-subs-lab">In this group</p>
      <ol className="sec-subs-list">
        {screens.map((s) => (
          <li key={s.id}>
            <Link href={`${base}/${s.id}`} className="sec-sub">
              <span className="sec-sub-title">{s.title}</span>
              {s.blocks[0] && (
                <span className="sec-sub-line">{firstLine(s.blocks[0].md)}</span>
              )}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
