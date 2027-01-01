import { type InputHTMLAttributes } from "react";

/**
 * A labelled text input: mono uppercase label over a boxed field. The rhythm is 8px from a label to its own field and 28px from a field
 * to the next label (the form's gap), so the pairs read as pairs rather than
 * as one even ladder. `error` is the field's own message, amber and announced,
 * and tied to the input by `aria-describedby` so a screen reader reads it with
 * the field rather than leaving it stranded.
 * `name` follows `id`, so the form reads the field by the same key.
 * `hintId` names a line of help printed outside the field (a rule, say), so
 * a screen reader reads it with the field too; the error, when there is one,
 * is read after it.
 *
 * The box (F2-07 in the October audit): it used to be one 1px `--g300` line
 * under the field (1.56:1, where the edge of a control needs 3:1), and
 * `outline-none` took away the amber focus ring every other control on the
 * site wears. Now it is a whole box at `--g500` (3.95:1 on the light page,
 * 5.47:1 on the dark one), the edge darkens to ink on focus, and the ring
 * from tokens.css (`:focus-visible`) is left alone.
 */
export function Field({
  label,
  id,
  error,
  hintId,
  ...p
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  id: string;
  error?: string;
  hintId?: string;
}) {
  const describedBy =
    [hintId, error ? `${id}-error` : undefined].filter(Boolean).join(" ") ||
    undefined;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input
        id={id}
        name={id}
        {...p}
        aria-invalid={!!error}
        aria-describedby={describedBy}
        className="border border-g500 bg-transparent px-3 py-2 text-17 focus:border-ink"
      />
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="font-mono text-12 text-sig-deep"
        >
          {error}
        </p>
      )}
    </div>
  );
}
