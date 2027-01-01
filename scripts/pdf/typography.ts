/**
 * Straight quotes -> curly quotes.
 *
 * The shipped PDFs run every apostrophe and quotation mark through a smart-
 * quotes pass (compare "lawyer's" in courses/mpre/products/one-sheet.md with
 * the U+2019 apostrophe pdftotext reads back out of 06-ONE-SHEET.pdf) -- the
 * old build pipeline did this somewhere, and it is gone along with the rest
 * of that pipeline. Applied once, here, to every markdown string before it
 * reaches react-markdown, so the PDF text matches the shipped files instead
 * of failing the --check text-match on every apostrophe.
 *
 * A quote that opens bold or italic text (`**"Tribunal"**`) has the markdown
 * marks between it and the space before it, so they are looked past: it used
 * to print as a closing quote.
 *
 * (The DOCX build gets the same effect for free: pandoc's `gfm+smart`
 * extension does this on its own.)
 */
export function smartQuotes(text: string): string {
  return text
    .replace(/(^|[\s([{<—–-])(\*{0,3})"/g, "$1$2“")
    .replace(/"/g, "”")
    .replace(/(^|[\s([{<—–-])(\*{0,3})'/g, "$1$2‘")
    .replace(/'/g, "’");
}

/**
 * A hyphenated word's hyphen, swapped for a non-breaking one (U+2011).
 *
 * pdftotext's plain-mode extraction (see pdfPageTexts's own comment) treats
 * a hyphen at the end of a wrapped line as a hyphenation break and drops it
 * when it stitches the two halves back together: "anti-contact", wrapped by
 * Chromium right after the hyphen, comes back as "anticontact", for a reader's
 * search as well as for this build. A non-breaking hyphen prints identically to a plain one but is never
 * a line-break point, so the browser wraps the title somewhere else and the
 * hyphen survives the page round trip. Used only on the chapter title, the
 * heading most often searched for.
 */
export function noBreakHyphens(text: string): string {
  return text.replace(/(\w)-(\w)/g, "$1‑$2");
}
