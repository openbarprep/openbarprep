/**
 * The words the shell prints, in one file.
 *
 * Not a translation framework, and deliberately not one: no library, no
 * loader, no context, no build step. A dictionary of English strings, a
 * lookup, and a per-key fallback — which is all a second language needs from
 * the code, and all the code should promise before there is a second language
 * to keep the promise to.
 *
 * What is in here is the chrome: the five nav words, the header, the auth
 * forms and their refusals, and the public frame's links. NOT the course text,
 * which is the book and lives in `courses/<id>/`, and not a screen's own prose,
 * which is written where it is printed. The line is: a word that appears in the
 * frame around every page is here; a sentence written for one screen stays on
 * that screen.
 *
 * The house name is not here either. "Open Bar Prep" is what this company is
 * called in every language, the way Le Monde is Le Monde in English.
 *
 * `en` is complete by construction — `MessageKey` is derived from it — so the
 * fallback below can never land on `undefined` for a key the code asks for.
 * A partial dictionary for another locale is the expected shape: whatever it
 * has, it uses; whatever it lacks, it gets in English.
 *
 * One thing to know before the second language arrives. The store below is
 * module state, and a module is loaded once per isolate — one worker on
 * Cloudflare, one Node process in development — and then shared by every
 * request that isolate serves. So `registerLocale` is a write every concurrent
 * reader can see. It is a boot-time call: register the locales once at module
 * initialisation (an import, a top-level call in this file's neighbourhood)
 * and never from a request handler, or a French reader's dictionary becomes
 * the English reader's too. `t()` itself only reads, so it is safe anywhere.
 */

import { FREE_TO_SHARE, NOT_AFFILIATED } from "./licence";

