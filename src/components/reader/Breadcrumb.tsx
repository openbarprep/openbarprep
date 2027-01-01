/**
 * The line above the band: where this screen sits in the course.
 *
 * Mono, uppercase, hairline grey, with `/` between the steps — the separator
 * is a slash rather than a dash so the trail reads like the URL it mirrors.
 *
 * Three kinds of step, not two. An item with an `href` is a link. The LAST
 * item is the current place: ink, no link, `aria-current`. Anything else
 * without an `href` is a step that has no page of its own — the H2 group a
 * section sits under — and is plain grey text. Only one item on a trail can be
 * the current page, so the group must not claim it too.
 */

import Link from "next/link";

export type Crumb = { label: string; href?: string };

export function Breadcrumb({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="crumb">
      {items.map((item, i) => (
        <span key={`${item.label}-${i}`}>
          {i > 0 && (
            <span aria-hidden="true" className="crumb-sep">
              /
            </span>
          )}
          {item.href ? (
            <Link href={item.href}>{item.label}</Link>
          ) : i === items.length - 1 ? (
            <span aria-current="page" className="crumb-here">
              {item.label}
            </span>
          ) : (
            <span className="crumb-group">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
