/**
 * The foot of a reading screen: where you are, and the two ways out.
 *
 * No boxes. A mono count on its own line, then the two destinations as equal
 * halves of one band between hairlines — the mockup's `.secfoot`. Next carries
 * the ink and the weight, because moving forward is what a reader does
 * ninety-nine times out of a hundred; Prev is the quiet half. With only one
 * destination the half becomes the whole row, so the chapter landing's single
 * way in is the same shape as a section's two.
 *
 * Both links name their destination, so the accessible name reads "Next 7.2
 * The Permission Slips" rather than a bare direction.
 */

import Link from "next/link";
import type { Neighbours } from "@/lib/content/loaders";

export function SectionFooter({
  index,
  total,
  count,
  neighbours,
  prevLabel = "Prev",
  nextLabel = "Next",
  label = "Section navigation",
}: {
  index?: number;
  total?: number;
  /** Overrides the "Section k of m" line — the close says "End of chapter 7". */
  count?: string;
  neighbours: Neighbours;
  prevLabel?: string;
  nextLabel?: string;
  /** The nav's accessible name. */
  label?: string;
}) {
  const { prev, next } = neighbours;
  const only = !prev || !next;
  const cell = (one: boolean) => (one ? " secfoot-wide" : "");
  return (
    <nav aria-label={label} className="secfoot">
      {count ? (
        <p className="secfoot-count">{count}</p>
      ) : index !== undefined && total !== undefined ? (
        <p className="secfoot-count">
          Section <span className="secfoot-at">{index}</span> of {total}
        </p>
      ) : null}
      {(prev || next) && (
        <div className="secfoot-links">
          {prev && (
            <Link href={prev.href} className={`secfoot-prev${cell(only)}`}>
              <span className="secfoot-dir">{prevLabel}</span>
              <span className="secfoot-title">{prev.title}</span>
            </Link>
          )}
          {next && (
            <Link href={next.href} className={`secfoot-next${cell(only)}`}>
              <span className="secfoot-dir">{nextLabel}</span>
              <span className="secfoot-title">{next.title}</span>
            </Link>
          )}
        </div>
      )}
    </nav>
  );
}
