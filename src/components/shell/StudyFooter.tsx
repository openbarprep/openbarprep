import { FooterLinks } from "@/components/public/FooterLinks";

/**
 * The slim line at the end of every course page (December audit, report 07,
 * item 8): once a reader was in the course there was no Terms, Privacy,
 * Corrections or Contact link anywhere.
 *
 * It is the last thing in the page's own column, never fixed, so it cannot
 * cover a control. A running exam has none: `.sfoot` in section.css hides it
 * there. Nothing is loaded ahead for it (`prefetch={false}`): it is on every
 * course page, and few readers press it.
 */
export function StudyFooter() {
  return (
    <footer className="sfoot">
      <FooterLinks prefetch={false} />
    </footer>
  );
}
