import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { backWithoutPlace, CardFace, CardPlayer, RATING_ROWS } from "@/components/practice/CardPlayer";
import { getCards } from "@/lib/content/practice";
import { getScreen } from "@/lib/content/loaders";
import { chapterNo } from "@/lib/content/questions";

const chapter7 = getCards("mpre", 7);
const card = chapter7[0];

function face(shown: boolean) {
  return renderToStaticMarkup(
    <CardFace course="mpre" card={card} at={0} total={chapter7.length} shown={shown} />,
  );
}

describe("CardFace, front", () => {
  const html = face(false);

  // The chapter is the breadcrumb's job above the deck and the pointer's job
  // under the back. Said here too it was on one screen three times.
  it("names the card's place and its rule, and not its chapter", () => {
    // 26 before Stage 7 part 1, plus the six "may or must?" cards on 7.3.3.
    expect(chapter7.length).toBe(32);
    expect(html).toContain("Card 1 of 32");
    expect(html).toContain(`Rule ${card.rule}`);
    expect(html).not.toContain("Chapter 7");
  });

  it("prints the front as the file writes it", () => {
    expect(html).toContain(card.front.slice(0, 40));
  });

  it("gives the answer away nowhere", () => {
    expect(html).not.toContain("cp-back");
    expect(html).not.toContain(card.back.slice(0, 40));
  });
});

describe("CardFace, back", () => {
  const html = face(true);

  it("keeps the front on screen and adds the back", () => {
    expect(html).toContain(card.front.slice(0, 40));
    expect(html).toContain(card.back.slice(0, 40));
  });

  it("carries the pointer line, in mono, under the back", () => {
    expect(html).toMatch(/class="cp-ptr"/);
    expect(html).toContain(`Section ${card.section}`);
    // The one place the chapter is said on a turned card.
    expect(html).toContain("Chapter 7");
  });

  /**
   * F2-21 in the October audit: the back ended "(Chapter 7, section 7.1)"
   * and the pointer line under it said "Chapter 7 · Section 7.1". The place
   * is said once now, on the pointer line, and the line goes there.
   */
  it("says where the card comes from once, as a link to that section", () => {
    expect(card.back).toContain(`(Chapter 7, section ${card.section})`);
    expect(html).not.toContain(`(Chapter 7, section ${card.section})`);
    expect(html).toContain(
      `<p class="cp-ptr"><a href="/mpre/chapters/7/${card.section}">Chapter 7<span class="qp-sep"> · </span>Section ${card.section}</a></p>`,
    );
  });

  // Turned over, the answer is the object on the screen and the prompt is
  // context for it.
  it("steps the prompt back once the answer is up", () => {
    expect(face(false)).not.toContain("cp-front-asked");
    expect(html).toContain("cp-front-asked");
  });
});

describe("CardPlayer", () => {
  const html = renderToStaticMarkup(
    <CardPlayer
      course="mpre"
      cards={chapter7}
      signedIn={false}
      hubHref="/mpre/practice/cards"
    />,
  );

  it("opens on the first card's front, with the way to flip it", () => {
    expect(html).toContain("Card 1 of 32");
    expect(html).toContain("Show the answer");
    expect(html).toContain("Press Space");
    expect(html).not.toContain("cp-back");
  });

  it("offers no rating until the answer has been shown", () => {
    expect(html).not.toContain("cp-rate");
    for (const word of ["Again", "Hard", "Good", "Easy"])
      expect(html).not.toContain(`>${word}<`);
  });

  // Four rows on one scale, each saying in plain words what the scheduler's
  // word means. "Again" and "Good" are the engine's names for two very
  // different things and neither says what it means to somebody holding a
  // card, so the plain half travels with it.
  it("pairs every rating with the words a reader would use", () => {
    expect(RATING_ROWS.map((r) => [r.rating, r.label, r.hint])).toEqual([
      [1, "Again", "forgot it"],
      [2, "Hard", "got there slowly"],
      [3, "Good", "knew it"],
      [4, "Easy", "no thinking needed"],
    ]);
  });

  // A gloss that repeats its own label is a row that told the reader nothing
  // twice, which is what "Hard — hard" and "Easy — easy" were.
  it("never glosses a rating with its own word", () => {
    for (const { label, hint } of RATING_ROWS)
      expect(hint.toLowerCase()).not.toBe(label.toLowerCase());
    // And the four glosses are four different sentences.
    expect(new Set(RATING_ROWS.map((r) => r.hint)).size).toBe(4);
  });

  it("says nothing about an account before a card is rated", () => {
    expect(html).not.toContain("Create a free account");
    expect(html).not.toContain("Next review");
  });

  it("renders nothing at all for an empty queue", () => {
    expect(
      renderToStaticMarkup(
        <CardPlayer
          course="mpre"
          cards={[]}
          signedIn={false}
          hubHref="/mpre/practice/cards"
        />,
      ),
    ).toBe("");
  });
});


describe("backWithoutPlace", () => {
  it("takes off this card's own place, with or without a full stop", () => {
    expect(backWithoutPlace("The rule. (Chapter 1, section 1.1.2)", 1, "1.1.2")).toBe("The rule.");
    expect(backWithoutPlace("The rule. (Chapter 1, section 1.1.2).\n", 1, "1.1.2")).toBe("The rule.");
  });

  it("keeps a place that is not this card's, and a place mid-text", () => {
    expect(backWithoutPlace("See (Chapter 2, section 2.1)", 1, "1.1.2")).toBe("See (Chapter 2, section 2.1)");
    expect(backWithoutPlace("(Chapter 1, section 1.1.2) then more", 1, "1.1.2")).toBe(
      "(Chapter 1, section 1.1.2) then more",
    );
  });

  // Every card in the deck: the place comes off, and the pointer's link
  // opens a section that exists (a 404 here would be a link to nowhere).
  it("fits every card in the deck, and every pointer opens a real section", () => {
    const all = getCards("mpre");
    expect(all.length).toBeGreaterThan(300);
    for (const c of all) {
      const no = chapterNo(c.chapter);
      expect(backWithoutPlace(c.back, no, c.section), c.id).not.toMatch(/\(Chapter \d+, section [\d.]+\)\.?\s*$/);
      expect(getScreen("mpre", no, c.section), `${c.id} -> ${no}/${c.section}`).not.toBeNull();
    }
  });
});
