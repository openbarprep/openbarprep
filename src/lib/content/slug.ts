/**
 * Heading text -> the id an anchor can point at.
 *
 * The reader had no slugger before the product pages: a section screen's
 * anchor is its own id out of the chapter file (`7.1`), written by hand. A
 * product file's headings are sentences, so the page has to make ids out of
 * them, and the rail's link and the heading's id must agree exactly — which
 * is why there is one function and both sides call it.
 *
 * Ascii letters and digits survive; everything else becomes a single hyphen,
 * except the apostrophe, which is deleted so "Who's" is one word and not two.
 * That keeps an id readable in the URL bar, which is the point of it: a
 * reader who sends someone `#the-call-decoder` has sent them a sentence.
 */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    // The typographic apostrophe as well as the typewriter one: the files use
    // both, and "who's" and "who’s" must not slug to two different ids.
    .replace(/['‘’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
