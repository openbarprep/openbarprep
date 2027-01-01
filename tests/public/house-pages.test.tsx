/**
 * Terms and Privacy: the two house pages a reader is entitled to believe.
 *
 * They were drafts with holes in them. A square bracket on a live page is a
 * note to the author that a reader is being shown instead, so what is under
 * test here is mostly the absence of things: no `[contact]`, no "that page is
 * not built yet", no em dash anywhere in what is served.
 *
 * The rest is the three promises the pages make that something else has to
 * keep: Terms points at `/corrections`, Privacy prints an address a reader can
 * actually write to, and Privacy names the control that deletes the account
 * rather than only offering to do it by hand.
 *
 * Both pages are plain functions with no data behind them, so this renders
 * them to markup and reads it. Nothing here touches Supabase or the database.
 */

import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LICENCE_NAME, LICENCE_URL } from "@/lib/licence";

const { default: TermsPage } = await import("@/app/(public)/terms/page");
const { default: PrivacyPage } = await import("@/app/(public)/privacy/page");

const terms = () => renderToStaticMarkup(<TermsPage />);
const privacy = () => renderToStaticMarkup(<PrivacyPage />);

describe("Terms", () => {
  it("is headed Terms, carries its date, and has no Under review mark", () => {
    const html = terms();
    expect(html).toContain('<h1 class="pubh1 pubh1-sm">Terms</h1>');
    expect(html).toContain("Last updated 25 December 2026.");
    expect(html).not.toContain("Under review");
  });

  // The page names the house and says how to reach the person who runs it.
  it("names the house and who runs it", () => {
    const html = terms();
    expect(html).toContain("the agreement between you and Open Bar Prep");
    expect(html).toContain("Open Bar Prep is an independent project, run from India.");
    expect(html).toContain("To reach the person who runs it");
  });

  /**
   * Check round 1 of Stage 6, finding 1: Accounts said "It unlocks nothing,
   * because nothing here is locked", but sitting a timed exam on the site
   * needs an account (the middleware sends a signed-out reader to sign in),
   * and Privacy says so. The paragraph now says the same as Privacy.
   */
  it("says what an account is for, and that sitting an exam needs one", () => {
    const html = terms();
    expect(html).toContain(
      "An account keeps your progress: the sections you have read, the answers you " +
        "give, and the plan you are working. You also need one to sit a timed practice " +
        "exam on the site; the same exams are in a free PDF on the downloads page. " +
        "Everything is free, with or without an account.",
    );
    expect(html).not.toContain("unlocks nothing");
    expect(html).not.toContain("nothing here is locked");
  });

  it("gives the licence, what it does not cover, and who we are not", () => {
    const html = terms();
    expect(html).toContain(`<a href="${LICENCE_URL}">${LICENCE_NAME}</a>`);
    expect(html).toContain("Those words are the ABA");
    expect(html).toContain("is not affiliated with, or endorsed by, the National Conference of Bar Examiners");
    // The old terms let nobody change the files; the licence does.
    expect(html).not.toContain("whole or not at all");
  });

  it("sends the reader to the corrections page it promises", () => {
    expect(terms()).toContain('href="/corrections"');
  });

  /**
   * The stale line it replaced was `<strong>[That page is not built yet.]</strong>`.
   * A bracket is how an unfinished page looks, so none is allowed through.
   */
  it("shows the reader no placeholder brackets", () => {
    expect(terms()).not.toContain("[");
  });
});

