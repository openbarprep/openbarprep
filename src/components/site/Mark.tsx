/**
 * The mark: the drawn ring in its square, the drawing of `src/app/icon.svg`
 * and of the PDF covers (`tests/app/mark.test.tsx` holds the three together).
 *
 * On a page it takes the page's own ink and paper, so it is the black square
 * in light and still shows in dark. It says nothing itself: the link around it
 * carries the name.
 */
export function Mark({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <rect width="64" height="64" fill="var(--ink)" />
      <ellipse cx="32" cy="32.5" rx="12.5" ry="14.5" fill="none" stroke="var(--paper)" strokeWidth="7" />
    </svg>
  );
}
