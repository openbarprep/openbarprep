import { Markdown } from "@/lib/content/markdown";
import type { Question } from "@/lib/content/questions";
import { explanationOrder } from "./answer";

/**
 * Where a reader reports a wrong answer or a broken question: the course's
 * own contact (`contact:` in `courses/mpre/manifest.yaml`, the address the
 * Corrections page offers). Written out here because this card also renders
 * in the browser, where the manifest cannot be read.
 */
const REPORT_TO = "hello@openbarprep.com";

/** A mailto link with the question's id in the subject, so a report names
 * the question without the reader having to describe it. */
export function reportHref(questionId: string): string {
  const subject = `Problem with question ${questionId}`;
  const body = `Question: ${questionId}\n\nWhat looks wrong:\n`;
  return `mailto:${REPORT_TO}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * The four-way explanation. Every question in the course carries a reason for
 * the answer and a reason against each of the other three, so the card prints
 * all four rather than only the one the reader needs: the letter they chose is
 * marked, but the other two are the ones that catch them next time.
 *
 * Order comes from `explanationOrder`: answer, then the wrong letter chosen,
 * then the rest as the file wrote them.
 *
 * `focusRef`, where it is given, makes the block a place focus can be sent
 * (`tabIndex={-1}`: reachable by script, not a Tab stop). The question player
 * sends focus here after Check, which would otherwise fall to the page body
 * when the Check button it was on goes away (F2-10 in the October audit).
 *
 * Under the four reasons, a link to report a problem with the question
 * (7 Nov 2026, the owner's wording).
 */
export function Explanation({
  question,
  chosen,
  focusRef,
}: {
  question: Question;
  chosen: string;
  focusRef?: React.Ref<HTMLDivElement>;
}) {
  const order = explanationOrder(question, chosen);
  return (
    <div
      className="qp-expl"
      ref={focusRef}
      tabIndex={focusRef ? -1 : undefined}
    >
      {order.map((letter) =>
        letter === question.answer ? (
          <div key={letter}>
            <p className="qp-eh">Why {letter} is right</p>
            <div className="qp-eb qp-eb-key">
              <Markdown md={question.why_right} />
            </div>
          </div>
        ) : (
          <div key={letter}>
            <p className="qp-eh">Why {letter} is wrong</p>
            <div
              className={
                letter === chosen ? "qp-eb qp-eb-chosen" : "qp-eb"
              }
            >
              <Markdown md={question.why_wrong[letter] ?? ""} />
            </div>
          </div>
        ),
      )}
      <p className="qp-report">
        <a href={reportHref(question.id)}>Report a problem with this question</a>
      </p>
    </div>
  );
}