describe("Privacy", () => {
  it("is headed Privacy, carries its date, and has no Under review mark", () => {
    const html = privacy();
    expect(html).toContain('<h1 class="pubh1 pubh1-sm">Privacy</h1>');
    expect(html).toContain("Last updated 26 December 2026.");
    expect(html).not.toContain("Under review");
  });

  /**
   * Stage 6 (E7 in the October audit): the page said the practice exams work
   * with no account (sitting one needs an account), counted the cookies two
   * ways ("two" and "three"), and said "we never see" the password, which
   * passes through the site's server. Each line below is what makes the page
   * true of the site now; each `not` is a sentence that was not.
   */
  it("says what works without an account, and that sitting an exam needs one", () => {
    const html = privacy();
    expect(html).toContain("Sitting a timed practice exam on the site needs an account");
    expect(html).not.toContain("the practice exams and");
    expect(html).toContain("Without an account, our database stores nothing about you.");
  });

  it("counts the cookies once, and names each by its job", () => {
    const html = privacy();
    expect(html).toContain("We set five kinds.");
    expect(html).not.toContain("two small cookies");
    expect(html).not.toContain("We set three");
    expect(html).toContain("A long one is stored in numbered parts");
    expect(html).toContain("A one-time code for emailed links.");
    // Check round 1, finding 3: someone who asks for a link and never signs
    // in keeps these, and the sign-in library gives them 400 days.
    expect(html).toContain(
      "They are cleared when you sign out; if you never sign out, they expire after " +
        "about 13 months.",
    );
    expect(html).toContain("It is set on your first visit");
    expect(html).toContain("It is set only when you use that");
    expect(html).toContain("Whether you read the short chapters or the full notes.");
  });

  it("says what the browser keeps, and the shared-computer case", () => {
    const html = privacy();
    expect(html).toContain("Kept in your browser");
    expect(html).toContain("the next person to sign in may be offered your");
    expect(html).toContain("night-before checklist");
  });

  it("says what the kept answers also do, and what a restarted plan clears", () => {
    const html = privacy();
    expect(html).toContain("open a practice round where you stopped");
    expect(html).toContain("if you start a study plan again, the days you ticked off in that plan before are cleared");
  });

  it("is exact about the password", () => {
    const html = privacy();
    expect(html).not.toContain("We never see it");
    expect(html).toContain("our server passes your password straight to our sign-in");
    expect(html).toContain("does not store it or record it");
  });

  it("names who runs the site, the legal reasons, where the data is, and the regulator", () => {
    const html = privacy();
    expect(html).toContain("Open Bar Prep is an independent project, run from India.");
    expect(html).toContain("To reach the person who runs it and answers for your");
    expect(html).toContain("legal reason");
    expect(html).toContain("kept until you delete the account");
    expect(html).toContain("hosted in the United States");
    expect(html).toContain("complain to a data");
  });

  // Check round 1, finding 8: the visit counts are for counting readers, not
  // for keeping the site safe, so the page gives them their own reason.
  it("gives the visit counts their own reason", () => {
    const html = privacy();
    expect(html).toContain(
      "We use the robot check and the technical logs below to keep the site working " +
        "and safe, and the visit counts to see how many people read it.",
    );
    expect(html).toContain(
      "the first rests on the agreement you make when you sign up (the Terms); the " +
        "others rest on our legitimate interest in a site that works, is safe, and " +
        "knows how many people read it.",
    );
    expect(html).not.toContain("the robot check, the visit counts and");
  });

  // Check round 1, finding 7: with legitimate interest named as a reason,
  // the rights list also names objecting, moving the data, and limiting use.
  it("names the rights that go with the reasons it gives", () => {
    const html = privacy();
    expect(html).toContain("ask us to correct it, or ask us to delete it. You can also");
    expect(html).toContain(
      "You can also object to our use of your data for keeping the site safe or counting visits, ask for " +
        "your data in a form you can move, or ask us to limit its use.",
    );
  });

  // Check round 1, finding 5: a password reset link opens Supabase's own
  // address first, so Supabase sees the reader's browser, not only our server.
  it("says Supabase sees the browser when a reset link is opened", () => {
    const html = privacy();
    expect(html).toContain(
      "Supabase keeps technical logs of the requests our server sends it, and of your " +
        "browser’s visit when you open a password reset link, which passes " +
        "through Supabase on its way back to this site.",
    );
    expect(html).toContain("Resend keeps a record of each email it delivers.");
  });

  it("says where copies stay after a deletion, and where contact mail goes", () => {
    const html = privacy();
    expect(html).toContain("Some copies can stay for a while outside our database");
    expect(html).toContain("Gmail");
  });

  it("prints an address a reader can write to", () => {
    expect(privacy()).toContain('href="mailto:hello@openbarprep.com"');
  });

  /**
   * Deleting is the reader's own to do, and the page has to name the control
   * by the words that are on it, or the instruction sends them hunting.
   */
  it("names the control that deletes the account", () => {
    expect(privacy()).toContain("Delete account");
  });

  it("shows the reader no placeholder brackets", () => {
    expect(privacy()).not.toContain("[");
  });

  // Stage 8 B: the robot check on the three forms that send email.
  it("says the email forms use Cloudflare Turnstile, and what Cloudflare receives", () => {
    const html = privacy();
    expect(html).toContain("Cloudflare Turnstile");
    expect(html).toContain("your IP address");
    // Check round 1, finding 1: Cloudflare's addendum names a second use
    // (improving its bot detection), so the page must not say "only".
    expect(html).toContain("to detect bots and to improve its bot detection");
    expect(html).toContain("which site you are on");
    expect(html).not.toContain("only to detect bots");
  });
});

/**
 * The house rule, against the rendered markup rather than the source: a
 * screen reader gives an em dash a pause of no stated length. `no-em-dash`
 * scans the files; this scans what a reader is actually handed.
 */
describe("the em dash", () => {
  it("is on neither page", () => {
    expect(terms()).not.toContain("—");
    expect(privacy()).not.toContain("—");
  });
});
