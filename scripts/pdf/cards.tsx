/**
 * Flashcard YAML -> print HTML: one card as two rows, its prompt and its
 * answer, which card-pages.ts puts in the same place on two pages that follow
 * each other.
 *
 * The number is a span inside the paragraph rather than a list marker, so the
 * stylesheet can set it in the display face, and it reads back out of the PDF
 * on the same line as the words after it.
 */

import { renderToStaticMarkup } from "react-dom/server";
import { InlineMarkdown } from "../../src/lib/content/markdown";
import type { Card } from "./data";

export type CardSide = "prompt" | "answer";

export function renderCardSide(card: Card, displayNo: number, side: CardSide): string {
  return renderToStaticMarkup(
    <p>
      <span className="c-no">{displayNo}.</span> <InlineMarkdown md={side === "prompt" ? card.front : card.back} />
    </p>,
  );
}
