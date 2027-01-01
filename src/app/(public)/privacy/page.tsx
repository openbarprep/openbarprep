/**
 * Privacy. House copy, written here rather than loaded. The owner approves the
 * wording before it goes live, so the page carries no "Under review" mark.
 * Change the text, change the "Last updated" date with it. Every sentence has
 * to stay true of what the site does: a change to cookies, storage, emails or
 * providers is a change to this page.
 *
 * The contact address is written once, at the top, so a change to it is one
 * edit.
 */

import { t } from "@/lib/messages";

export const metadata = { title: "Privacy", description: t("meta.privacy") };

/** The house address, the one the footer's Contact link writes to. */
const CONTACT = "hello@openbarprep.com";

export default function PrivacyPage() {
  return (
    <div className="pubprose">
      <p className="pubnote">Last updated 26 December 2026.</p>
      <h1 className="pubh1 pubh1-sm">Privacy</h1>
      <div className="reader">
        <p>
          Reading needs no account, and a reader who never signs in is never named here.
          This page says what changes when you do sign in.
        </p>
        <p>
          Open Bar Prep is an independent project, run from India. &ldquo;We&rdquo; on this
          page means Open Bar Prep. To reach the person who runs it and answers for your
          data, write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
        </p>

        <h2>Reading without an account</h2>
        <p>
          The chapters, the practice questions, the flashcards, the list of practice
          exams and the downloads all work with no account. Sitting a timed practice
          exam on the site needs an account; the same four exams are in a free PDF on
          the downloads page.
        </p>
        <p>
          Without an account, our database stores nothing about you. Your browser keeps
          the small cookies and the answers described below, on your own device, and
          Cloudflare handles your requests as described under Technical logs.
        </p>

        <h2>What an account stores</h2>
        <p>
          Your email address. When you sign up, sign in, change your password or delete
          your account, our server passes your password straight to our sign-in
          provider, Supabase, and does not store it or record it. Supabase keeps only a
          hash of it: a scrambled form that cannot be turned back into the password.
          Supabase also records when you signed up and when you last signed in.
        </p>
        <p>
          And your progress, which is the whole point of the account: the sections you
          have read, the answers you give to questions, how you rate each flashcard, the
          practice exams you sit and how you scored, your exam date, the plan you are
          working and the days of it you tick off, the display name you choose, and your
          time zone.
        </p>

        <h2>Where it is kept</h2>
        <p>
          In a Supabase database hosted in the United States, so if you live in the EU or
          the UK, your account is held outside it. The site itself runs on Cloudflare,
          which serves the pages to you. The two emails below are sent through Resend,
          which receives your email address only to deliver them. Those three companies
          and nobody else hold what is listed above on our behalf.
        </p>
        <p>
          Mail you send to <a href={`mailto:${CONTACT}`}>{CONTACT}</a> is forwarded by
          Cloudflare to the Gmail inbox of the person who runs the site, so Google holds
          it too.
        </p>

        <h2>Why we use it, and for how long</h2>
        <p>
          We use what an account stores to run the account you asked for: to sign you in
          and to keep your progress. We use the robot check and the technical logs below
          to keep the site working and safe, and the visit counts to see how many people
          read it. EU and UK privacy law asks for the legal reason behind each use: the
          first rests on the agreement you make when you sign up (the Terms); the others
          rest on our legitimate interest in a site that works, is safe, and knows how
          many people read it.
        </p>
        <p>
          What an account stores is kept until you delete the account. There is one
          exception: if you start a study plan again, the days you ticked off in that
          plan before are cleared, and cannot be brought back.
        </p>

        <h2>What we do not do</h2>
        <p>
          We do not run advertising. We do not sell, rent or trade your data, and we do
          not pass it to anyone building a profile of you. We do not track you across
          other sites.
        </p>

        <h2>Visit counts</h2>
        <p>
          We use Cloudflare Web Analytics to count visits: how many people opened a page,
          and roughly on what kind of device. It sets no cookies, and the counts are
          totals rather than records about a person. Cloudflare adds it to each page as
          it serves the page.
        </p>

        <h2>Technical logs</h2>
        <p>
          Like any web host, Cloudflare receives your IP address and technical details of
          your browser with every request, and keeps logs of the traffic it handles. We
          keep a log of our own there too, for up to 7 days: one line for each visit, with
          the page&rsquo;s address and technical details that can include your IP address
          and your browser, and a short line when something fails. The failure lines are
          written to leave out emails, passwords and account numbers. We use this log only
          to find faults and stop abuse.
          Supabase keeps technical logs of the requests our server sends it, and of your
          browser&rsquo;s visit when you open a password reset link, which passes
          through Supabase on its way back to this site. Resend keeps a record of each
          email it delivers. Each company keeps its logs for periods it sets itself.
        </p>

        <h2>Cookies</h2>
        <p>
          We set five kinds. None of them follows you to another site, and none of them
          is used for advertising.
        </p>
        <p>
          Your sign-in session, so you stay signed in. It is set when you sign in and
          cleared when you sign out. A long one is stored in numbered parts, which
          together are still the one session.
        </p>
        <p>
          A one-time code for emailed links. When you sign up, ask for a password reset,
          or ask for a new link, the sign-in system sets a few cookies holding a one-time
          code, which it checks when a reset link is opened in this browser. They are
          cleared when you sign out; if you never sign out, they expire after about 13
          months.
        </p>
        <p>
          Your light or dark theme. It is set on your first visit, to match your
          device&rsquo;s setting, and changes when you press Dark.
        </p>
        <p>
          Whether you collapsed the course sidebar. It is set only when you use that
          button.
        </p>
        <p>
          Whether you read the short chapters or the full notes. It is set only when
          you press Short or Full notes. The theme, sidebar and chapter-length cookies
          last a year.
        </p>

        <h2>Kept in your browser</h2>
        <p>
          Answers you give to practice questions without an account are kept in your own
          browser, not on our servers, so that they are not lost if you make one. The
          site also uses them to open a practice round where you stopped and to count
          your answers on the Practice page, so anyone who uses this browser can see
          them. The next time someone is signed in and opens a chapter, the practice or another
          study page in that browser, the site offers to add them to that account, with
          Add and No thanks. Either choice
          clears them from the browser; any the site could not add stay and are offered
          again. On a shared computer, the next person to sign in may be offered your
          answers, so choose No thanks if they are not yours.
        </p>
        <p>
          Ticks on a chapter&rsquo;s night-before checklist and on the review sheet are
          kept in your browser too, and never leave it. Clearing this site&rsquo;s data in
          your browser removes all of it.
        </p>

        <h2>Emails we send</h2>
        <p>
          Two, and only when you ask for them: the message that confirms a new account,
          and the message that resets a forgotten password. Both are sent by our sign-in
          provider, Supabase, through Resend, an email delivery service. There is no
          newsletter and no marketing mail.
        </p>
        <p>
          The forms that send them (sign up, reset a password, send a new link) first
          run Cloudflare Turnstile, a check that you are not a robot. Cloudflare receives
          your IP address, technical details of your browser and its connection, and
          which site you are on. It says it uses them to detect bots and to improve its
          bot detection.
        </p>

        <h2>Deleting your account</h2>
        <p>
          Go to Settings, then Delete account. That removes the account, your email
          address, and every row of progress stored with it. It happens straight away and
          it cannot be undone. If you would rather we did it, write to{" "}
          <a href={`mailto:${CONTACT}`}>{CONTACT}</a> and ask.
        </p>
        <p>
          Some copies can stay for a while outside our database: Resend&rsquo;s record of
          the emails it delivered to you, and the technical logs that Supabase and
          Cloudflare keep. Those companies remove them on their own schedules. Mail you
          sent us stays in the inbox it was forwarded to until we delete it.
        </p>

        <h2>Your rights</h2>
        <p>
          You can ask to see what we hold about you, ask us to correct it, or ask us to
          delete it. You can also object to our use of your data for keeping the site
          safe or counting visits, ask for your data in a form you can move, or ask us to limit its use.
          Write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. Deleting is also in your
          own hands, in Settings, as above.
        </p>
        <p>
          If you think we have handled your data wrongly, you can complain to a data
          protection regulator, such as the one where you live.
        </p>

        <h2>Children</h2>
        <p>
          This is a course for people preparing for a professional licensing exam. It is
          not aimed at children, and accounts are not meant for anyone under 16.
        </p>

        <h2>Changes to this page</h2>
        <p>
          If what we do changes, this page changes with it and the date at the top
          changes too. There is no other version.
        </p>

        <h2>Contact</h2>
        <p>
          Questions about any of this: write to{" "}
          <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
        </p>
      </div>
    </div>
  );
}
