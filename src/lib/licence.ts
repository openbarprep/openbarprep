/**
 * What a reader may do with the course, and who stands behind it, in short
 * lines. Written once.
 *
 * Every place that prints one of them reads it here: the foot of every PDF
 * cover and the footer of every PDF page (`scripts/pdf/brand.ts`), the public
 * footer (`src/lib/messages.ts`), the Downloads page and Terms. One edit here
 * changes them all; the PDFs need a rebuild to show it.
 *
 * About says it in sentences of its own
 * (`courses/mpre/products/31-about-open-bar-review.md`), and the licence
 * files are `LICENSE` (the code, MIT), `courses/LICENSE` (the course) and
 * `NOTICE.md` (what neither licence covers).
 *
 * The edition is a course fact and lives with the others, in
 * `courses/<id>/manifest.yaml`.
 */

/** No full stop: it stands alone in the footers, and a sentence adds its own. */
export const FREE_TO_SHARE = "Free to share, not for sale";

/** The course's licence, by its short name and its address. */
export const LICENCE_NAME = "CC BY-NC-SA 4.0";
export const LICENCE_URL = "https://creativecommons.org/licenses/by-nc-sa/4.0/";

/** NCBE writes the exam; the ABA writes the model rules it tests. */
export const NOT_AFFILIATED = "Not affiliated with NCBE or the ABA.";
