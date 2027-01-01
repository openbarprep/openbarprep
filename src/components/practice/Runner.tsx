"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Question } from "@/lib/content/questions";
import { ordinalWord } from "@/lib/ordinal";
import { QuestionPlayer, type Answered, type AnswerResult } from "./QuestionPlayer";
import { Rail, type RunRail } from "./RunRail";
import { RunEnd } from "./RunEnd";
import { useInBrowser } from "./use-in-browser";
import { t } from "@/lib/messages";
import { keptRun, rememberVisitorAnswer, visitorAnswersFor, type KeptRun } from "@/lib/visitor-answers";
import { DAILY_LIMIT_REASON } from "@/lib/study/daily-cap";

// The rail and the end screen are each a whole screen's worth of markup with
// none of the run's state in them, so they live in their own files. Re-exported
// here because they were exported from this one first, and a move is not a
// reason to make every caller edit an import.
export { RunEnd } from "./RunEnd";
export type { RunRail } from "./RunRail";

/**
 * A run of questions: a bank round or a mixed set.
 *
 * The card itself is the same `QuestionPlayer` the end of a section uses — a
 * run is not a different question, only a different frame around it. What the
 * Runner adds is what makes a run a screen rather than a card floating in a
 * column:
 *
 * - a head that says where the reader is and how they are doing, in one mono
 *   line ("4 of 61 · 3 correct"), with the way out beside it;
 * - a hairline bar under that head which fills as the run is answered, so the
 *   length of the thing is visible without counting;
 * - a rail carrying the run's name, where it fits in the study plan, the keys, and
 *   the misses so far. On a wide screen it sticks beside the card; below
 *   1180px it is the block at the top of the screen that names the run.
 *
 * Because the rail and the head carry the name and the position, the card's
 * own label inside a run is the rule cite alone — each fact is on the screen
 * once.
 *
 * Recording is a prop, never an import: the page passes the server action in
 * when there is an account, and a visitor's run is simply the same component
 * with nothing to pass. Nothing about the questions, the marking or the
 * explanations depends on it.
 */

/** What a recording action answers. Written loosely on purpose — the Runner
 * cares about three bits (did it save, does it need an account, was the day's
 * limit reached) and nothing else, so the action's exact shape can change
 * without touching this file. */
export type RecordResult = {
  ok?: boolean;
  correct?: boolean;
  needsAccount?: boolean;
  reason?: string;
};

/** The recording action, as the Runner needs to call it. */
export type RecordFn = (input: {
  course: string;
  questionId: string;
  chosen: string;
  mode: "round" | "mixed";
  sessionId?: string | null;
}) => Promise<RecordResult>;

/** What a run scored itself, posted when its last question is answered. */
export type RunScore = { answered: number; correct: number; total: number };

/** The action that closes a run and keeps its score. */
export type FinishFn = (input: {
  course: string;
  sessionId: string;
  score: RunScore;
}) => Promise<{ ok?: boolean }>;

/** The action that opens a second run of the same round or set. */
export type RestartFn = (input: {
  course: string;
  kind: "round" | "mixed";
  ref: string;
}) => Promise<{ ok?: boolean; id?: string; reason?: string }>;

export type RunnerProps = {
  course: string;
  mode: "round" | "mixed";
  /** The heading of the end screen: `Round 1`, `Conflicts of interest`. */
  name: string;
  /** The rail's three lines. */
  rail: RunRail;
  questions: Question[];
  signedIn: boolean;
  /** The open session these answers file under, when there is an account. */
  sessionId?: string | null;
  /** What this run is called in the database: `3`, `subject-5`. Needed to
   * open a second one, so "Start again" is a run on file rather than a
   * screen that merely looks cleared. */
  runRef?: string;
  /** How many times this reader has finished this run before. One means the
   * run in front of them is their second pass. */
  passes?: number;
  /** Where this run had got to, from the session's saved answers. */
  startAt?: number;
  /** Answers already on file, so a reload does not hide what was learnt. */
  initialAnswers?: Record<string, Answered>;
  onRecord?: RecordFn;
  onFinish?: FinishFn;
  onRestart?: RestartFn;
  /** `/mpre/practice` and `/mpre/practice/misses`, built by the page. */
  backHref: string;
  missesHref: string;
};

