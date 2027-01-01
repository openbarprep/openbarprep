/**
 * Terms, Privacy, Corrections, Code, Contact: the same five links in the public
 * footer and in the slim line at the end of every course page, written once so
 * the two cannot drift.
 *
 * Each dot travels with the word BEFORE it, held to it by `.nodot`, so the
 * run can wrap on a phone without ever opening a line on a separator. See
 * `DotRun.tsx` for the rule.
 */

import Link from "next/link";
import { DotRun } from "@/components/ui/DotRun";
import { t } from "@/lib/messages";

export function FooterLinks({ prefetch }: { prefetch?: false }) {
  return (
    <DotRun
      items={[
        { href: "/terms", word: t("public.terms") },
        { href: "/privacy", word: t("public.privacy") },
        { href: "/corrections", word: t("public.corrections") },
        // The public copy of this site and course (since 1 January 2027).
        { href: "https://github.com/openbarprep/openbarprep", word: t("public.code") },
        // The way to reach a person, which the Terms and the Privacy page
        // both promise.
        { href: "mailto:hello@openbarprep.com", word: t("public.contact") },
      ]}
      keyOf={(item) => item.href}
      render={(item) =>
        // Three of the five are routes and take the router's link. The code
        // and the address are not, so each takes a plain anchor.
        !item.href.startsWith("/") ? (
          <a href={item.href} className="tap">{item.word}</a>
        ) : (
          <Link href={item.href} prefetch={prefetch} className="tap">
            {item.word}
          </Link>
        )
      }
      itemClass="nodot pubfoot-item"
      dotClass="pubfoot-sep"
    />
  );
}