/** The English dictionary. Every other locale is measured against this one. */
const EN = {
  /* ── the study shell ─────────────────────────────────────────────────── */
  "nav.today": "Today",
  "nav.chapters": "Chapters",
  "nav.practice": "Practice",
  "nav.exams": "Exams",
  "nav.progress": "Progress",
  "nav.settings": "Settings",

  /* Printed next to Today, Progress and Settings in the sidebar (Today and
     Progress only in the mobile tab bar, which has no Settings tab) when the
     reader is signed out, so the bounce to sign-in (those three are
     account-only) is not a surprise when it comes — see B5
     in the pre-beta audit. Exams lost the tag in October (F3-20): its list
     opens for a visitor now. */
  "nav.accountTag": "account",

  /* The finished study documents (Strategy, Schedules, the exam dates, the
     one-sheet, the review sheet, the rule index) as a group, named in the sidebar, the
     chapters index and the practice hub — see B2 in the pre-beta audit.
     Short nav labels, not the pages' own H1s (which are full sentences), the
     same way `nav.chapters` is short where a chapter's own title is not. */
  "studyAids.title": "Study aids",
  "studyAids.strategy": "Strategy",
  "studyAids.schedules": "Schedules",
  "studyAids.examDates": "Exam dates",
  "studyAids.oneSheet": "One-sheet",
  "studyAids.reviewSheet": "Review sheet",
  "studyAids.ruleIndex": "Rule index",

  /* The exam dates page: what is next, under its title, and the marks in its
     table. The dates themselves are the file's (`products/exam-dates.md`). */
  "examDates.next": "Next sitting: {days}.",
  "examDates.registerBy": "Register by {date}, 11:59 p.m. Central time.",
  "examDates.closed": "Registration for it has closed.",
  "examDates.open": "The next one you can still register for: {days}. Register by {date}, 11:59 p.m. Central time.",
  "examDates.noneOpen": "No later sitting is listed here yet. Look for one on NCBE's registration page.",
  "examDates.none": "Every sitting listed here is over. Look for the new dates on NCBE's registration page.",
  "examDates.tagNext": "Next",
  "examDates.tagPast": "Past",
  "examDates.tagClosed": "Closed",
  /* On the schedules page, under the three plans. */
  "examDates.fromSchedules": "MPRE exam dates and registration deadlines",

  /* The caption beside the one-sheet's figure ("28"). The count behind it is
     of practice exam questions, not of the real exam, so it says so. */
  "oneSheet.rules": "rules that carry most of the marks on practice exams",

  /* The sidebar's landmarks and controls. Printed to a screen reader rather
     than to the page, which makes them easier to forget and no less read. */
  "shell.sidebar": "Sidebar",
  "shell.home": "Open Bar Prep home",
  "shell.expand": "Expand sidebar",
  "shell.collapse": "Collapse sidebar",
  "shell.studyNav": "Study",
  "shell.studyNavMobile": "Study, mobile",

  "header.signIn": "Sign in",
  /* The dark-mode switch: the same word whether it is on or off, and
     `aria-pressed` says which (F2-06). */
  "header.dark": "Dark",
  /* The switch on every chapter page: the short text or the full notes. */
  "notes.label": "Length of this chapter",
  "notes.short": "Short",
  "notes.full": "Full notes",
  "notes.failed": "That did not save. Check your connection and press it again.",
  "header.day": "day",
  "header.days": "days",
  "header.noExamDate": "Set your exam date in Settings",
  /** Read as "Account YJ": the word, then the reader's own initials. */
  "header.account": "Account",

  /* ── the auth forms ──────────────────────────────────────────────────── */
  "auth.email": "Email",
  "auth.password": "Password",
  /* The one rule for a new password, shown under the box on sign-up and on
     the new-password page, so no one learns it from a refusal (report 02,
     row 132; report 03, W4, December audit). */
  "auth.passwordHint": "At least 10 characters.",
  /* A switch under a new-password box: what was typed can be read back
     before it is sent, since there is no second box to catch a slip. */
  "auth.showPassword": "Show the password",

  "auth.signIn.title": "Sign in",
  /* Only shown when the URL carries `?next=`, i.e. the reader was bounced
     here from an account-only screen rather than arriving by choice — see B5
     in the pre-beta audit. Says why they landed here and that most of the
     site does not need this form at all. */
  "auth.signIn.why": "Sign in to keep your progress. Reading and practice need no account.",
  "auth.signIn.pending": "Signing in",
  "auth.signIn.forgot": "Forgot the password?",
  "auth.signIn.noAccount": "No account?",
  "auth.signIn.createOne": "Create one",

  /* The page a visitor lands on in place of an account-only one (W2 in the
     December audit): what that page is for, then the two ways in. The titles
     of Today, Progress, Settings and Exams are the nav's own words. */
  "door.metaTitle": "Free account",
  "door.today": "Your study plan for the day, one row for each thing to do, and the days left until your exam.",
  "door.progress": "What you have read and answered so far, how you stand in each subject, and what is left to do.",
  "door.settings": "Your exam date, your study plan and your account details.",
  "door.startTitle": "Start a study plan",
  "door.start": "Give your exam date and the time you have, and the plan sets out what to do each day.",
  "door.exams":
    "Four practice exams of sixty questions, timed and graded, with every answer explained. The same four are a free PDF on the Downloads page.",
  "door.why": "This page needs a free account, because it keeps your own work.",
  "door.open": "Reading, practice questions and flashcards need no account.",

  "auth.signUp.title": "Create a free account",
  "auth.signUp.submit": "Create the account",
  "auth.signUp.pending": "Creating the account",
  "auth.signUp.note": "Everything is free. The account keeps your progress across devices.",
  "auth.signUp.haveOne": "Already have one?",
  // The line under the button (F5-18 in the October audit), around two links:
  // "By creating an account you agree to the Terms. Privacy says what we keep."
  "auth.signUp.agree": "By creating an account you agree to the",
  "auth.signUp.privacyNote": "says what we keep.",

  "auth.signUp.sentTitle": "Check your inbox",
  /* The address typed follows these words, in bold, so a slip in it can be
     seen (December audit, report 03). It is printed for every address alike. */
  "auth.signUp.sentTo": "We sent a link to",
  "auth.signUp.sent":
    "Open it on any device and press the button on the page it opens, then come back to this tab and sign in.",
  /* Shown to everyone, because the form must not say whether an address
     already had an account (F3-05): a reader who already has one learns
     what to do without a stranger learning that they do. */
  "auth.signUp.sentExisting":
    "Already confirmed this address before? No new email comes. Sign in, or reset the password.",
  "auth.signUp.sentNote": "Nothing after a few minutes? Look in spam, or send it again.",
  "auth.signUp.resend": "Send the link again",
  "auth.signUp.resending": "Sending",
  "auth.signUp.resent":
    "If that address is waiting to be confirmed, a new link is on its way. Use the newest email.",

  "auth.reset.metaTitle": "Reset the password",
  "auth.reset.title": "Reset your password",
  "auth.reset.sent":
    "Check your inbox. If an account uses this address, a reset link is on its way. Nothing after a few minutes? Check spam, or send a new one below.",
  /* A reset link still works only in the browser that asked for it, and
     only the newest one (Stage 3, option 1: reset keeps that kind of link so
     the "current password" rule keeps working). Said up front, not after. */
  "auth.reset.device":
    "Open the link in this browser, on this device. Use only the newest email: opening an older one first stops the newest one working.",
  "auth.reset.submit": "Send the link",
  "auth.reset.again": "Send a new link",
  "auth.reset.pending": "Sending the link",
  "auth.reset.back": "Back to sign in",

  "auth.update.title": "Choose a new password",
  "auth.update.label": "New password",
  "auth.update.submit": "Save the password",
  "auth.update.pending": "Saving",
  "auth.update.currentLabel": "Current password",
  "auth.update.currentNote":
    "For your safety, enter your current password. A reset link stops working for this after 30 minutes. Forgot it? Ask for a new link and open it here.",
  "auth.update.currentLink": "Send a reset link",

  "auth.resend.titleSignup": "Send a new confirmation link",
  "auth.resend.titleReset": "Send a new reset link",
  "auth.resend.label": "Email to send it to",
  "auth.resend.submit": "Send a new link",
  "auth.resend.pending": "Sending",

  "auth.confirm.metaTitle": "Confirm your email",
  "auth.confirm.title": "Confirm your email",
  /* The button is the point of this page: a mail scanner that opens the
     link only loads the page, and the link stays good for the reader. Its
     words are not the email's ("Confirm my email"), so the second press does
     not read as "the first one did not work" (W5, December audit). */
  "auth.confirm.lead": "One step left. Press the button to confirm your address and sign in.",
  "auth.confirm.submit": "Finish and sign in",
  "auth.confirm.pending": "Confirming",
  "auth.confirm.bad":
    "This link is incomplete. Open the newest email from us and use its link, or send a new one.",

  /* Every refusal a visitor reads is one of ours — the provider's own message
     never reaches the page — so they are words of this site like any other. */
  "auth.error.email": "Enter the email you will sign in with.",
  "auth.error.password": "Use at least 10 characters.",
  "auth.error.signUpRefused":
    "That email cannot be used to create an account. If it is yours, sign in or reset the password.",
  "auth.error.signIn": "That email and password do not match.",
  "auth.error.linkExpired": "The reset link has expired. Ask for a new one.",
  "auth.error.currentMissing": "Enter your current password.",
  "auth.error.currentWrong":
    "That is not your current password. Forgot it? Ask for a reset link.",
  "auth.error.currentCheck":
    "We could not check your password just now. Try again in a minute.",
  "auth.error.samePassword": "That is your current password. Choose a new one.",
  "auth.error.weakPassword":
    "That password is too easy to guess. Choose a longer or less common one.",
  "auth.error.reauthNeeded":
    "For your safety, ask for a reset link and set the new password from there.",
  "auth.error.link":
    "That link has been used, has expired, or was opened on a different device. If your email is confirmed, sign in here.",
  "auth.error.linkSignup":
    "That confirmation link has expired or was already used. Confirmed already? Sign in below. If not, send a new link.",
  "auth.error.linkReset":
    "That reset link did not work. Reset links work only in the browser where you asked for them, only the newest one works (opening an older one first stops it too), and links expire. Send a new one and open it on this device.",
  /* Supabase paused, down, or out of reach (F3-07). Not the reader's fault,
     and most of the site does not need an account at all. */
  "auth.error.unavailable":
    "Accounts are briefly unavailable. Reading and practice still work. Try again in a few minutes.",
  "auth.error.tooMany":
    "Too many emails just now. Wait a few minutes, then try again. If you already asked, use the newest email.",
  /* The sign-in service's limit on tries (BE-04, December audit). Sign-in
     sends no email, so it has its own words; it never says the password is
     wrong, because nobody checked it. */
  "auth.error.tooManyTries": "Too many tries. Wait a few minutes and try again.",
  "auth.error.unconfirmed":
    "Confirm your email first. The link is in the message we sent when you signed up, or send a new one below.",

  /* The robot check (Cloudflare Turnstile) on the three forms that send email.
     When it is the check that failed, the message says so: never that the
     address is wrong, and never that anything was sent. */
  "auth.robot.missing":
    "The robot check has not finished yet. Wait a moment for it, then press the button again.",
  "auth.robot.failed":
    "The robot check did not pass, so nothing was sent. Try the check again, then press the button.",
  "auth.robot.unavailable":
    "We could not reach the robot check just now, so nothing was sent. Try again in a minute.",
  "auth.robot.unconfigured":
    "The robot check is not working on our side, so nothing was sent. Try again later.",
  "auth.robot.loadFailed":
    "The robot check could not load. Reload the page and try again. A content blocker can stop it.",

  /* ── the plan form ───────────────────────────────────────────────────── */
  /* Under the plans, for a reader who already has one: what changing it
     costs, said before the save because cleared ticks cannot come back. */
  "plan.changeNote":
    "Changing the plan starts it from today and clears any old ticks on that plan. Your answers, exams, cards and sections read stay.",

  /* ── the front page ──────────────────────────────────────────────────── */
  "home.lead":
    "A free course that teaches each rule whole, with questions that argue all four choices and the sheets for the last two days.",
  /* Each follows its number, after "24 chapters": 842 practice questions, 4
     timed exams. The numbers come off the course's own facts file. */
  "home.questions": "practice questions",
  "home.exams": "timed exams",
  "home.start": "Start reading",
  "home.pdfs": "Download the ten PDFs",
  "home.straightTo": "Or go straight to",
  "home.flashcards": "Flashcards",
  "home.note": "Free. An account is optional; it keeps your progress.",
  "home.tryOne": "Try one question",
  "home.noAccount": "No account needed",
  "home.chapter": "Chapter",
  "home.more": "More practice questions",

  /* ── a round or a mixed set, signed out ──────────────────────────────── */
  /* Shown over the first card when this browser holds answers from an earlier
     visit; `run.kept` when the first question is still to do. */
  "run.kept": "You have answered {n} of these questions before.",
  "run.keptFrom": "You have answered {n} of these questions before, so this starts at question {at}.",
  "run.startAgain": "Start again",
  /* Said on leaving. `{noun}` is "round" or "set". */
  "run.leaveKept": "Your answers are kept in this browser; you can pick this {noun} up later.",
  "run.leaveAgain": "Leave? This browser keeps your first answer to each question, not this new try.",

  /* ── what each page tells a search engine ────────────────────────────── */
  /* One sentence or two a page, shown under its title in search results and
     beside the picture when a link is shared. Plain facts, 155 letters at
     most. A `{token}` is filled from the course's files (`descriptions.ts`). */
  "meta.homeTitle": "Free MPRE prep course · Open Bar Prep",
  "meta.home":
    "Free MPRE prep: {chapters} chapters, {questions} practice questions with all four choices explained, and {exams} timed exams. Reading needs no account.",
  "meta.course":
    "What is in the free MPRE course from Open Bar Prep, from the book to the practice exams, and how to use it.",
  "meta.downloads":
    "The free MPRE course as PDFs: the book, the questions, the practice exams, the flashcards and the study sheets.",
  "meta.chapters":
    "All {chapters} chapters of the free MPRE course, grouped by exam subject, with each subject's share of the exam. No account needed.",
  "meta.chapter":
    "Chapter {no} of the free MPRE course from Open Bar Prep: {sections} on {title}.",
  "meta.section":
    "Section {id} of the free MPRE course from Open Bar Prep. It is in chapter {no}, {title}.",
  /* Follows a section's own first sentence, where the two fit together. */
  "meta.sectionFrom": "Chapter {no} of a free MPRE course.",
  "meta.close":
    "The closing checklist for chapter {no} of the free MPRE course: {title}.",
  "meta.practice":
    "Free MPRE practice questions, in rounds by topic and mixed sets by subject. All four choices are explained. No account needed.",
  "meta.round":
    "{name}: {count} free MPRE practice questions, all four choices explained. No account needed.",
  "meta.mixed":
    "{name}: {count} free MPRE practice questions, mixed, all four choices explained. No account needed.",
  "meta.cards":
    "{cards} free MPRE flashcards, one fact each, by chapter or all together. No account needed; an account saves your ratings.",
  "meta.cardsScope": "Free MPRE flashcards, one fact each: {name}. No account needed.",
  "meta.misses":
    "The practice questions you answered wrong the last time you tried them, ready to work again.",
  "meta.exams":
    "{exams} free MPRE practice exams, timed and graded. Sitting one here needs a free account; the same exams are a free PDF.",
  "meta.exam": "{name}: {count} questions in {minutes} minutes, graded when you hand it in.",
  "meta.examResults": "Your score on {name}, with every answer explained.",
  "meta.oneSheet":
    "The MPRE on one sheet: its subjects in order of exam weight, with the rules that carry most of the marks on practice exams. Free to read or download.",
  "meta.strategy":
    "How the MPRE is scored and paced, how to read the call of a question, and five steps for answering it.",
  "meta.schedules":
    "Free MPRE study schedules for 7 days, 14 days and one month, with what to do each day and how long it takes.",
  "meta.examDates":
    "The next MPRE test dates, the registration deadline for each, and the fee, checked against NCBE's own pages.",
  "meta.reviewSheet":
    "Every chapter's night-before checklist for the MPRE in one place, for the last 48 hours. Free to read or download.",
  "meta.ruleIndex":
    "Every rule the free MPRE course covers, by number, with the chapters that teach it.",
  "meta.about": "What Open Bar Prep is, what its one free MPRE course holds, and where its corrections are listed.",
  "meta.corrections":
    "Mistakes found and fixed in the free MPRE course, each with its date, and how to report one.",
  "meta.terms": "The terms for using Open Bar Prep and its free MPRE course.",
  "meta.privacy":
    "What Open Bar Prep keeps about you, what it does not, who handles it, and how to delete your account.",
  "meta.signIn": "Sign in to keep your progress in the free MPRE course. Reading and practice need no account.",
  "meta.signUp":
    "A free account keeps the sections you have read, the answers you give and your study plan. Everything is free, with or without one.",
  "meta.reset": "Ask for a link to set a new password for your Open Bar Prep account.",
  "meta.resetUpdate": "Set a new password for your Open Bar Prep account.",
  "meta.confirm": "The last step in making a free Open Bar Prep account: confirm your email address.",
  "meta.deleted": "Your Open Bar Prep account and everything saved with it have been deleted.",

  /* ── the public frame ────────────────────────────────────────────────── */
  "public.about": "About",
  "public.downloads": "Downloads",
  "public.terms": "Terms",
  "public.privacy": "Privacy",
  "public.corrections": "Corrections",
  "public.code": "Code",
  "public.contact": "Contact",
  "public.free": FREE_TO_SHARE,
  "public.independent": NOT_AFFILIATED,
  "public.siteNav": "Site",
} as const;

