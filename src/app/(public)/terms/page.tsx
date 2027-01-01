/**
 * Terms. House copy, written here rather than loaded. The owner approves the
 * wording before it goes live, so the page carries no "Under review" mark.
 * Change the text, change the "Last updated" date with it.
 *
 * The contact address is written once, at the top, so a change to it is one
 * edit and not four.
 */

import Link from "next/link";
import { LICENCE_NAME, LICENCE_URL } from "@/lib/licence";
import { t } from "@/lib/messages";

export const metadata = { title: "Terms", description: t("meta.terms") };

/** The house address, the one the footer's Contact link writes to. */
const CONTACT = "hello@openbarprep.com";

export default function TermsPage() {
  return (
    <div className="pubprose">
      <p className="pubnote">Last updated 25 December 2026.</p>
      <h1 className="pubh1 pubh1-sm">Terms</h1>
      <div className="reader">
        <p>
          Open Bar Prep publishes The MPRE, Complete, a free course for the MPRE. There
          is nothing to buy, and reading it needs no account.
        </p>
        <p>
          These terms are the agreement between you and Open Bar Prep about using this
          site and the files on it. If you use the site, you accept them. Open Bar Prep
          is an independent project, run from India. To reach the person who runs it,
          write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
        </p>

        <h2>What you may do</h2>
        <p>
          Read the course on this site. Download the PDFs, keep them, print them, and
          pass them to a classmate, a study group, or a whole class. None of that needs
          our permission and none of it costs anything.
        </p>
        <p>
          You may also change the course and share your version. Our chapters, questions,
          flashcards, diagrams and PDFs are under a Creative Commons licence,{" "}
          <a href={LICENCE_URL}>{LICENCE_NAME}</a>. It asks four things of anyone who
          shares them:
        </p>
        <ul>
          <li>Say they come from Open Bar Prep, and link to openbarprep.com and to the licence.</li>
          <li>If you changed something, say so.</li>
          <li>Do not use them to make money.</li>
          <li>Put your changed version under the same licence.</li>
        </ul>
        <p>
          That is a summary. Where it and the licence differ, the licence decides.
        </p>

        <h2>What the licence does not cover</h2>
        <p>
          The course quotes the ABA Model Rules of Professional Conduct, the ABA Model
          Code of Judicial Conduct, their comments and the ABA&rsquo;s opinions, to teach
          them. Those words are the ABA&rsquo;s, not ours, and we cannot give you rights in
          them. The name Open Bar Prep and its mark are not part of the licence either:
          give a changed version a name of its own.
        </p>

        <h2>What you may not do</h2>
        <p>
          Do not sell the course or use it to make money. Do not present it as your own
          work, and do not publish a changed version as though it were ours.
        </p>
        <p>
          Do not copy the site in bulk with automated software, and do not try to break
          it, overload it, or reach data that is not yours. If you want the whole course,
          the downloads page already gives it to you.
        </p>
        <p>Nothing in these terms takes away a right the licence gives you.</p>

        <h2>Accounts</h2>
        <p>
          An account keeps your progress: the sections you have read, the answers you
          give, and the plan you are working. You also need one to sit a timed practice
          exam on the site; the same exams are in a free PDF on the downloads page.
          Everything is free, with or without an account.
        </p>
        <p>
          One account per person. Keep your password to yourself, and tell us if you
          think somebody else has it. We may close an account that is used to attack the
          site, to scrape it, or to resell what is on it.
        </p>

        <h2>This is not legal advice</h2>
        <p>
          The course teaches the ABA Model Rules of Professional Conduct and the Model
          Code of Judicial Conduct, because that is what the exam tests. It is study
          material. It is not advice about your own conduct, your own matter, or the law
          of your own jurisdiction. For that, ask a lawyer admitted there.
        </p>

        <h2>No promise about your result</h2>
        <p>
          We cannot promise you will pass. Nobody can. Using this course does not change
          how you are marked.
        </p>
        <p>
          Open Bar Prep is not affiliated with, or endorsed by, the National Conference of
          Bar Examiners (NCBE), which writes and scores the exam, or the American Bar
          Association (ABA). MPRE is a trademark of NCBE.
        </p>
        <p>
          The course and the site come as they are. We edit carefully and we fix what we
          find, but we do not promise the course is free of mistakes, that the site is
          always up, or that it fits your own exam and your own dates. To the extent the
          law allows, we are not liable for loss that comes from using it.
        </p>

        <h2>Changes and corrections</h2>
        <p>
          The course changes. We add to it, rewrite parts of it, and fix errors we find
          or that readers send in. Each fix is listed with the date it was made on the{" "}
          <Link href="/corrections">corrections</Link> page, so you can check a copy you
          downloaded against what is now true.
        </p>

        <h2>Changes to these terms</h2>
        <p>
          If these terms change, the new ones go on this page and the date at the top of
          it changes with them. There is no other version.
        </p>

        <h2>Contact</h2>
        <p>
          Questions about these terms, or about anything on the site: write to{" "}
          <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
        </p>
      </div>
    </div>
  );
}
