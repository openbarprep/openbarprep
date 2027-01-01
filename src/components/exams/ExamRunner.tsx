"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { InlineMarkdown, Markdown } from "@/lib/content/markdown";
import type { ExamQuestion } from "@/lib/content/exams";
import { clock, examKeyAction, inField } from "./keys";
import { KeyHint } from "@/components/ui/KeyHint";
import { DAILY_LIMIT_MESSAGE, DAILY_LIMIT_REASON } from "@/lib/study/daily-cap";

/**
 * Two hours, sixty questions, no marking until the end.
 *
 * This is deliberately not the `Runner`. A run of the bank is a conversation:
 * pick, check, read why, move on — and the component that does that is built
 * around the fact that the answer key is already in the page. An exam is the
 * opposite of all three: nothing is checked, nothing is explained, and the
 * key is not in the page at all. What is shared is the choice-row grammar
 * (`.qp-choices`, `.qp-row`), which is the reader's eye and not the logic, so
 * the classes are borrowed and the component is its own.
 *
 * What the screen adds over a card in a column:
 *
 * - one mono head: which paper, where the reader is, what is left on the
 *   clock, counted from the sitting's own `started_at` against the SERVER's
 *   moment (this browser's offset from it is measured once and taken back
 *   out — see `skew`) and ticking once a second;
 * - a strip of sixty cells, answered in ink, the current one edged amber,
 *   which is both the map of the paper and the way to jump around it. On a
 *   phone it folds into a `Jump · 12 of 60` disclosure, because six rows of
 *   ten cells is over a third of the screen and the question has to be the
 *   first thing on it. And at every width the skip link before it is the way
 *   past sixty tab stops for a reader on the keyboard;
 * - a draft posted two seconds after the last change and on every move, so a
 *   closed tab costs the question the reader was on and nothing more;
 * - one Submit, which asks once, and a clock that hands the paper in by
 *   itself when it runs out;
 * - a way out that asks first, because the clock is the server's and leaving
 *   the page does not stop it (F3-10 in the October audit).
 *
 * A paper that is in is LEFT behind: the move to the results replaces this
 * page in the history rather than adding to it, so Back from the results is
 * the exams list and not a paper that has already been graded (F3-11). And
 * it is a full page load, not a move inside the app, so the browser drops
 * every page it was holding in memory: Back cannot bring up an exams list
 * from before the hand-in (see `openPage`).
 */

/** Keeping the choices. Written loosely: the runner wants one bit back. */
export type SaveDraftFn = (input: {
  course: string;
  sessionId: string;
  draft: Record<string, string>;
}) => Promise<{ ok?: boolean }>;

/** Handing the paper in. The score comes back; the runner does not read it —
 * the results screen reads the row, which is what makes that URL shareable. */
export type SubmitExamFn = (input: {
  course: string;
  sessionId: string;
  answers: Record<string, string>;
}) => Promise<{ ok?: boolean; reason?: string }>;

export type ExamRunnerProps = {
  course: string;
  /** `Practice exam 1` — the head's first fact, and the only place the paper
   * is named. The runner never needs its number: the hrefs it might use are
   * built by the page and handed down. */
  name: string;
  sessionId: string;
  /** The sitting's own `started_at`, ISO. The clock counts from this. */
  startedAt: string;
  /**
   * What the clock said on the SERVER when this page was built, ISO.
   *
   * The deadline is a server timestamp and the grader measures against a
   * server timestamp, so a browser whose clock is ten minutes fast would
   * otherwise hand the paper in ten minutes early and be told it was on time.
   * The runner takes the difference once, at mount, and counts down against
   * that. Absent, the browser's own clock is used, which is what it did
   * before and is right to within however far that clock is out.
   */
  serverNow?: string;
  minutes: number;
  questions: ExamQuestion[];
  /** What was already chosen, from the sitting's draft. */
  initialDraft?: Record<string, string>;
  onSaveDraft?: SaveDraftFn;
  onSubmit?: SubmitExamFn;
  /** `/mpre/exams/1/results`, where a handed-in paper goes. */
  resultsHref: string;
  /** `/mpre/exams`, the way out of a sitting. */
  backHref: string;
  /**
   * How a handed-in paper goes to its results. By default a full page load
   * that replaces this page in the history (`window.location.replace`).
   *
   * A full load, not `router.replace`, because a move inside the app keeps
   * the pages this tab already fetched (the exams list among them), and Back
   * from the results could show that list with the paper still "in
   * progress". The other way to prevent that, `revalidatePath` in the Submit
   * action, made Submit about 2.8 s slower locally (median 7.5 s against
   * 4.7 s, 20 runs each, 8 Oct check), because the action's answer then
   * carried a fresh copy of the paper's page. Owner's choice, 8 Oct: keep
   * Submit fast. A prop so a test can see where the runner went.
   */
  openPage?: (href: string) => void;
  /** How long after the last change the draft is posted. A prop so a test
   * does not have to wait two seconds to prove the draft is posted. */
  saveAfterMs?: number;
  /** How long after a failed out-of-time hand-in the one retry goes out. A
   * prop for the same reason `saveAfterMs` is. */
  retryAfterMs?: number;
};

