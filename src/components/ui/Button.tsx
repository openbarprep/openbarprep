import { type ButtonHTMLAttributes } from "react";

/**
 * The one button in the house style: mono, uppercase, wide tracking.
 *
 * ONE RULE, site-wide (December audit, report 07, item 7): the one main action
 * on a screen is filled ink; everything else is an outline. `primary` is the
 * filled one and empties on hover, so a screen has at most one of them;
 * `quiet` is the outline. The links that look like buttons (`.pubbtn` in
 * public.css, `.run-out` and `.qp-check` in practice.css) keep the same rule.
 */
export function Button({
  variant = "primary",
  className = "",
  ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "quiet" }) {
  const base =
    "inline-flex items-center justify-center px-5 py-3 font-mono text-13 uppercase tracking-[.12em] disabled:opacity-50";
  // P4 in the pre-beta audit: `border-g300 text-g700` measured close to
  // 1.5:1 — a pale border made the whole quiet button read as switched off.
  // `text-g900` is near-black (about 14.5:1 on paper); `border-g500` is a
  // mid-grey a reader can actually see (about 4:1, over the 3:1 WCAG 1.4.11
  // asks of a control's own outline).
  const v =
    variant === "primary"
      ? "border border-ink bg-ink text-paper hover:bg-paper hover:text-ink"
      : "border border-g500 text-g900 hover:border-ink hover:text-ink";
  return <button {...p} className={`${base} ${v} ${className}`} />;
}