/**
 * The leave-confirm's own sentence — B4 in the pre-beta audit, refined.
 *
 * Pulled out as its own function so the three cases can be pinned by a plain
 * unit test rather than only through a click sequence: a visitor is told
 * what this browser kept (see `kept` and `again` below); a signed-in reader mid-round or mid-set is told their
 * answers are saved and the sitting can be picked back up; a signed-in
 * reader mid-DRILL is told only the first half — `drill` is true only when
 * `onAnswer` above is filing with `run: null` (see its own comment), so
 * there is no session on file to promise a return to. The current UI never
 * actually reaches signed-in-and-drilling (`RunEnd` only wires its drill
 * button for a visitor; a signed-in reader's equivalent is the misses
 * queue, a different screen entirely), but the sentence is correct for the
 * data either way, and correct is cheaper to keep here than to re-derive if
 * that ever changes.
 *
 * `lastSaved` is whether the last answer's save worked (F3-17 in the October
 * audit). The sentence used to say "Your answers are saved" even when the
 * screen had just said a save failed, or the session had run out.
 *
 * `kept` is, for a visitor, how many of this sitting's answers this browser
 * kept (F3-08): all of them, some, or none. Kept answers bring them back to
 * their place (W8 in the December audit), so the sentence promises what a
 * signed-in reader's does. `again` is a run begun again, or a drill of its
 * misses: only the first answer to a question is kept, so this try is lost by
 * leaving, and that is what is said. When the browser keeps nothing (site data blocked), the
 * answers really are not saved, and the sentence says so. Not known means
 * none, so the sentence never promises more than happened.
 */
export function leaveMessage({
  signedIn,
  drill,
  leaveNoun,
  lastSaved = true,
  kept = "none",
  again = drill,
}: {
  signedIn: boolean;
  drill: boolean;
  leaveNoun: string;
  /** False when the last answer did not save. True, or not known yet, else. */
  lastSaved?: boolean;
  /** A visitor's answers this sitting that this browser kept. */
  kept?: "all" | "some" | "none";
  /** Not the first time through these questions. */
  again?: boolean;
}): string {
  if (!signedIn) {
    if (kept === "all")
      return again ? t("run.leaveAgain") : t("run.leaveKept").replace("{noun}", leaveNoun);
    if (kept === "some") return "Leave? Some of your answers in this sitting are not saved.";
    return "Leave? Your answers in this sitting are not saved.";
  }
  if (!lastSaved) return "Leave? Your last answer was not saved.";
  if (drill) return "Your answers are saved.";
  return `Your answers are saved; you can pick this ${leaveNoun} up later.`;
}

/**
 * `9 of 12 correct` — the tally of what the reader has answered so far.
 *
 * Counted over the run's own questions rather than over every answer handed
 * in: an answer to a question this run does not carry is somebody else's
 * business, and counting it would put a score on the head that the bar
 * underneath disagrees with.
 */
function tally(answers: Record<string, Answered>, questions: Question[]) {
  let answered = 0;
  let correct = 0;
  for (const q of questions) {
    const a = answers[q.id];
    if (!a) continue;
    answered++;
    if (a.correct) correct++;
  }
  return { answered, correct };
}

/**
 * The hairline that fills as the run is answered.
 *
 * A mark, not text, so it takes `--sig`. It is the only thing on the screen
 * that says how long the run is without the reader counting, which is why it
 * runs the full width of the card rather than sitting in a corner.
 */
