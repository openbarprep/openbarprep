"use client";

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { type PlanChoice } from "./choices";
import { longestFitting, planFits } from "@/lib/study/plan-fit";
import { type EnrollmentFormState } from "./form-state";
import { KeyHint } from "@/components/ui/KeyHint";

/**
 * The exam date and the plan, in one form, on two screens.
 *
 * Onboarding and Settings are the same two questions — a reader changing
 * their plan is answering the question they answered on the first day — so
 * they are one component with two labels on the button, rather than two forms
 * that drift apart.
 *
 * The form posts a `FormData` to a real server action, so the date and the
 * plan reach the server whether or not this file has finished loading. What
 * the client adds on top is small and all of it optional: the `min` on the
 * date field, the reader's time zone, and the number keys.
 *
 * `tz` is UTC in the server's markup and the browser's own zone once the page
 * has hydrated (React's `useSyncExternalStore`, with the server's answer for
 * the first render). The server treats an unknown zone as UTC anyway, so the
 * worst a post before that can cost a reader is a few hours at a midnight,
 * never a refused save.
 *
 * Once there is an exam date, a plan that would end on or after it is greyed
 * out and cannot be chosen, with a line saying why (F3-12 in the October
 * audit), and if the plan picked does not fit (or none is picked yet) the
 * longest plan that does is picked for the reader. A plan starts today,
 * except the reader's own current plan, which keeps its start (`planStart`):
 * that is what saving it would do. The server makes the same check
 * (`planFits`), so the greying is a courtesy, not the lock.
 *
 * An empty date field shows nothing in Safari (F3-12, seen 7 Oct). The case
 * guarded against: Safari draws today's date, greyed, in an empty date field,
 * which reads as a date already chosen (a guess, not yet seen in Safari).
 * `data-empty` marks a field that is truly empty: no value AND no half-typed
 * date. A half-typed date (only the month, say) has no value yet but the
 * browser holds it as `badInput`, and it must stay on screen, so it is not
 * marked. The stylesheet (`plan.css`) hides only a marked field the reader
 * is not in, and only in WebKit browsers; others keep their own format hint.
 */
/** The zone and the day never announce a change: there is nothing to watch. */
function noChanges(): () => void {
  return () => {};
}

/** The reader's own zone, read off the browser (the server has none). */
function browserZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function serverZone(): string {
  return "UTC";
}

/**
 * The reader's own today. `en-CA` is the locale whose short date is already
 * `YYYY-MM-DD`, which is the only format a date input will take.
 */
function browserToday(): string | undefined {
  return new Date().toLocaleDateString("en-CA");
}

/** None on the server, so its markup greys nothing out. */
function serverToday(): string | undefined {
  return undefined;
}

