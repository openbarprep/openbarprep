/**
 * Rule links for a reading screen: the server half.
 *
 * `rule-index.ts` decides where a mention should point and never reads a
 * file. This module reads the one file it needs -- the course's rule index,
 * through the same loader the rule-index page uses -- and hands the section
 * page a plain object the markdown renderer can take as a prop. Held in the
 * content store like every other parse, so `clearContentCache()` drops it.
 *
 * The index file, not a fresh scan of all 24 chapters: the index IS the
 * script's answer to "which section teaches this rule", written to disk and
 * committed, and a test (`tests/content/rule-index.test.ts`) rebuilds it from
 * the chapters and fails if the committed file is stale. Reading it costs
 * one small file; scanning every chapter on a cold isolate costs the 800 KB
 * parse `compile-content.ts` exists to avoid.
 */

import { getChapter, getProductMd, held } from "./loaders";
import {
  createScanner,
  namedSubsections,
  parseSubsections,
  ruleId,
  ruleLinkTargets,
  type RuleLinkContext,
  type RuleLinkTargets,
} from "./rule-index";
import type { Screen } from "./sections";

/** Where every rule of a course links, from its rule index. */
export function getRuleLinkTargets(course: string): RuleLinkTargets {
  return held(`rule-links:${course}`, () =>
    ruleLinkTargets(getProductMd(course, "rule-index"), course),
  );
}

/**
 * The subsections of `rule` that one teaching section names in its heading
 * or rule-box labels. Reads that section's chapter, which the content store
 * holds once parsed; asked only for a rule taught in several sections and
 * mentioned on the current screen with a subsection, so a screen reads the
 * chapters it can link to and no others.
 */
function sectionNames(course: string, sectionId: string, rule: string): string[] {
  return held(`rule-names:${course}:${sectionId}:${rule}`, () => {
    const chapter = getChapter(course, Number(sectionId.split(".")[0]));
    const screen = chapter?.screens.find((s) => s.id === sectionId);
    if (!screen) return [];
    const { mrpc, cjc } = getRuleLinkTargets(course);
    return namedSubsections(screen, rule, { mrpc, cjc });
  });
}

/**
 * The link context for one screen: the course's targets, the screen's own
 * id, the Code numbers an explicit "CJC" mention confirms anywhere on it,
 * for each rule it mentions with a subsection that several sections teach,
 * the subsections each of those sections names, and the subsections the
 * screen teaches itself (those mentions stay plain). The pre-scan runs
 * the title and the blocks in reading order, the way the index script
 * walks a screen, so a bare "Rule 3.8(B)" a paragraph after "CJC Rule
 * 3.8(A)" links to the Code rule and not to Rule 3.8.
 */
export function screenRuleLinks(course: string, screen: Screen): RuleLinkContext {
  const targets = getRuleLinkTargets(course);
  const scanner = createScanner({ mrpc: targets.mrpc, cjc: targets.cjc }, undefined, { chain: true });
  const withSub = new Set<string>();
  for (const text of [screen.title, ...screen.blocks.map((b) => b.md)]) {
    for (const m of scanner.scanMentions(text, screen.id)) {
      for (const { ref, span } of m.written) {
        const id = ruleId(ref);
        const teaching = targets.sections[id];
        if (!teaching || teaching.includes(screen.id)) continue;
        if (parseSubsections(text, span.start + ref.number.length).length) withSub.add(id);
      }
    }
  }
  const named: Record<string, Record<string, string[]>> = {};
  const hereNames: Record<string, string[]> = {};
  for (const id of withSub) {
    // The subsections this screen teaches itself, named in its heading and
    // in its own rule box: a mention of one of them stays plain (15.1.2
    // teaches Rule 3.8(f)). See `RuleLinkContext.hereNames`.
    const heading = namedSubsections(screen, id, targets, { only: "heading" });
    const own = heading.length
      ? namedSubsections(screen, id, targets, { only: "boxes" }).filter((n) => heading.includes(n))
      : [];
    if (own.length) hereNames[id] = own;
    if (targets.sections[id].length < 2) continue;
    named[id] = Object.fromEntries(
      targets.sections[id].map((sectionId) => [sectionId, sectionNames(course, sectionId, id)]),
    );
  }
  return {
    ...targets,
    hereId: screen.id,
    cjcOnScreen: scanner.cjcNumbersOn(screen.id),
    named,
    hereNames,
  };
}