function Progress({ answered, total }: { answered: number; total: number }) {
  const pct = total > 0 ? Math.min(100, (answered / total) * 100) : 0;
  return (
    <div
      className="run-prog"
      role="progressbar"
      aria-label="Questions answered"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={answered}
      aria-valuetext={`${answered} of ${total} answered`}
    >
      <span className="run-prog-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

/**
 * The run, opened where this browser's kept answers leave it (W8 in the
 * December audit).
 *
 * For a visitor only, and only in the browser: the server's page is the same
 * for every visitor, and so is the first render over it. The kept answers are
 * read once, straight after, and not again while the run is on screen: the
 * answers given in it are written to the same store, and reading those back
 * would start the run over under the reader. With nothing kept, or storage
 * blocked, the run stays as the page sent it.
 */
export function Runner(props: RunnerProps) {
  const { course, questions, signedIn } = props;
  const inBrowser = useInBrowser();
  // Undefined until it has been read.
  const [kept, setKept] = useState<KeptRun | null | undefined>(undefined);
  if (inBrowser && kept === undefined)
    setKept(signedIn ? null : keptRun(visitorAnswersFor(course), questions));
  if (signedIn || !kept) return <Run key="run" {...props} />;
  return (
    <Run
      key="kept"
      {...props}
      startAt={kept.next}
      initialAnswers={kept.answers}
      keptBefore={kept.answered}
    />
  );
}

function Run({
  course,
  mode,
  name,
  rail,
  questions,
  signedIn,
  sessionId,
  runRef,
  passes = 0,
  startAt = 0,
  initialAnswers,
  onRecord,
  onFinish,
  onRestart,
  backHref,
  missesHref,
  keptBefore = 0,
}: RunnerProps & {
  /** For a visitor: how many of these questions this browser held an answer
   * to when the run opened. */
  keptBefore?: number;
}) {
  const [answers, setAnswers] = useState<Record<string, Answered>>(
    () => ({ ...(initialAnswers ?? {}) }),
  );
  // A run whose every question is already answered opens on its end screen.
  // The page hands that down as a `startAt` past the last question (the
  // session's position is the count of its saved answers), and walking a
  // reader back through sixty-one questions they have finished to reach the
  // score is not a way to show them the score.
  const opensDone = questions.length > 0 && startAt >= questions.length;
  const [done, setDone] = useState(opensDone);
  // A second pass over what this run got wrong, for a reader with no account
  // and so no misses queue to send them to. Null until they ask for it.
  const [drill, setDrill] = useState<Question[] | null>(null);
  // Where the card is. The head prints the position now, so the Runner has to
  // know it; the player owns it and reports it as it moves, which keeps one
  // copy of the fact rather than two that can drift.
  const [at, setAt] = useState(startAt);
  // The run these answers are filed under. State, not the prop, because
  // "Start again" opens a new one and the answers after it belong to that.
  const [runId, setRunId] = useState<string | null>(sessionId ?? null);
  // How many times this reader has been through: what the server counted,
  // plus every run this screen has seen end. The run in front of them is the
  // one after these, which is what the pass label says. A run that arrives
  // with every question already answered is one of them — the server has not
  // counted it, because its own run is still open.
  const [pass, setPass] = useState(passes + (opensDone ? 1 : 0));
  // Bumped by "Start again", and nothing else. It is what remounts the card,
  // so a restarted run opens on the first question with nothing marked
  // rather than on whatever the last one left behind.
  const [restarts, setRestarts] = useState(0);
  // Whether the last answer's save worked, for the leave sentence (F3-17).
  // True until an answer says otherwise: nothing has failed yet.
  const [lastSaved, setLastSaved] = useState(true);
  // For a visitor: how many of this sitting's answers this browser kept, and
  // how many it would not (F3-08), for the leave sentence.
  const [visitorKept, setVisitorKept] = useState({ kept: 0, lost: 0 });
  const kept: "all" | "some" | "none" =
    visitorKept.lost === 0 ? "all" : visitorKept.kept === 0 ? "none" : "some";
  // Asked only once something has actually been answered THIS sitting — a
  // reader who has not touched a question yet has nothing to lose by
  // leaving, and asking them anyway would be a dialog in the way of nothing.
  // B4 in the pre-beta audit: leaving used to discard a bank round's answers
  // with no warning at all, five in and re-entry starting back at 1.
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  // Where focus goes when the confirm opens (Stay, the reversible half of
  // the pair) and where it comes back to when it closes (the control that
  // opened it) — a reader on the keyboard or a screen reader otherwise lands
  // on the body with no announcement of what just appeared.
  const stayRef = useRef<HTMLButtonElement>(null);
  const leaveTriggerRef = useRef<HTMLButtonElement>(null);
  const positionRef = useRef<HTMLParagraphElement>(null);
  // Only a true -> false transition is a close to restore focus from; the
  // effect also runs on mount, where `confirmingLeave` is already false and
  // there is nothing to restore focus FROM.
  const wasConfirmingLeave = useRef(false);
  useEffect(() => {
    if (confirmingLeave) stayRef.current?.focus();
    else if (wasConfirmingLeave.current) leaveTriggerRef.current?.focus();
    wasConfirmingLeave.current = confirmingLeave;
  }, [confirmingLeave]);

  const live = drill ?? questions;
  const { answered, correct } = useMemo(() => tally(answers, live), [answers, live]);
  const missed = answered - correct;
  /** What the run in front of the reader is: `second pass`, `third pass`. */
  const passNow = `${ordinalWord(pass + 1)} pass`;
  /** What they have just been through, on the end screen, where `pass`
   * already counts it. */
  const passDone = `${ordinalWord(pass)} pass`;
  /** The noun the leave-confirm dialog names: a round is left, a mixed set
   * is left. */
  const leaveNoun = mode === "round" ? "round" : "set";
  /** The run begun again, or a drill of its misses: a visitor's browser keeps
   * first answers only, so nothing of this try outlives the page. */
  const again = drill !== null || restarts > 0;

  // F3-09 in the October audit: a visitor's round in progress used to be lost
  // without a word to the tab bar, a link elsewhere on the page, a reload or
  // closing the tab. While leaving would lose something and the end screen is
  // not up, closing or reloading the tab gets the browser's own "Leave site?"
  // prompt, and a link to another page asks the same question the round's own
  // Leave asks. That Leave (marked `data-run-leave`) is left alone, so it is
  // never asked twice. Nothing is asked when nothing would be lost: a
  // signed-in reader's answers are saved as they go, and a visitor's first
  // time through is kept in this browser and picked up from there (W8).
  const guard =
    !signedIn && answered > 0 && !done && (again || visitorKept.lost > 0);
  useEffect(() => {
    if (!guard) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Older browsers ask only when this is set.
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.hasAttribute("data-run-leave")) return;
      if (a.target === "_blank" || a.hasAttribute("download")) return;
      const to = new URL(a.href, window.location.href);
      // A link to a place on this same page leaves nothing.
      if (to.origin === window.location.origin && to.pathname === window.location.pathname)
        return;
      const message = leaveMessage({ signedIn: false, drill: false, leaveNoun, kept, again });
      if (!window.confirm(message)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    // Capture, so this runs before the link's own client-side navigation.
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [again, guard, leaveNoun, kept]);

  const onAnswer = useCallback(
    async (
      question: Question,
      chosen: string,
      right: boolean,
      playerRun?: string,
    ): Promise<AnswerResult> => {
      // The score is the run's own, kept here whether or not anything is
      // saved: a visitor still gets an end screen. The state takes the
      // functional form — one answer is one entry, whatever else has landed
      // since — and `next` is the same map, for the tally below.
      const given = { chosen, correct: right };
      const next = { ...answers, [question.id]: given };
      setAnswers((prev) => ({ ...prev, [question.id]: given }));
      // The last question of the run, answered.
      const score = tally(next, live);
      const ran = score.answered >= live.length;
      // A visitor's answer is kept in this browser, so the account the
      // player's own line offers can take it over later (F3-08). Nothing is
      // asked of the server. A drill is a set of questions drawn from the
      // run, which is what `mixed` means everywhere else.
      if (!signedIn) {
        const keptHere = rememberVisitorAnswer({
          course,
          questionId: question.id,
          chosen,
          mode: drill ? "mixed" : mode,
        });
        setVisitorKept((n) =>
          keptHere ? { ...n, kept: n.kept + 1 } : { ...n, lost: n.lost + 1 },
        );
        return { needsAccount: true };
      }
      if (!onRecord) return { needsAccount: true };
      const run = drill ? null : (playerRun ?? runId);
      let result: RecordResult;
      try {
        result = await onRecord({
          course,
          questionId: question.id,
          chosen,
          // A second pass is not the round: it is a set of questions drawn from
          // it, which is what `mixed` means everywhere else in this app.
          mode: drill ? "mixed" : mode,
          // The player hands the run back as it was given it; the state is the
          // fallback for a caller that does not pass one through. A second pass
          // belongs to no run.
          sessionId: run,
        });
      } catch (e) {
        setLastSaved(false);
        throw e;
      }
      setLastSaved(result?.ok === true);
      // Close the run once its last answer is in, and not before: the score
      // kept with it is the one the end screen is about to print. A drill has
      // no run to close, and a failed close is not the reader's problem —
      // their answers are saved either way.
      if (ran && run && onFinish)
        await onFinish({ course, sessionId: run, score: { ...score, total: live.length } });
      if (result?.needsAccount) return { needsAccount: true };
      if (result?.reason === DAILY_LIMIT_REASON) return { dailyLimit: true };
      return { ok: result?.ok === true };
    },
    [answers, course, drill, live, mode, onFinish, onRecord, runId, signedIn],
  );

  /** Start the second pass: this run's wrong answers, in the run's order,
   * with the score reset so the pass is scored as itself. */
  const startDrill = useCallback(() => {
    const wrong = live.filter((q) => answers[q.id] && !answers[q.id].correct);
    if (!wrong.length) return;
    setAnswers({});
    setDone(false);
    setAt(0);
    setDrill(wrong);
  }, [answers, live]);

  /**
   * Run the whole thing again.
   *
   * With an account this opens a second run on file, and the answers from
   * here go to that one — the finished run keeps its score, which is what the
   * hub prints. A visitor has no run to open, so it is simply the same
   * questions again with the score cleared; the first answers this browser
   * kept stay as they are, for the account they may be added to. If the server cannot open one,
   * the questions still run and the answers are still saved, only not under
   * a run: a control that does nothing at all would be the worse answer.
   */
  // "Start again" and the drill take away the button that was pressed, and the
  // focus with it, which would drop a keyboard or screen-reader user at the top
  // of the page. It goes to "1 of 61" instead: read out, and right before the
  // question. `preventScroll`, because the page is already in place.
  useEffect(() => {
    if (restarts > 0 || drill) positionRef.current?.focus({ preventScroll: true });
  }, [restarts, drill]);

  const restart = useCallback(async () => {
    let opened: string | null = null;
    // A run already open with nothing answered in it is the run this control
    // was going to open, so the server writes no second row and says so. That
    // is not a failure: the id this screen is already filing under is the
    // right one, and only what is on the screen needs clearing.
    let keepRun = false;
    if (signedIn && onRestart && runRef) {
      const result = await onRestart({ course, kind: mode, ref: runRef });
      if (result?.ok && result.id) opened = result.id;
      else if (result?.reason === "open") keepRun = true;
    }
    if (!keepRun) setRunId(opened);
    setAnswers({});
    setDrill(null);
    setDone(false);
    setAt(0);
    setRestarts((n) => n + 1);
  }, [course, mode, onRestart, runRef, signedIn]);

  if (done) {
    return (
      <RunEnd
        name={drill ? `${name} · ${passDone}` : name}
        correct={correct}
        answered={answered}
        total={live.length}
        // The run itself, in its own order: one mark per question, and a
        // question with no answer on it gets none. Built here because this is
        // where the answers are; the end screen only draws them.
        marks={live.map((q) => {
          const a = answers[q.id];
          return a ? (a.correct ? "right" : "wrong") : null;
        })}
        signedIn={signedIn}
        backHref={backHref}
        missesHref={missesHref}
        onDrill={startDrill}
        onRestart={restart}
      />
    );
  }

  return (
    <div className="run">
      <Rail
        // A drill is not the round: it is the questions the round got wrong,
        // so the rail says that rather than going on naming a chapter to read
        // first for a run the reader has already been through. A round begun
        // again says which pass it is, so a screen that opens with nothing
        // marked on a round the reader knows they have done is explained.
        rail={
          drill
            ? {
                kicker: `${rail.kicker} · ${passNow}`,
                name: rail.name,
                note: `the ${drill.length} you missed`,
              }
            : pass > 0
              ? { ...rail, kicker: `${rail.kicker} · ${passNow}` }
              : rail
        }
        signedIn={signedIn}
        missed={missed}
      />
      <div className="run-main">
        <div className="run-head">
          <p className="run-pos" ref={positionRef} tabIndex={-1}>
            {Math.min(at + 1, live.length)} of {live.length}
            {answered > 0 && (
              <>
                <span className="qp-sep"> · </span>
                {correct} correct
              </>
            )}
          </p>
          {answered > 0 && confirmingLeave ? (
            <span
              className="run-leave-ask"
              role="group"
              aria-label={`Leave the ${leaveNoun}?`}
            >
              <span className="run-leave-msg">
                {leaveMessage({ signedIn, drill: drill !== null, leaveNoun, lastSaved, kept, again })}
              </span>
              <Link className="run-leave" href={backHref} data-run-leave="">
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
          ) : answered > 0 ? (
            <button
              type="button"
              className="run-leave"
              ref={leaveTriggerRef}
              onClick={() => setConfirmingLeave(true)}
            >
              {mode === "round" ? "Leave the round" : "Leave the set"}
            </button>
          ) : (
            <Link className="run-leave" href={backHref}>
              {mode === "round" ? "Leave the round" : "Leave the set"}
            </Link>
          )}
        </div>
        <Progress answered={answered} total={live.length} />
        {/* Why a visitor's run opens where it does. Gone with the card it
            opened on, so nothing moves under a reader part way through one. */}
        {keptBefore > 0 && !again && at === startAt && (
          <p className="run-kept">
            <span role="status">
              {t(startAt > 0 ? "run.keptFrom" : "run.kept")
                .replace("{n}", String(keptBefore))
                .replace("{at}", String(startAt + 1))}
            </span>
            <button type="button" className="run-kept-again tap" onClick={restart}>
              {t("run.startAgain")}
            </button>
          </p>
        )}
        <QuestionPlayer
          // A drill and a run begun again are each a new card stack: the key
          // is what throws the old one away, rather than trusting a player
          // holding an answered question to be talked back to the top of a
          // list it has already been down.
          key={drill ? `drill-${restarts}` : `run-${restarts}`}
          questions={live}
          mode={drill ? "mixed" : mode}
          signedIn={signedIn}
          initialAnswers={drill || restarts > 0 ? undefined : initialAnswers}
          onAnswer={onAnswer}
          sessionId={drill ? undefined : (runId ?? undefined)}
          startAt={drill || restarts > 0 ? 0 : startAt}
          showPosition={false}
          onMove={setAt}
          onDone={() => {
            // The run is over, so this screen has seen the reader through it:
            // what comes next — a drill, or the round begun again — is the
            // pass after this one. Counted here rather than on the last
            // answer, so the rail does not rename itself under a reader who
            // is still reading that question's explanation.
            setPass((n) => n + 1);
            setDone(true);
          }}
        />
      </div>
    </div>
  );
}