/** Every name a component may ask for. */
export type MessageKey = keyof typeof EN;

/** One locale's words — all of them, or only the ones written so far. */
export type Dictionary = Partial<Record<MessageKey, string>>;

/** The default, and the one dictionary that is always complete. */
export const DEFAULT_LOCALE = "en";

/**
 * The dictionaries, by locale.
 *
 * Held privately and handed out read-only: a caller that could write to this
 * could change what every later caller reads, from anywhere, with nothing
 * saying it had happened. `registerLocale` is the one way in.
 */
const dictionaries = new Map<string, Dictionary>([[DEFAULT_LOCALE, EN]]);

/** The English dictionary, for anything that needs to enumerate the keys. */
export const MESSAGES: Readonly<Record<string, string>> = EN;

/**
 * Add (or replace) a locale's words.
 *
 * Nothing calls it in the app yet — the second language will — and it is what
 * the fallback is tested through, rather than a test reaching into the store
 * behind it.
 *
 * Module init only. It mutates state the whole isolate shares; see the header.
 */
export function registerLocale(locale: string, dict: Dictionary): void {
  dictionaries.set(locale, dict);
}

/** Forget every locale but English. */
export function resetLocales(): void {
  dictionaries.clear();
  dictionaries.set(DEFAULT_LOCALE, EN);
}

/** The locales that have a dictionary, English included. */
export function locales(): string[] {
  return [...dictionaries.keys()];
}

/**
 * One string, in the locale asked for, falling back to English per key.
 *
 * Per key and not per dictionary: a half-translated locale should print the
 * half it has, and a missing word should cost that word rather than the
 * whole screen.
 *
 * `||` and not `??`, because an empty string is a missing translation and not
 * a translation to the empty string. A key someone left as `""` should print
 * the English word, not nothing at all.
 */
export function t(key: MessageKey, locale: string = DEFAULT_LOCALE): string {
  return dictionaries.get(locale)?.[key] || EN[key];
}

/** `t`, with each `{token}` in the string filled. A token with no value is a bug. */
export function fill(key: MessageKey, values: Record<string, string | number>): string {
  return t(key).replace(/\{(\w+)\}/g, (_, name: string) => {
    if (!(name in values)) throw new Error(`${key} needs a value for {${name}}`);
    return String(values[name]);
  });
}
