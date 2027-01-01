/**
 * The one sentence a page gives a search engine, or a chat app that shows its
 * link (December audit, report 07, item 9: every page used to give the same
 * one).
 *
 * The fixed pages' sentences are words like any other and live in
 * `messages.ts` under `meta.`; a number in one is a `{token}` filled here from
 * the course's own files, so none is typed. A section uses its own first
 * sentence where that stands alone, and names its place where it does not.
 */

import { fill, type MessageKey } from "@/lib/messages";
import type { Screen } from "./sections";

/** About what a search page prints before it cuts. */
export const DESCRIPTION_MAX = 155;

type Values = Record<string, string | number>;

/** One `meta.` sentence with its tokens filled. An unknown token is a bug. */
export function describePage(key: MessageKey, values: Values = {}): string {
  return fill(key, values);
}

/** The book's run-in labels, which are not part of the sentence after them. */
const RUN_IN = /^\*\*(?:Why this rule exists|Plain English)[.:]?\*\*\s*/;
/** The first sentence of a text. */
const SENTENCE = /^.+?[.?!](?=\s+["“(]?[A-Z]|$)/;
/** An abbreviation's full stop is not the end of a sentence. */
const ABBREVIATION = /(?:\b(?:cmt|cmts|v|vs|No|Inc|Co|e\.g|i\.e|U\.S|art|para)\.)$/;

/** The next sentence takes some of this one back. */
const TAKEN_BACK = /\b(?:exceptions?|except|excepted|unless|however|but|changes the analysis)\b/i;

/** Markdown's marks off: bold, italics, and links down to their words. */
function plain(md: string): string {
  return md
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The first sentence of a section's reading, when it can stand alone: prose,
 * whole, and neither too short to say anything nor too long to be shown
 * whole. It is never cut, because half a rule can say the opposite of the
 * rule; for the same reason it is not used when the sentence after it brings
 * in an exception ("The sole exception is narrow."). Null when there is no
 * such sentence.
 */
export function firstSentence(screen: Screen): string | null {
  const block = screen.blocks[0];
  if (!block || block.kind !== "prose") return null;
  const md = block.md.trim().replace(RUN_IN, "");
  // A paragraph that opens in bold or italics opens on a label or a note.
  if (/^\*/.test(md)) return null;
  const text = plain(md);
  const sentence = SENTENCE.exec(text)?.[0];
  if (!sentence || ABBREVIATION.test(sentence)) return null;
  if (sentence.length < 50 || sentence.length > DESCRIPTION_MAX) return null;
  if (sentence.includes("—")) return null;
  // The next sentence, in this paragraph or at the start of the next one.
  const follows = screen.blocks[1];
  const rest =
    text.slice(sentence.length).trim() || (follows?.kind === "prose" ? plain(follows.md) : "");
  if (TAKEN_BACK.test(SENTENCE.exec(rest)?.[0] ?? rest)) return null;
  return sentence;
}

export function describeSection(
  screen: Screen,
  chapter: { no: number; title: string },
): string {
  const own = firstSentence(screen);
  if (!own)
    return describePage("meta.section", { id: screen.id, no: chapter.no, title: chapter.title });
  // Where the sentence comes from, when there is room to say it.
  const from = `${own} ${describePage("meta.sectionFrom", { no: chapter.no })}`;
  return from.length <= DESCRIPTION_MAX ? from : own;
}