/** The default `openPage`: a full page load, replacing this page in the
 * history. Nothing on this screen asks before the page unloads (no
 * `beforeunload`), so this asks nothing either. */
function leaveFor(href: string): void {
  window.location.replace(href);
}

/** The four letters, in the order the file wrote them. */
function letters(q: ExamQuestion): string[] {
  return Object.keys(q.options);
}

export function ExamRunner({
  course,
  name,
  sessionId,
  startedAt,
  serverNow,
  minutes,
  questions,
  initialDraft,
  onSaveDraft,
  onSubmit,
  resultsHref,
  backHref,
  saveAfterMs = 2000,
  retryAfterMs = 5000,
  openPage = leaveFor,
}: ExamRunnerProps) {
  const [at, setAt] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>(
    () => ({ ...(initialDraft ?? {}) }),
  );
  const [now, setNow] = useState(() => Date.now());
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  // The hand-in was refused because the account is past the day's limit of
  // saved answers (BE-08, December audit). Its own line, not "press Submit
  // again": pressing again before the reset would be told the same.
  const [limited, setLimited] = useState(false);
  // The draft is posted behind the reader's back, so when it stops landing
  // the screen has to say so — quietly, and with the one fact that matters:
  // the paper itself is posted whole, so nothing is lost by carrying on.
  const [draftFailed, setDraftFailed] = useState(false);
  // Whether the strip is folded away behind its summary — a phone, in other
  // words. False on the server and on the first client render, so the markup
  // both of them produce has the map open; the effect below closes it on a
  // narrow screen, and CSS hides the summary on a wide one so there is no way
  // to close it there. `open` is one attribute and a media query is not
  // something an attribute can answer, which is why this is state and not a
  // stylesheet.
  const [compact, setCompact] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  // "Leave the exam" asks first, every time: unlike a practice round, which
  // asks only once something is answered, a sitting's clock runs whether or
  // not anything is, so there is always something to lose by leaving. The
  // same confirm the practice runner uses (B4 in the pre-beta audit), with
  // its focus rules: Stay, the reversible half, takes the focus when the
  // question opens, and the control that opened it gets it back on Stay.
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const stayRef = useRef<HTMLButtonElement>(null);
  const leaveTriggerRef = useRef<HTMLButtonElement>(null);
  // Only a true -> false transition is a close to restore focus from; the
  // effect also runs on mount, where there is nothing to restore it FROM.
  const wasConfirmingLeave = useRef(false);
  useEffect(() => {
    if (confirmingLeave) stayRef.current?.focus();
    else if (wasConfirmingLeave.current) leaveTriggerRef.current?.focus();
    wasConfirmingLeave.current = confirmingLeave;
  }, [confirmingLeave]);

  // The choices as of this render, for the two savers below: a timeout and a
  // key press both fire outside the render that set them, and reading state
  // through a ref is what keeps either from posting a paper one answer old.
  // Brought up to date as each render lands on the page, before the browser
  // can deliver the next key press or timeout (React: no ref is written
  // while a component draws). `mark` also writes it at once.
  const current = useRef(answers);
  useLayoutEffect(() => {
    current.current = answers;
  }, [answers]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One hand-in per sitting, whoever asks for it — the button, the clock, or
  // both at once while the first is still in flight.
  const handedIn = useRef(false);
  // One draft post at a time, and one more queued behind it at most. The
  // whole draft replaces what is on the row, so two posts in flight together
  // are a coin toss over which arrives last — and the one that loses can be
  // the older and smaller of the two, which is a reader's answers going
  // backwards. See `poster` below.
  const posting = useRef(false);
  const queued = useRef(false);
  // The four choice rows, so an arrow can move the focus with the mark the
  // way a radio group does everywhere else, and the group itself, so a press
  // can be asked whether the focus is inside it.
  const rows = useRef<Record<string, HTMLButtonElement | null>>({});
  const choices = useRef<HTMLDivElement | null>(null);
  // The stem, so a cell can hand the reader over to it — see the strip below.
  const stem = useRef<HTMLDivElement | null>(null);
  /**
   * How far this browser's clock is ahead of the server's, taken once.
   *
   * Once, because a value that moved would make the countdown jump. It
   * carries the latency of the page request with it, which makes the clock
   * read very slightly EARLY — the safe direction: a reader is never told
   * they have time they do not have.
   *
   * Taken in the state's first-render function, which React runs once, on
   * the first render, exactly where the ref used to be filled.
   */
  const [skew] = useState(() => {
    const stamped = serverNow ? Date.parse(serverNow) : NaN;
    return Number.isFinite(stamped) ? Date.now() - stamped : 0;
  });

  const total = questions.length;
  const question = questions[at];
  const deadline = useMemo(
    () => Date.parse(startedAt) + minutes * 60_000,
    [minutes, startedAt],
  );
  const left = Math.max(0, Math.round((deadline - (now - skew)) / 1000));
  const answered = useMemo(
    () => questions.filter((q) => answers[q.id]).length,
    [answers, questions],
  );

  /* ── the draft ───────────────────────────────────────────────────────── */

  /**
   * Post the draft as it stands, one at a time.
   *
   * Nothing here is awaited by the caller: a reader mid-question must never
   * wait on the network, and a draft that failed will be posted again by the
   * next change. But the posts themselves are strictly ordered — while one is
   * in flight a second is only NOTED, and when the first lands the noted one
   * goes out carrying whatever the draft says by then. Coalesced rather than
   * queued: the post is always the whole draft, so the one worth sending is
   * the latest and never the three that piled up behind it.
   *
   * Held in a ref and rebuilt every render so it can call itself and still
   * read this render's props, the way `current` holds this render's answers.
   * Rebuilt as each render lands on the page, for the same reason `current`
   * is: nothing calls it while a render is drawing.
   */
  const poster = useRef(() => {});
  useLayoutEffect(() => {
    poster.current = () => {
      if (!onSaveDraft) return;
      if (posting.current) {
        queued.current = true;
        return;
      }
      posting.current = true;
      void onSaveDraft({ course, sessionId, draft: current.current })
        .then((res) => setDraftFailed(res?.ok === false))
        .catch(() => setDraftFailed(true))
        .finally(() => {
          posting.current = false;
          if (!queued.current) return;
          queued.current = false;
          poster.current();
        });
    };
  });

  /** Post now, and drop any post that was waiting on the clock. */
  const save = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    poster.current();
  }, []);

  const saveSoon = useCallback(() => {
    if (!onSaveDraft) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, saveAfterMs);
  }, [onSaveDraft, save, saveAfterMs]);

  // Leaving the exam is a move like any other, so the draft that was waiting
  // on the clock goes out rather than away: the screen unmounts but the page
  // does not, so the post finishes. Then the timeout is dropped, because one
  // firing after the runner is gone would post a draft nobody is writing.
  useEffect(
    () => () => {
      if (!timer.current) return;
      clearTimeout(timer.current);
      timer.current = null;
      poster.current();
    },
    [],
  );

  /* ── moving, and marking ─────────────────────────────────────────────── */

  const goTo = useCallback(
    (i: number) => {
      const next = Math.min(Math.max(i, 0), total - 1);
      if (next === at) return;
      // Every move is a save point: the question just left is the one a closed
      // tab would otherwise cost. Posted here rather than from inside the
      // `setAt` updater — an updater runs during the render, React runs it
      // twice in development, and a server action fired from there both posts
      // the draft twice and updates the router mid-render, which React says
      // out loud in the console.
      save();
      setAt(next);
    },
    [at, save, total],
  );

  const mark = useCallback(
    (letter: string) => {
      if (!question) return;
      // Built from the ref rather than inside a `setAnswers` updater: the ref
      // is always this render's answers, and an updater that writes to a ref
      // is an updater with a side effect in it — which React runs twice in
      // development to say so.
      const next = { ...current.current, [question.id]: letter };
      current.current = next;
      setAnswers(next);
      saveSoon();
    },
    [question, saveSoon],
  );

  /* ── the clock ───────────────────────────────────────────────────────── */

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  /* ── which screen this is ────────────────────────────────────────────── */

  // Watched rather than read once: a phone turned on its side crosses this
  // line, and the summary that opens the strip is hidden above it — so a strip
  // left closed on the way past 640px would be a map with no way back to it.
  useEffect(() => {
    const mq = window.matchMedia?.("(max-width: 640px)");
    if (!mq) return;
    const apply = () => setCompact(mq.matches);
    apply();
    mq.addEventListener?.("change", apply);
    return () => mq.removeEventListener?.("change", apply);
  }, []);

  /* ── handing it in ───────────────────────────────────────────────────── */

  const hand = useCallback(async (): Promise<boolean> => {
    if (handedIn.current || !onSubmit) return false;
    handedIn.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setSending(true);
    setFailed(false);
    setLimited(false);
    let overLimit = false;
    try {
      const res = await onSubmit({
        course,
        sessionId,
        answers: current.current,
      });
      // A replace, not a push: the paper is finished, and a Back that landed
      // on it would show a graded paper with a live Submit button on it. A
      // full load, so the pages this tab holds go with it (see `openPage`).
      // "Submitting..." stays on screen until the results arrive.
      if (res?.ok) {
        openPage(resultsHref);
        return true;
      }
      // The server says this sitting is already in: handed in by an earlier
      // press whose answer never arrived, by another tab, or by this tab
      // before Back brought the paper up again from memory. Pressing Submit
      // again would be told the same thing forever, so the reader goes to
      // what they were after — this sitting's own results, named by the id
      // the page already holds. Nothing new reaches the browser: the reason
      // tag already came back, and the results page checks the id against
      // the row before it reads anything. The same full load as above: the
      // pages this tab holds are just as old.
      if (res?.reason === "submitted" || res?.reason === "closed") {
        openPage(`${resultsHref}?session=${encodeURIComponent(sessionId)}`);
        return true;
      }
      overLimit = res?.reason === DAILY_LIMIT_REASON;
    } catch {
      // Falls through to the line below.
    }
    // The paper is still on screen and still in the draft, so the reader can
    // press Submit again rather than losing the sitting to one bad request.
    handedIn.current = false;
    setSending(false);
    if (overLimit) setLimited(true);
    else setFailed(true);
    return false;
  }, [course, onSubmit, openPage, resultsHref, sessionId]);

  const ask = useCallback(() => {
    if (sending || handedIn.current) return;
    const ok =
      typeof window === "undefined" ||
      window.confirm(`Submit ${answered} of ${total} answered?`);
    if (ok) void hand();
  }, [answered, hand, sending, total]);

  // Out of time: the paper goes in by itself, with nothing to confirm —
  // there is nobody to ask and no time to ask them in.
  //
  // And once more, five seconds later, if the first one did not land. The
  // reader pressing Submit is the reader watching; the clock firing is not,
  // and the failure line this effect would otherwise leave behind could sit
  // on a screen nobody is in front of. A blip on one request is the common
  // case and one retry clears it. ONE, and only from this effect: `left` is
  // pinned at zero once the clock runs out, so nothing re-runs this, and a
  // paper the server is actually refusing must stop asking and say so.
  const autoTried = useRef(false);
  useEffect(() => {
    if (left > 0 || handedIn.current || autoTried.current) return;
    autoTried.current = true;
    let again: ReturnType<typeof setTimeout> | null = null;
    void hand().then((ok) => {
      if (ok) return;
      again = setTimeout(() => void hand(), retryAfterMs);
    });
    return () => {
      if (again) clearTimeout(again);
    };
  }, [hand, left, retryAfterMs]);

  /* ── the keyboard ────────────────────────────────────────────────────── */

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (inField(event.target)) return;
      // `instanceof Node` and not a cast: a press with no element behind it
      // reports `window` as its target, and `contains(window)` throws.
      const target = event.target;
      const inChoices =
        target instanceof Node && !!choices.current?.contains(target);
      const action = examKeyAction(event.key, inChoices);
      if (!action) return;
      event.preventDefault();
      if (action.kind === "move") {
        goTo(at + action.step);
        return;
      }
      const list = question ? letters(question) : [];
      if (action.kind === "step") {
        if (!list.length) return;
        // No mark yet: Down opens at the first choice and Up at the last, so
        // the first arrow press always lands somewhere. The same rule the
        // question player's arrows follow.
        const from = list.indexOf(current.current[question!.id] ?? "");
        const next =
          from === -1
            ? action.step === 1
              ? 0
              : list.length - 1
            : (from + action.step + list.length) % list.length;
        mark(list[next]);
        // The focus travels with the mark, as it does in any radio group.
        rows.current[list[next]]?.focus();
        return;
      }
      const letter = list[action.index];
      if (letter) mark(letter);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, goTo, mark, question]);

  if (!question) return null;

  const chosen = answers[question.id] ?? "";
  // The group's one tab stop, the way a radio group works everywhere else in
  // this app: the row the reader marked, or the first when nothing is marked.
  // Without it all four rows are tab stops and the group is not a group.
  const tabbable = chosen || letters(question)[0] || "";

  return (
    <div className="exam">
      <div className="exam-head">
        {/* P15 in the pre-beta audit: the paper's own name is now the page's
            h1 rather than the first word of a paragraph. It cannot sit
            inside the `.exam-pos` paragraph the way it used to — a heading
            is not valid content for a `<p>`, and a browser would silently
            split the paragraph in two anyway — so it is a sibling in the
            same `.exam-head` flex row instead. Its own class, `exam-name`,
            rather than reusing `.exam-pos`: the position line keeps that
            class and stays the one element it always was, so nothing that
            already reads `.exam-pos` for "N of 60 · time left" has to learn
            there are now two of them. `exam-name`'s own rule in exams.css
            matches `.exam-pos`'s font declarations, so the line still reads
            as one. */}
        <h1 className="exam-name">{name}</h1>
        <p className="exam-pos">
          {at + 1} of {total}
          <span className="qp-sep"> · </span>
          {/* The clock is anchored to the SERVER's moment — `skew` above
              carries this browser's offset out of it — but it still ticks
              here, so the server's first render and the first client one
              disagree by whatever the request took. */}
          <span suppressHydrationWarning>{clock(left)} left</span>
        </p>
        {confirmingLeave ? (
          <span
            className="run-leave-ask exam-leave"
            role="group"
            aria-label="Leave the exam?"
          >
            <span className="run-leave-msg">
              The clock keeps running. Leave anyway?
            </span>
            <Link className="run-leave" href={backHref}>
              Leave
            </Link>
            <button
              type="button"
              className="run-leave"
              ref={stayRef}
              onClick={() => setConfirmingLeave(false)}
            >
              Stay
            </button>
          </span>
        ) : (
          <button
            type="button"
            className="run-leave exam-leave"
            ref={leaveTriggerRef}
            onClick={() => setConfirmingLeave(true)}
          >
            Leave the exam
          </button>
        )}
      </div>

      {/* Before the strip, and before anything else that can be tabbed to:
          sixty cells is sixty presses between the head and the paper. */}
      <a className="exam-skip" href="#exam-stem">
        Skip to the question
      </a>

      <details
        className="exam-jump"
        open={!compact || jumpOpen}
        onToggle={(event) => setJumpOpen(event.currentTarget.open)}
      >
        <summary>
          <span>
            Jump <span className="qp-sep">·</span> {answered} of {total}
          </span>
        </summary>
        <div className="exam-strip" role="group" aria-label="Jump to a question">
          {questions.map((q, i) => (
            <button
              key={q.id}
              type="button"
              className={[
                "exam-cell",
                answers[q.id] ? "exam-cell-done" : "",
                i === at ? "exam-cell-now" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-label={`Question ${q.n}, ${answers[q.id] ? "answered" : "not answered"}`}
              aria-current={i === at ? "true" : undefined}
              onClick={() => {
                goTo(i);
                // The map folds itself away once it has been used: the reader
                // asked for a question, so the question is what they get. And
                // the focus goes with them — folded, the cell they pressed is
                // no longer on the screen, and a focus left on a hidden button
                // falls back to the body, which is the top of the document for
                // anyone reading by keyboard or screen reader. Where the skip
                // link goes is where this goes.
                setJumpOpen(false);
                // ...on a phone. On a wide screen the strip does not fold —
                // CSS keeps it open — so the cell the reader pressed is still
                // under their finger, and moving focus off it would take away
                // the arrow keys they were using to walk the strip.
                if (compact) stem.current?.focus();
              }}
            >
              {/* `q.n` and not `i + 1`: where a question sits in the paper is
                  the server's number, worked out once in `stripForExam`, and
                  two places deriving it separately is two places to
                  disagree. */}
              <span aria-hidden="true">{q.n}</span>
            </button>
          ))}
        </div>
      </details>

      {/* No label over the stem. The head and the strip both say which
          question this is, and a fact printed twice on one screen is a fact
          the reader has to check against itself — the same reason the
          practice runner drops the card's own position inside a run. There is
          no rule cite to put there instead: an exam question's rule is a hint,
          and hints are what this screen is for the absence of. */}
      <div className="exam-card">
        {/* Focusable only as the skip link's destination — a reader who lands
            here should be reading, and the next tab press should be the
            choices. */}
        <div
          className="qp-stem exam-stem"
          id="exam-stem"
          tabIndex={-1}
          ref={stem}
        >
          <Markdown md={question.stem} />
        </div>

        <KeyHint count={letters(question).length} />
        <div
          className="qp-choices"
          role="radiogroup"
          aria-label="Choices"
          aria-orientation="vertical"
          ref={choices}
        >
          {letters(question).map((letter) => (
            <button
              key={letter}
              type="button"
              role="radio"
              aria-checked={chosen === letter}
              tabIndex={tabbable === letter ? 0 : -1}
              ref={(el) => {
                rows.current[letter] = el;
              }}
              className={
                chosen === letter ? "qp-row qp-row-picked" : "qp-row"
              }
              onClick={() => mark(letter)}
            >
              <span className="qp-ltr">{letter}</span>
              <span className="qp-txt">
                <InlineMarkdown md={question.options[letter] ?? ""} />
              </span>
            </button>
          ))}
        </div>

        <div className="exam-bar">
          <button
            type="button"
            className="exam-move"
            disabled={at === 0}
            onClick={() => goTo(at - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            className="exam-move"
            disabled={at >= total - 1}
            onClick={() => goTo(at + 1)}
          >
            Next
          </button>
          <span className="qp-hint exam-hint">
            1 to 4 to mark <span className="qp-sep">·</span> N and P to move
          </span>
          <button
            type="button"
            className="exam-submit"
            disabled={sending}
            onClick={ask}
          >
            {sending ? "Submitting…" : "Submit"}
          </button>
        </div>

        <div aria-live="polite" className="qp-live">
          {failed && (
            <p className="qp-note qp-note-quiet">
              Could not hand the paper in. Your answers are saved. Press
              Submit again.
            </p>
          )}
          {limited && (
            <p className="qp-note qp-note-quiet">
              {DAILY_LIMIT_MESSAGE} The paper was not handed in. What you
              marked is kept, and you can hand it in after the reset.
            </p>
          )}
          {!failed && !limited && draftFailed && (
            <p className="qp-note qp-note-quiet">
              Answers not saved yet. They will be when you submit.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