export function EnrollmentForm({
  course,
  plans,
  examDate,
  plan,
  submit,
  action,
  next,
  note,
  planStart = null,
}: {
  course: string;
  plans: PlanChoice[];
  /** What is on file, or null for a reader who has not chosen yet. */
  examDate: string | null;
  plan: string | null;
  /** The word on the button: "Start the plan", or "Save". */
  submit: string;
  action: (
    state: EnrollmentFormState,
    fd: FormData,
  ) => Promise<EnrollmentFormState>;
  /** Where a saved form lands. Empty on Settings, which stays put. */
  next?: string;
  /** The line under the plans, where one is owed. */
  note?: string;
  /** The day the reader's current plan started, so it is counted from there. */
  planStart?: string | null;
}) {
  const [state, submitForm, pending] = useActionState(action, {});
  const [chosen, setChosen] = useState(plan ?? "");
  // The reader's own zone and their own today, both read off the browser
  // because the server has neither: UTC and nothing in the server's markup
  // and while the page hydrates, the browser's own straight after. Whatever
  // comes back is checked again on the server; `min` only stops the date
  // picker offering yesterday.
  const tz = useSyncExternalStore(noChanges, browserZone, serverZone);
  const min = useSyncExternalStore(noChanges, browserToday, serverToday);
  // The date in the field as the reader has it now. It starts as the date
  // on file; the client catches up with the field as soon as it runs.
  const [exam, setExam] = useState(examDate ?? "");
  // Whether the date field is truly empty (see the note above the component).
  const [blank, setBlank] = useState(!examDate);
  const form = useRef<HTMLFormElement>(null);

  /** Catch up with the date field as the browser holds it. */
  const readDate = (field: HTMLInputElement) => {
    setExam(field.value);
    setBlank(field.value === "" && !field.validity.badInput);
  };

  /** Whether a plan ends before the exam, counted from the day it would start. */
  const fits = (choice: PlanChoice) =>
    !min ||
    planFits(
      choice.days ?? 0,
      choice.id === plan && planStart ? planStart : min,
      exam || null,
    );

  /** The radio for a plan id, once the form is on the page. */
  const radio = (id: string) =>
    form.current?.querySelector<HTMLInputElement>(
      `input[name="plan"][value="${id}"]`,
    ) ?? null;

  // The radios are uncontrolled on purpose. A reader who picks a plan in the
  // moment before this file has loaded has really picked it — the browser
  // marked the radio, and the form would post it — and a controlled group
  // would quietly unpick it on hydration, which is the one thing worse than
  // a slow page. So the DOM keeps the answer and this only catches up with
  // it, once, to draw the row the reader is on.
  useEffect(() => {
    const already = form.current?.querySelector<HTMLInputElement>(
      'input[name="plan"]:checked',
    );
    if (already) setChosen(already.value);
  }, []);

  // The field as it really is once this file runs: a date typed before the
  // page's JavaScript arrived is the reader's, and the greying follows it.
  useEffect(() => {
    const field = form.current?.querySelector<HTMLInputElement>('input[name="examDate"]');
    if (field) readDate(field);
  }, []);

  // Once there is a date (typed, or on file), a picked plan that no longer
  // fits, or no pick at all, becomes the longest plan that does fit. A pick
  // that still fits is the reader's and is left alone.
  useEffect(() => {
    if (!min || !exam) return;
    const picked = plans.find((c) => c.id === chosen);
    if (picked && fits(picked)) return;
    const best = longestFitting(
      plans.map((c) => ({ ...c, days: c.days ?? 0 })),
      fits,
    );
    if (!best) return;
    const r = radio(best.id);
    if (r) r.checked = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the radios are uncontrolled on purpose (see above), so the pick is made on the page's own radio, which only an effect can reach, and the row drawn catches up with it
    setChosen(best.id);
    // `fits` and `radio` are rebuilt every render from the values listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exam, min, plans, chosen]);

  // 1 to 4 picks a plan, the way 1 to 4 picks a choice on the question card.
  // A digit typed into a field is a digit, not a shortcut — the date field is
  // typed into — so anything but a radio keeps its own keystrokes.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable) return;
      if (tag === "INPUT" && (el as HTMLInputElement).type !== "radio") return;
      const n = Number(e.key);
      if (!Number.isInteger(n) || n < 1 || n > plans.length) return;
      const pick = radio(plans[n - 1].id);
      if (!pick || pick.disabled) return;
      e.preventDefault();
      pick.checked = true;
      setChosen(pick.value);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [plans]);

  return (
    // Labelled for the same reason the name form is: on Settings the two sit
    // one under the other and each has a button reading "Save", and without a
    // name on each form a screen reader's list of them is two identical words.
    // It reads on Start too, where this form is the whole screen.
    //
    // Not "Exam date and plan", which is the section's own heading: an
    // accessible name is matched by substring, and a form named after one of
    // its own fields is a second thing answering to "Exam date".
    <form
      ref={form}
      action={submitForm}
      className="planform"
      aria-label="Your exam and plan"
    >
      <input type="hidden" name="course" value={course} />
      <input type="hidden" name="tz" value={tz} />
      {next && <input type="hidden" name="next" value={next} />}

      <Field
        id="examDate"
        label="Exam date"
        type="date"
        min={min}
        defaultValue={examDate ?? ""}
        data-empty={blank ? "true" : undefined}
        // A half-typed date changes no value, so no change event says so;
        // leaving the field is when it is read again.
        onChange={(e) => readDate(e.currentTarget)}
        onBlur={(e) => readDate(e.currentTarget)}
      />
      <p className="plandate-note">Leave it empty if you have not booked the exam yet.</p>

      <fieldset className="planset">
        <legend className="planq">How much time do you have?</legend>
        <KeyHint count={plans.length} />
        <div className="planrows">
          {plans.map((choice, i) => {
            const off = !fits(choice);
            return (
            <label
              key={choice.id}
              className={
                off
                  ? "planrow planrow-off"
                  : chosen === choice.id
                    ? "planrow planrow-on"
                    : "planrow"
              }
            >
              <input
                type="radio"
                name="plan"
                value={choice.id}
                className="planradio"
                required
                disabled={off}
                aria-describedby={off ? `planwhy-${choice.id}` : undefined}
                defaultChecked={plan === choice.id}
                onChange={(e) => setChosen(e.currentTarget.value)}
              />
              {/* The key that picks this row, printed where the question
                  card prints its letters: the hint is the row itself. */}
              <span aria-hidden="true" className="plankey">
                {i + 1}
              </span>
              <span className="planname">{choice.name}</span>{" "}
              <span aria-hidden="true" className="plansep">
                ·
              </span>{" "}
              <span className="planline">{choice.line}</span>
              <span aria-hidden="true" className="planmk">
                ✓
              </span>
              {off && (
                <span id={`planwhy-${choice.id}`} className="planwhy">
                  The {choice.name} plan ends after your exam.
                </span>
              )}
            </label>
            );
          })}
        </div>
      </fieldset>

      {note && <p className="plannote">{note}</p>}

      {state.error && (
        <p role="alert" className="font-mono text-12 text-sig-deep">
          {state.error}
        </p>
      )}

      <div className="planact">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : submit}
        </Button>
        {state.saved && !state.error && (
          <p role="status" className="plansaved">
            Saved.
          </p>
        )}
      </div>
    </form>
  );
}
