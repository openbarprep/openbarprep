/**
 * Rule mentions, and the rule index built from them. One copy, two readers.
 *
 * `scripts/make-rule-index.ts` rebuilds `products/29-rule-index.md` with
 * this module, and the section screens use the same scanner to turn every
 * "Rule 1.8(a)" in the book's prose into a link to the section that teaches
 * the rule (the bold pointer in that index). Before Stage 7 part 1 the
 * script carried all of this itself; the site needed the same reading of the
 * same text, and two copies of a parser drift, so it moved here. Nothing in
 * this file touches the disk: the script reads the chapters and the index
 * file, the site reads them through its loaders, and both hand the text in.
 *
 * What counts as a "mention": any "Rule 1.7", "Rule 1.8(e)", "CJC Rule 2.11",
 * "Rules 5.5 and 5.3", "CJC Rules 2.12-2.14, 2.16", "MRPC 1.12(a)", or a bare
 * "Rule 2.11" whose number only exists on one side (Rules of Professional
 * Conduct top out at chapter/section 8.5; the Code of Judicial Conduct runs
 * 1.1-1.3, 2.1-2.16, 3.1-3.15, 4.1-4.5) found anywhere in a section's
 * heading or body text.
 *
 * What counts as "taught in full" (the bold pointer) -- three layers, all
 * additive (a rule can and often does end up bold in more than one place):
 *
 *  A. A paragraph -- inside a blockquote rule box or a plain run-in
 *     paragraph -- whose OPENING bold text is itself a rule reference
 *     ("**Rule 1.7 -- Concurrent conflict defined**", "**Rule 2.1 -- candid
 *     advisor.**", "**Rules 5.5 and 5.3 -- Unauthorized Practice and
 *     Delegation**"). A "**Quick review -- Rule 3.7 advocate-witness**" box
 *     does NOT open with a rule reference (it opens with "Quick review"), so
 *     it is never counted -- which is the point of those boxes.
 *  B. A section heading that names exactly ONE rule ("### Privilege versus
 *     the duty of confidentiality (Rule 1.6)") is that rule's own dedicated
 *     section, counted whether or not a rule box for the same rule also
 *     exists elsewhere (some rules genuinely get both, from two angles, in
 *     two chapters). A heading naming SEVERAL rules together ("Rules 1.14,
 *     1.18, 6.1, 6.2") is deliberately NOT used this way -- see the long
 *     comment above `extractRuleBoxRefs` for the real case (chapter 4, Rule
 *     1.18) that this guards against. If a rule has no box anywhere in the
 *     book AND no single-rule heading, any heading mentioning it at all
 *     (even a shared one) is used as a last-resort fallback.
 *  C. A rule mentioned in exactly one section, period -- no box, no heading
 *     match of any kind -- has only one possible home, so that one section
 *     is used (this is how CJC Rule 1.1 gets marked: cited once, as a
 *     bullet, inside a box titled for something else entirely).
 *
 * CJC vs. MRPC attribution for a BARE "Rule N.M" (no "CJC"/"MRPC" word
 * attached): resolved by number first -- most numbers exist on only one
 * side. For the numbers that exist on both sides (1.1-1.3, 2.1-2.4,
 * 3.1-3.9, 4.1-4.4), this code does NOT use a "judge/judicial" keyword
 * test: the book uses those exact words all over its Model-Rules-about-
 * judges material (Rule 3.5 ex parte contact with "a judge, juror..."; Rule
 * 3.6(d) "extrajudicial"; Rule 8.2 statements about "a judge"; Rule 8.4(f)
 * assisting "a judge or judicial officer") and a keyword test would wrongly
 * pull every one of those into the Code of Judicial Conduct. Checked
 * instead: whether "CJC" (or "Code of Judicial Conduct") sits immediately
 * against the number -- which is how this book, checked by hand across all
 * 24 chapters, always writes an actual Code citation (every bare-number
 * judicial-conduct mention found by hand in chapters 23-24 turned out to
 * already carry an explicit "CJC" prefix). A same-number bare mention with
 * no "CJC" defaults to MRPC and is logged as an ambiguous case in the
 * report the script prints -- so a human can spot-check the default.
 */

import type { Block, Chapter } from "./sections";

export type System = "MRPC" | "CJC";
export type RuleRef = { system: System; number: string };
export type RuleDef = { system: System; number: string; title: string };

export function ruleId(r: RuleRef): string {
  return `${r.system}:${r.number}`;
}

/* ── 1. The index file: the canonical rule list, the intro, the pointers ── */

/** Where one rule is taught (bold) and where else it is mentioned. */
export type RulePointer = { full: string[]; also: string[] };

export type ParsedRuleIndex = {
  h1: string;
  intro: string;
  /** Every rule the file lists, in file order, grouped by its H2. */
  rules: RuleDef[];
  /** The section ids on each rule's line, by `ruleId`. */
  pointers: Map<string, RulePointer>;
  /** Bullets under a code heading that did not parse, for the script's report. */
  unparsed: string[];
};

const RULE_LINE = /^- \*\*(CJC Rule|Rule) ([\d.]+)\*\* (.+?) — (.*)$/;

/** `**8.1, 9.2**; also 4.2.4, 10.1.2` → the two lists. */
function parsePointer(rest: string): RulePointer {
  const bold = /^\*\*([^*]+)\*\*/.exec(rest);
  const ids = (s: string) =>
    s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  if (!bold) return { full: [], also: ids(rest) };
  const after = rest.slice(bold[0].length);
  const also = /;\s*also\s+(.*)$/.exec(after);
  return { full: ids(bold[1]), also: also ? ids(also[1]) : [] };
}

/**
 * Read `29-rule-index.md`. The rule list is the canonical one the scan is
 * measured against, and the intro line is reused verbatim when the file is
 * rewritten -- straight apostrophes and all, so the file never picks up an
 * unrelated punctuation change alongside the real edit.
 *
 * A bullet with no " — " (a rule nothing in the book mentions) is not a
 * parsed rule: that is how the script has always read the file, and the
 * output must not change under it, so it is reported rather than fixed.
 */
export function parseRuleIndex(md: string): ParsedRuleIndex {
  const lines = md.split("\n");
  const rules: RuleDef[] = [];
  const pointers = new Map<string, RulePointer>();
  const unparsed: string[] = [];
  let group: System | null = null;
  const h1 = /^# (.+)$/.exec(lines[0])?.[1] ?? "Rule index";
  const intro = lines.find((l) => l.trim() && !l.startsWith("#"))?.trim() ?? "";
  for (const line of lines) {
    if (/^## Rules of Professional Conduct/.test(line)) {
      group = "MRPC";
      continue;
    }
    if (/^## Code of Judicial Conduct/.test(line)) {
      group = "CJC";
      continue;
    }
    const m = RULE_LINE.exec(line);
    if (m && group) {
      const def: RuleDef = { system: group, number: m[2], title: m[3] };
      rules.push(def);
      pointers.set(ruleId(def), parsePointer(m[4]));
    } else if (line.startsWith("- **") && !m) {
      unparsed.push(line);
    }
  }
  return { h1, intro, rules, pointers, unparsed };
}

/* ── 2. A small parser for a comma/and/range separated list of rule numbers ─
   starting at `text.slice(pos)`. Handles:
     "1.7"                          -> ["1.7"]
     "1.14, 1.18, 6.1, 6.2"         -> four numbers
     "5.5 and 5.3"                  -> two numbers
     "1.8(a)-(e) and (i)"           -> ["1.8"]        (subsections ignored)
     "2.12-2.14, 2.16"              -> ["2.12","2.13","2.14","2.16"] (range expanded)
     "1.2 cmt., 1.18, 6.2"          -> three numbers  ("cmt." is skipped, not a stop)
   Stops at the first token that is not a number, a subsection paren, a
   range dash, a "cmt." annotation, or a ","/"and"/";" separator. With
   `chain` (the site's links), "or", ", or" and ", and" also join the list
   when a rule number follows: "1.8, 1.16, 3.3 or 4.1" -> four numbers.

   `spans` says where each number that is physically in the text sits, its
   subsection parens included -- "1.8(a)-(e) and (i)" is one span. A number a
   range expands to ("2.13" above) is in `numbers` but has no span: there is
   nothing in the text to link.                                           ── */

export type NumberSpan = { number: string; start: number; end: number };
export type NumberList = { numbers: string[]; spans: NumberSpan[]; end: number };

export function parseNumberList(
  text: string,
  start: number,
  opts: { chain?: boolean } = {},
): NumberList {
  const numbers: string[] = [];
  const spans: NumberSpan[] = [];
  let i = start;
  for (let guard = 0; guard < 40; guard++) {
    // Skip a trailing "cmt." annotation from the PREVIOUS number before
    // testing for a separator, so "1.2 cmt., 1.18" doesn't stop at "cmt.".
    if (numbers.length > 0) {
      const annM = /^\s*cmt\.?/i.exec(text.slice(i));
      if (annM) i += annM[0].length;
      // With `chain` (the site's links) the list also reads on through "or",
      // ", or" and ", and" when a rule number follows, so "Rules 1.8, 1.16,
      // 3.3 or 4.1" links all four (fix round 3 of Stage 7 part 1). Without
      // it (the index script) only ",", "and" and ";" join a list, as they
      // always have, so the script's output and report do not change.
      const sep =
        (opts.chain ? /^\s*(,\s*or|,\s*and|or)\s+(?=\d+\.\d+)/i.exec(text.slice(i)) : null) ??
        /^\s*(,|and|;)\s*/i.exec(text.slice(i));
      if (!sep) break;
      i += sep[0].length;
    } else {
      i += /^\s*/.exec(text.slice(i))![0].length;
    }

    const numM = /^(\d+)\.(\d+)/.exec(text.slice(i));
    if (!numM) break;
    const num = `${numM[1]}.${numM[2]}`;
    const numStart = i;
    i += numM[0].length;

    // Optional subsection paren(s): "(a)", "(a)-(e)", "(a) and (i)", "(c)(1)".
    let consumedSub = false;
    for (;;) {
      const subM = /^\s*\(([a-zA-Z0-9]+)\)/.exec(text.slice(i));
      if (!subM) break;
      i += subM[0].length;
      consumedSub = true;
      const subRangeM = /^\s*[–-]\s*\(([a-zA-Z0-9]+)\)/.exec(text.slice(i));
      if (subRangeM) {
        i += subRangeM[0].length;
        continue;
      }
      const andSubM = /^\s*and\s*\(([a-zA-Z0-9]+)\)/i.exec(text.slice(i));
      if (andSubM) {
        i += andSubM[0].length;
        continue;
      }
      // A paren written straight against the last one, "(a)(3)", is one
      // citation. With `chain` (the site's links) the list reads on past
      // it, so "Rules 1.5(c), 1.8(a)(3), 1.8(g)" links all three. Without
      // it (the index script) the list stops here, as it always has: reading
      // on adds one mention to the index (Rule 4.1 in 13.1.1), and the
      // index must not change under the script.
      if (opts.chain && /^\([a-zA-Z0-9]+\)/.test(text.slice(i))) continue;
      break;
    }

    if (!consumedSub) {
      // A range to another rule number: "2.12-2.14".
      const rangeM = /^\s*[–-]\s*(\d+)\.(\d+)/.exec(text.slice(i));
      if (rangeM) {
        const last = `${rangeM[1]}.${rangeM[2]}`;
        const lastStart = i + rangeM[0].lastIndexOf(last);
        spans.push({ number: num, start: numStart, end: i });
        i += rangeM[0].length;
        const majA = Number(numM[1]);
        const minA = Number(numM[2]);
        const majB = Number(rangeM[1]);
        const minB = Number(rangeM[2]);
        numbers.push(num);
        if (majA === majB && minB >= minA) {
          for (let m = minA + 1; m <= minB; m++) numbers.push(`${majA}.${m}`);
        } else {
          numbers.push(last);
        }
        spans.push({ number: last, start: lastStart, end: i });
        continue;
      }
    }
    numbers.push(num);
    spans.push({ number: num, start: numStart, end: i });
  }
  return { numbers: [...new Set(numbers)], spans, end: i };
}

/* ── 3. Scan arbitrary text for every rule mention in it. ───────────────── */

export type AmbiguousHit = { number: string; screenId: string; snippet: string };
export type UnknownHit = { system: System; number: string; screenId: string; snippet: string };
export type ScanLogs = { ambiguous: AmbiguousHit[]; unknown: UnknownHit[] };

/** One "Rule(s) …" run in a text: where it starts, where its prefix ends, and its numbers. */
export type RuleMention = {
  start: number;
  /** Just past the prefix word(s): "Rule ", "CJC Rules ", "MRPC ". */
  prefixEnd: number;
  end: number;
  refs: { ref: RuleRef; span: NumberSpan | null }[];
  /** One entry per number physically in the text, in text order, repeats kept. */
  written: { ref: RuleRef; span: NumberSpan }[];
};

export type TaughtInNote = { chapter: number; numbers: string[] | null; screenId: string };

/**
 * A scanner over one body of text with one canonical rule list. It keeps:
 *
 *  - the two canonical number sets, which decide a bare number's side;
 *  - per-screen memory of which overlap numbers an EXPLICIT "CJC Rule N" (or
 *    "CJC N") mention already confirmed as a Code citation in an earlier
 *    block of that same screen. Chapter 24's fiduciary-appointments section
 *    names "CJC Rule 3.8(A)" once and then, one paragraph later (a separate
 *    block, so the plain per-block scan can't see back into the first one),
 *    just "Rule 3.8(B)" -- still the same Code rule, continuing the same
 *    point. This lets that second, bare mention inherit the first one's
 *    system instead of falling through to the generic MRPC default. The site
 *    seeds this memory with a pre-scan of the screen (`seed`), because it
 *    renders a screen's blocks one at a time;
 *  - the logs the script prints for a human to spot-check.
 */
export function createScanner(
  canonical: { mrpc: Iterable<string>; cjc: Iterable<string> },
  seed?: { screenId: string; cjc: Iterable<string> },
  /** `chain`: read a list on past "(a)(3)" (the site's links; see `parseNumberList`). */
  opts: { chain?: boolean } = {},
) {
  const mrpcNumbers = new Set(canonical.mrpc);
  const cjcNumbers = new Set(canonical.cjc);
  const screenCjcNumbers = new Map<string, Set<string>>();
  if (seed) screenCjcNumbers.set(seed.screenId, new Set(seed.cjc));
  const logs: ScanLogs = { ambiguous: [], unknown: [] };
  const taughtInNotes: TaughtInNote[] = [];

  function resolveSystem(
    num: string,
    explicit: System | null,
    screenId: string,
    text: string,
    at: number,
  ): System {
    if (explicit) {
      if (explicit === "CJC") {
        if (!screenCjcNumbers.has(screenId)) screenCjcNumbers.set(screenId, new Set());
        screenCjcNumbers.get(screenId)!.add(num);
      }
      return explicit;
    }
    const inCjc = cjcNumbers.has(num);
    const inMrpc = mrpcNumbers.has(num);
    if (inCjc && !inMrpc) return "CJC";
    if (inMrpc && !inCjc) return "MRPC";
    if (screenCjcNumbers.get(screenId)?.has(num)) return "CJC";
    // Overlap number (or a number in neither known set): check for a trailing
    // "of the Code" gloss (defensive; not observed in this book's text, but
    // named in the task brief), else default to MRPC.
    const tail = text.slice(at, at + 40);
    if (/^\s*of\s+the\s+Code\b/i.test(tail)) return "CJC";
    // Every overlap number this book actually uses (1.1-1.3, 2.1-2.4,
    // 3.1-3.9, 4.1-4.4) is overwhelmingly an MRPC citation -- these are some
    // of the most common Model Rules. Logging every one of those as
    // "ambiguous" (checked once: ~340 hits, all correctly MRPC) buries the
    // handful worth a human's eyes. Only the genuinely borderline ones are
    // logged: a chapter-23/24 (judicial-conduct) section, or a nearby mention
    // of "judge"/"judicial"/"CJC"/"bench" -- NOT used to flip the decision
    // (see the file-level comment on why keyword matching alone is wrong
    // here: Rule 3.5, 3.6(d), 8.2 and 8.4(f) all talk about judges and are
    // still MRPC), only to decide what is worth a human's second look.
    const chapterNo = Number(screenId.split(".")[0]);
    const window = text.slice(Math.max(0, at - 120), at + 40);
    const noteworthy =
      chapterNo === 23 || chapterNo === 24 || /\bjudge|judicial|CJC|bench\b/i.test(window);
    if (noteworthy) {
      logs.ambiguous.push({
        number: num,
        screenId,
        snippet: text.slice(Math.max(0, at - 50), at + 20).replace(/\s+/g, " "),
      });
    }
    return "MRPC";
  }

  /** Every mention in `text`, with where each sits, in text order. */
  function scanMentions(text: string, screenId: string): RuleMention[] {
    const claimed: [number, number][] = [];
    const isClaimed = (pos: number) => claimed.some(([s, e]) => pos >= s && pos < e);
    const out: RuleMention[] = [];

    function run(re: RegExp, explicit: System | null) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        const startIdx = m.index;
        if (isClaimed(startIdx)) continue;
        const prefixEnd = startIdx + m[0].length;
        const { numbers, spans, end } = parseNumberList(text, prefixEnd, opts);
        if (numbers.length === 0) continue;
        claimed.push([startIdx, end]);
        const refs: RuleMention["refs"] = [];
        for (const num of numbers) {
          const system = resolveSystem(num, explicit, screenId, text, end);
          if (!(system === "CJC" ? cjcNumbers : mrpcNumbers).has(num)) {
            logs.unknown.push({
              system,
              number: num,
              screenId,
              snippet: text.slice(Math.max(0, startIdx - 30), end + 10).replace(/\s+/g, " "),
            });
          }
          refs.push({
            ref: { system, number: num },
            span: spans.find((s) => s.number === num) ?? null,
          });
        }
        // Every number the text carries, a repeat included ("1.8(a)(3),
        // 1.8(g)" is one rule written twice): the links cut from these.
        const written = spans.map((span) => ({
          ref: refs.find((r) => r.ref.number === span.number)!.ref,
          span,
        }));
        out.push({ start: startIdx, prefixEnd, end, refs, written });
      }
    }

    // Priority order matters: longest/most explicit prefix first, so a bare
    // "Rule(s)" pass never re-claims text already consumed by a "CJC Rule(s)"
    // or "CJC "/"MRPC " match starting a few characters earlier.
    run(/\bCJC\s+Rules?\s+(?=\d)/g, "CJC");
    run(/\bCJC\s+(?=\d)/g, "CJC");
    run(/\bMRPC\s+(?:Rules?\s+)?(?=\d)/g, "MRPC");
    run(/\bRules?\s+(?=\d)/g, null);

    return out.sort((a, b) => a.start - b.start);
  }

  /**
   * Every rule mentioned in `text`, in text order. (The script once returned
   * them pass by pass, CJC first; nothing reads the order, every consumer
   * puts the refs in a Set, and the rendered index sorts its ids.)
   */
  function scan(text: string, screenId: string): RuleRef[] {
    return scanMentions(text, screenId).flatMap((m) => m.refs.map((r) => r.ref));
  }

  /**
   * Every "(... taught (fully)? in Chapter N)" note found anywhere, logged
   * purely for the report -- NOT used to suppress a Priority-A match.
   *
   * An earlier version of the script used these notes to exclude a rule from
   * the block it appeared in. Tried against three real cases, that rule made
   * things WORSE, not better:
   *
   *  - Chapter 17's Rule 4.3 box has an aside deep in its own text -- "see
   *    Rule 1.13(f) (taught fully in Chapter 9)" -- about a DIFFERENT rule
   *    (1.13) mentioned only in passing. A same-block exclusion has no way to
   *    tell that aside apart from a real redirect of the box's own subject,
   *    and wrongly stripped Rule 4.3 out of its own (correct, only) home.
   *  - Chapter 5's "Rules 1.5(c)-(d) and 1.15" box notes, for just the trust-
   *    account portion, "see the Quick review box below (fully taught in
   *    Chapter 20)." The old hand-written file already bolds BOTH Chapter 5
   *    and Chapter 20 for Rule 1.15 -- it treats this chapter's trust-
   *    mechanics paragraph as a genuine (if partial) teaching, not a stub to
   *    be excluded.
   *  - Chapter 18's "Rules 2.4 and 1.12" box carries "(Rules 1.11-1.12 taught
   *    fully in Chapter 9)." The old file STILL bolds Chapter 18 for Rule
   *    1.12, alongside Chapter 9 -- again treating both as real teaching.
   *
   * So a rule box's own opening label is trusted as-is; multiple bolded
   * sections per rule are expected and match how the old file already reads.
   */
  function logTaughtInNotes(md: string, screenId: string): void {
    const re = /\(([^()]{0,100}?)\btaught (?:fully )?in Chapter (\d+)\)/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(md))) {
      const inner = m[1].trim();
      let numbers: string[] | null = null;
      const nm = /(?:CJC\s+)?Rules?\s+/i.exec(inner);
      if (nm) {
        const { numbers: nums } = parseNumberList(inner, nm.index + nm[0].length);
        if (nums.length) numbers = nums;
      }
      taughtInNotes.push({ chapter: Number(m[2]), numbers, screenId });
    }
  }

  /** Rules a block's OPENING label claims to teach in full. */
  function extractRuleBoxRefs(block: Block, screenId: string): RuleRef[] {
    logTaughtInNotes(block.md, screenId);
    const label = blockLabel(block);
    if (!label) return [];
    const m = /^(CJC\s+)?Rules?\s+/i.exec(label);
    if (!m) return [];
    const explicit: System | null = m[1] ? "CJC" : null;
    const { numbers } = parseNumberList(label, m[0].length);
    if (numbers.length === 0) return [];
    return numbers.map((num) => ({
      system: resolveSystem(num, explicit, screenId, label, m[0].length),
      number: num,
    }));
  }

  /** The overlap numbers an explicit "CJC" mention has confirmed on a screen so far. */
  function cjcNumbersOn(screenId: string): string[] {
    return [...(screenCjcNumbers.get(screenId) ?? [])];
  }

  return {
    scanMentions,
    scan,
    extractRuleBoxRefs,
    cjcNumbersOn,
    logs,
    taughtInNotes,
    mrpcNumbers,
    cjcNumbers,
  };
}

export type Scanner = ReturnType<typeof createScanner>;

function blockLabel(block: Block): string | undefined {
  if (block.kind === "rule") return block.label;
  if (block.kind === "prose") return /^\*\*(.+?)\*\*/.exec(block.md.trim())?.[1];
  return undefined;
}

/* ── 4. Walk every chapter, screen and block; layer A, B and C. ─────────── */

/** Bold pointers the scan cannot derive, carried over from the hand-written index. */
export const EDITORIAL_FULL: Record<string, string[]> = {
  "Rule 1.0": ["4.2.3", "9.1"],
};

export type RuleIndexBuild = {
  /** Every section that mentions the rule, by `ruleId`. */
  mentionSections: Map<string, Set<string>>;
  /** Every section that teaches the rule in full, by `ruleId`. */
  fullSections: Map<string, Set<string>>;
  scanner: Scanner;
  chapterCount: number;
};

export function buildRuleIndex(chapters: Chapter[], canonicalRules: RuleDef[]): RuleIndexBuild {
  const scanner = createScanner({
    mrpc: canonicalRules.filter((r) => r.system === "MRPC").map((r) => r.number),
    cjc: canonicalRules.filter((r) => r.system === "CJC").map((r) => r.number),
  });

  const mentionSections = new Map<string, Set<string>>();
  const fullSectionsA = new Map<string, Set<string>>();
  const titleSections = new Map<string, Set<string>>();
  const singleRuleTitleSections = new Map<string, Set<string>>();

  function add(map: Map<string, Set<string>>, id: string, screenId: string) {
    if (!map.has(id)) map.set(id, new Set());
    map.get(id)!.add(screenId);
  }

  for (const ch of chapters) {
    for (const screen of ch.screens) {
      if (screen.kind === "checklist") continue; // not a numbered section
      const screenId = screen.id;

      const titleRefs = scanner.scan(screen.title, screenId);
      const distinctTitleRuleIds = new Set(titleRefs.map(ruleId));
      for (const ref of titleRefs) {
        add(mentionSections, ruleId(ref), screenId);
        add(titleSections, ruleId(ref), screenId);
        // A heading that names exactly one rule ("### Privilege versus the
        // duty of confidentiality (Rule 1.6)", "## Negotiating without lying
        // (Rule 4.1)") is that rule's own dedicated section -- genuine
        // teaching, not just a mention -- whether or not a rule box for the
        // same rule also exists elsewhere in the book (some rules get both: a
        // full box in one chapter and a from-the-other-side explanation in
        // another, e.g. Rule 1.6 in Chapters 6 AND 7). A heading naming
        // SEVERAL rules together ("Rules 1.14, 1.18, 6.1, 6.2") is not
        // treated this way: it is too often an introduction or index heading
        // for material whose real teaching (or a same-screen redirect, as
        // with Rule 1.18 here) sits elsewhere.
        if (distinctTitleRuleIds.size === 1) add(singleRuleTitleSections, ruleId(ref), screenId);
      }

      for (const block of screen.blocks) {
        for (const ref of scanner.scan(block.md, screenId)) {
          add(mentionSections, ruleId(ref), screenId);
        }
        for (const ref of scanner.extractRuleBoxRefs(block, screenId)) {
          add(fullSectionsA, ruleId(ref), screenId);
        }
      }
    }
  }

  const fullSections = new Map<string, Set<string>>();
  for (const [id, set] of fullSectionsA) fullSections.set(id, new Set(set));

  // Priority B-strict: a single-rule heading is unioned in ALWAYS, alongside
  // any Priority-A box, not just when Priority A found nothing (a rule can
  // legitimately have a full box in one chapter and a genuine, differently
  // angled dedicated section in another -- Rule 1.6 gets a box in Chapter 7
  // and its own single-rule heading "Privilege versus the duty of
  // confidentiality (Rule 1.6)" in Chapter 6).
  for (const rule of canonicalRules) {
    const id = ruleId(rule);
    const s = singleRuleTitleSections.get(id);
    if (s && s.size) {
      if (!fullSections.has(id)) fullSections.set(id, new Set());
      for (const screenId of s) fullSections.get(id)!.add(screenId);
    }
  }

  // Priority B-loose: only as a fallback when NOTHING above found anything --
  // any heading mention at all, even one shared with other rules.
  for (const rule of canonicalRules) {
    const id = ruleId(rule);
    if (!fullSections.has(id) || fullSections.get(id)!.size === 0) {
      const t = titleSections.get(id);
      if (t && t.size) fullSections.set(id, t);
    }
  }

  // Priority C: a rule mentioned in exactly one section anywhere in the book,
  // with no rule-box and no heading match (e.g. CJC Rule 1.1, cited once as a
  // bullet inside a differently-labeled box) has, by construction, exactly
  // one possible "home" -- there is nothing else to point to, so point there.
  for (const rule of canonicalRules) {
    const id = ruleId(rule);
    if (!fullSections.has(id) || fullSections.get(id)!.size === 0) {
      const all = mentionSections.get(id);
      if (all && all.size === 1) fullSections.set(id, all);
    }
  }

  return { mentionSections, fullSections, scanner, chapterCount: chapters.length };
}

/* ── 5. Render the index file. ──────────────────────────────────────────── */

/** Section ids in book order: "8.1" before "8.1.2" before "9.1". */
export function sortIds(ids: Iterable<string>): string[] {
  return [...ids].sort((a, b) => {
    const pa = a.split(".").map(Number);
    const pb = b.split(".").map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] ?? 0) - (pb[i] ?? 0);
      if (d) return d;
    }
    return 0;
  });
}

export type RenderedRuleIndex = {
  md: string;
  /** Rules the scan never found a mention of. */
  misses: RuleDef[];
  /** Rules mentioned somewhere but taught in full nowhere. */
  noFullTeaching: RuleDef[];
};

export function renderRuleIndex(
  parsed: Pick<ParsedRuleIndex, "h1" | "intro" | "rules">,
  build: Pick<RuleIndexBuild, "mentionSections" | "fullSections">,
): RenderedRuleIndex {
  const misses: RuleDef[] = [];
  const noFullTeaching: RuleDef[] = [];

  function renderRule(rule: RuleDef): string {
    const id = ruleId(rule);
    const label = rule.system === "CJC" ? `CJC Rule ${rule.number}` : `Rule ${rule.number}`;
    const all = build.mentionSections.get(id) ?? new Set<string>();
    const full = build.fullSections.get(id) ?? new Set<string>();
    const fullIds = sortIds(full);
    const otherIds = sortIds([...all].filter((s) => !full.has(s)));

    if (all.size === 0) {
      misses.push(rule);
      // Nothing to point at. Print the title alone rather than a note to the
      // reader; the script's console report already names it for the editor.
      return `- **${label}** ${rule.title}`;
    }
    if (fullIds.length === 0) {
      noFullTeaching.push(rule);
      // No section teaches this rule in full. Rule 1.0 (Terminology) was the
      // standing case until Stage 7 part 1 gave it two sections of its own:
      // a glossary cited in asides, never given its own box. The editor's
      // call from the hand-written index is kept here so such a rule still
      // gets a pointer; other such rules print their mentions.
      const editorial = EDITORIAL_FULL[label];
      if (editorial) {
        const rest = otherIds.filter((id) => !editorial.includes(id));
        return rest.length
          ? `- **${label}** ${rule.title} — **${editorial.join(", ")}**; also ${rest.join(", ")}`
          : `- **${label}** ${rule.title} — **${editorial.join(", ")}**`;
      }
      return `- **${label}** ${rule.title} — ${otherIds.join(", ")}`;
    }
    const boldPart = `**${fullIds.join(", ")}**`;
    return otherIds.length
      ? `- **${label}** ${rule.title} — ${boldPart}; also ${otherIds.join(", ")}`
      : `- **${label}** ${rule.title} — ${boldPart}`;
  }

  const mrpcLines = parsed.rules.filter((r) => r.system === "MRPC").map(renderRule);
  const cjcLines = parsed.rules.filter((r) => r.system === "CJC").map(renderRule);

  const md = [
    `# ${parsed.h1}`,
    "",
    parsed.intro,
    "",
    "## Rules of Professional Conduct",
    "",
    ...mrpcLines,
    "",
    "## Code of Judicial Conduct",
    "",
    ...cjcLines,
    "",
  ].join("\n");

  return { md, misses, noFullTeaching };
}

/* ── 6. The site: where a rule mention should link. ─────────────────────── */

/**
 * Everything a reading screen needs to link its rule mentions. Plain data,
 * so a server page can hand it to the markdown renderer as a prop.
 *
 * `sections` maps each rule (`ruleId`) to EVERY bold section id on its index
 * line, in book order (the index writes them sorted). A rule with no bold
 * pointer has no entry and gets no link. The whole list is kept, not just
 * the first: a screen that is any one of them teaches the rule and links
 * none of its mentions (fix round 1 of Stage 7 part 1; the first version
 * checked only the first, and 229 links left a teaching section), and a
 * mention naming a subsection picks the one of them that names it (see
 * `pickTarget`). `mrpc` and `cjc` are the full canonical lists, bold or
 * not, because a bare "Rule 2.11" is read as a Code rule by number alone.
 */
export type RuleLinkTargets = {
  course: string;
  sections: Record<string, string[]>;
  mrpc: string[];
  cjc: string[];
};

export function ruleLinkTargets(indexMd: string, course: string): RuleLinkTargets {
  const parsed = parseRuleIndex(indexMd);
  const sections: Record<string, string[]> = {};
  for (const rule of parsed.rules) {
    const id = ruleId(rule);
    const full = parsed.pointers.get(id)?.full ?? [];
    if (full.length) sections[id] = full;
  }
  return {
    course,
    sections,
    mrpc: parsed.rules.filter((r) => r.system === "MRPC").map((r) => r.number),
    cjc: parsed.rules.filter((r) => r.system === "CJC").map((r) => r.number),
  };
}

/** The section screen's own URL: `/mpre/chapters/8/8.1.2`. */
export function sectionHref(course: string, screenId: string): string {
  return `/${course}/chapters/${screenId.split(".")[0]}/${screenId}`;
}

/* ── 7. Subsections: "Rule 1.5(e)" goes to the section that names (e). ──── */

/**
 * The subsection paths written right after a rule number, from `pos` (just
 * past the number). One path is a run of parens with nothing between them,
 * "(b)(2)" -> ["b", "2"]; paths are joined by ",", "and", ", and" or "or",
 * and "(a)–(c)" is a range, expanded when its two ends differ only in a last
 * single letter or a last number. Lower case throughout, so the Code's
 * "(C)" and a reader's "(c)" meet. Nothing after the number, or a space
 * before the first paren, gives no paths: "Rule 1.6" names no subsection.
 *
 *   "(e)"                      -> [["e"]]
 *   "(a)–(b)"                  -> [["a"], ["b"]]
 *   "(b)(2)–(b)(3)"            -> [["b","2"], ["b","3"]]
 *   "(f), (h), (i), (j)"       -> four paths
 *   "(b), (c), (d), (e), and (i)" -> five paths
 *   "(b)(2) or (3)"            -> [["b","2"], ["b","3"]]
 *   "(a)(3), (b), (c)"         -> [["a","3"], ["b"], ["c"]]
 */
export function parseSubsections(text: string, pos: number): string[][] {
  const out: string[][] = [];
  let i = pos;
  const readPath = (): string[] | null => {
    const parts: string[] = [];
    for (;;) {
      const m = /^\(([a-zA-Z0-9]+)\)/.exec(text.slice(i));
      if (!m) break;
      parts.push(m[1].toLowerCase());
      i += m[0].length;
    }
    return parts.length ? parts : null;
  };
  let lead: string[] | null = null;
  for (let guard = 0; guard < 40; guard++) {
    const read = readPath();
    if (!read) break;
    const first: string[] = lead ? underLead(lead, read) : read;
    lead ??= first;
    const dash = /^\s*[–-]\s*(?=\()/.exec(text.slice(i));
    if (dash) {
      i += dash[0].length;
      const last = readPath();
      out.push(...expandRange(first, last && underLead(first, last)));
    } else {
      out.push(first);
    }
    const sep = /^\s*(?:,\s*and|,\s*or|,|and|or)\s*(?=\()/i.exec(text.slice(i));
    if (!sep) break;
    i += sep[0].length;
  }
  return out;
}

/**
 * A short path written after a longer one is a sibling at its own level:
 * "(b)(2) or (3)" means (b)(3), and "(b)(4)–(7)" runs to (b)(7). The level is
 * told by kind, as the Model Rules number them: a letter, then a number. So
 * a letter after "(a)(3)" is a new top-level letter ("3.3(a)(3), (b)"), and
 * a number after it stays under (a).
 */
function underLead(lead: string[], path: string[]): string[] {
  if (path.length >= lead.length) return path;
  const kind = (part: string) => (/^\d+$/.test(part) ? "n" : "a");
  for (let k = lead.length - path.length; k >= 0; k--) {
    if (kind(lead[k]) === kind(path[0])) return [...lead.slice(0, k), ...path];
  }
  return path;
}

function expandRange(a: string[], b: string[] | null): string[][] {
  if (!b) return [a];
  const same =
    a.length === b.length && a.slice(0, -1).every((part, k) => part === b[k]);
  const x = a[a.length - 1];
  const y = b[b.length - 1];
  if (same && /^[a-z]$/.test(x) && /^[a-z]$/.test(y) && y > x) {
    const out: string[][] = [];
    for (let c = x.charCodeAt(0); c <= y.charCodeAt(0); c++) {
      out.push([...a.slice(0, -1), String.fromCharCode(c)]);
    }
    return out;
  }
  if (same && /^\d+$/.test(x) && /^\d+$/.test(y) && Number(y) > Number(x)) {
    const out: string[][] = [];
    for (let n = Number(x); n <= Number(y); n++) out.push([...a.slice(0, -1), String(n)]);
    return out;
  }
  return [a, b];
}

/**
 * The subsections of one rule that a teaching section names, in its heading
 * or in the opening label of a rule box: 5.1.3 "Fee splitting with lawyers
 * outside the firm (Rule 1.5(e))" names ["e"] for Rule 1.5; 7.2.2 "(Rule
 * 1.6(b)(2)–(b)(3))" names ["b","2"] and ["b","3"] for Rule 1.6. Each path
 * is written "b.2". The screen is pre-scanned first, so a bare overlap
 * number an explicit "CJC" earlier on it confirmed reads as the Code rule,
 * as everywhere else.
 */
export function namedSubsections(
  screen: { id: string; title: string; blocks: Block[] },
  rule: string,
  canonical: { mrpc: Iterable<string>; cjc: Iterable<string> },
  opts: { only?: "heading" | "boxes" } = {},
): string[] {
  const scanner = createScanner(canonical, undefined, { chain: true });
  scanner.scan(screen.title, screen.id);
  for (const block of screen.blocks) scanner.scan(block.md, screen.id);
  const names = (text: string) =>
    scanner.scanMentions(text, screen.id).flatMap((m) =>
      m.written
        .filter(({ ref }) => ruleId(ref) === rule)
        .flatMap(({ ref, span }) => parseSubsections(text, span.start + ref.number.length)),
    );
  // A box counts only when its label OPENS with a rule reference, as for the
  // index's layer A: a "Quick review -- Rule 1.8(h)" box names a rule it
  // points away from, not one it teaches.
  const labels = screen.blocks.flatMap((b) => {
    const label = blockLabel(b);
    return label && /^(CJC\s+)?Rules?\s+/i.test(label) ? [label] : [];
  });
  // The heading does not count either when the screen is a quick review of
  // this rule: 19.4.1's heading names "Rule 1.13(a)–(b), (f), (g)", but the
  // screen under it is a "Quick review -- ... (Rule 1.13(a)–(b), (f), (g))"
  // box that says the rule is "taught fully in Chapter 9". The heading only
  // titles that review, and a link sent there would send the reader back
  // to Chapter 9 (fix round 2 of Stage 7 part 1). The quick-review box is
  // told the index's way: its label opens with "Quick review".
  const reviewed = screen.blocks.some((b) => {
    const label = blockLabel(b);
    return (
      !!label &&
      QUICK_REVIEW.test(label) &&
      scanner.scanMentions(label, screen.id).some((m) => m.refs.some((r) => ruleId(r.ref) === rule))
    );
  });
  const texts = [
    ...(opts.only === "boxes" || reviewed ? [] : [screen.title]),
    ...(opts.only === "heading" ? [] : labels),
  ];
  const out = new Set<string>();
  for (const text of texts) for (const p of names(text)) out.add(p.join("."));
  return [...out];
}

/** A box label that opens "Quick review": a short recap of a rule taught in full elsewhere. */
const QUICK_REVIEW = /^Quick review\b/i;

/**
 * Which teaching section a mention goes to. `teaching` is the rule's bold
 * list in book order; `named` says, for each of them, the subsections it
 * names (`namedSubsections`); `paths` are the subsections the mention
 * itself carries ("Rule 1.5(e)" -> ["e"]).
 *
 *  1. A section that names the mentioned subsection, or a subsection that
 *     contains it ("(b)" contains "(b)(2)"); a mention of several ("Rule
 *     8.4(b), (d) or (e)") needs a section that names every one of them.
 *     The deepest match wins, then the section naming fewest subsections of
 *     the rule (20.1.2 "(c)" before 20.1.1 "(a)–(c)" for Rule 1.15(c)),
 *     then book order.
 *  2. Else a section that names a part of the mentioned subsection
 *     ("Rule 1.8(h)" -> 12.3.1 "(Rule 1.8(h)(1))"), first in book order.
 *  3. Else, and for a mention with no subsection, the first teaching
 *     section in book order.
 *
 * With `strict` (a rule in `LETTER_ONLY_RULES`), a mention that carries a
 * subsection goes only to a section found by step 1; otherwise it gets no
 * target (`null`) and stays plain. A bare mention gets no target either.
 */
export function pickTarget(
  teaching: string[],
  named: Record<string, string[]> | undefined,
  paths: string[][],
  strict = false,
): string | null {
  if (strict && (!paths.length || !named)) return null;
  if (!named || !paths.length || teaching.length < 2) return teaching[0];
  let best: { id: string; depth: number; count: number; order: number } | null = null;
  let partial: string | null = null;
  const within = (a: string[], b: string[]) => a.length <= b.length && a.every((part, k) => part === b[k]);
  for (const [order, id] of teaching.entries()) {
    const names = (named[id] ?? []).map((n) => n.split("."));
    if (!names.length) continue;
    // How deep the section's best name for each mentioned path goes; 0 = none.
    const depths = paths.map((p) => Math.max(0, ...names.filter((q) => within(q, p)).map((q) => q.length)));
    if (depths.every((d) => d > 0)) {
      const cand = { id, depth: Math.min(...depths), count: names.length, order };
      if (
        !best ||
        cand.depth > best.depth ||
        (cand.depth === best.depth && cand.count < best.count) ||
        (cand.depth === best.depth && cand.count === best.count && cand.order < best.order)
      ) {
        best = cand;
      }
    } else if (partial === null && paths.some((p) => names.some((q) => p.length < q.length && within(p, q)))) {
      partial = id;
    }
  }
  if (strict) return best?.id ?? null;
  return best?.id ?? partial ?? teaching[0];
}

/**
 * Rules whose subsections are unrelated entries, so a mention of one goes
 * only to a section that names that very subsection, and otherwise stays
 * plain. Rule 1.0 is a list of definitions: "Rule 1.0(k)" (screened) has
 * nothing to do with 1.1.3, the first section that teaches Rule 1.0 (its
 * (f), (h), (i) and (j), the "knows" ladder), so falling back to the first
 * section sends the reader to the wrong definition (fix round 2 of Stage 7
 * part 1). A bare "Rule 1.0", "Rule 1.0, Comment [2]" included, stays plain
 * too: no section teaches the whole rule, and 1.1.3 teaches only (f), (h),
 * (i) and (j).
 */
export const LETTER_ONLY_RULES: ReadonlySet<string> = new Set(["MRPC:1.0"]);

/** The targets plus the screen being rendered, which never links to itself. */
export type RuleLinkContext = RuleLinkTargets & {
  /** The screen the text sits on: a mention of a rule it teaches stays plain. */
  hereId: string;
  /**
   * Overlap numbers an explicit "CJC" mention confirms anywhere on this
   * screen, from a pre-scan of its blocks (see `createScanner`).
   */
  cjcOnScreen: string[];
  /**
   * For a rule taught in more than one section, the subsections each of
   * those sections names (`namedSubsections`), by `ruleId` and then section
   * id. Filled by the section page for the rules its screen mentions;
   * without it every mention goes to the first teaching section.
   */
  named?: Record<string, Record<string, string[]>>;
  /**
   * The subsections this screen itself teaches, by `ruleId`: named both in
   * its heading and in one of its own rule boxes (`namedSubsections`), for
   * the rules it mentions with a subsection. A mention of one of them stays
   * plain, even when the index does not list the screen as teaching the
   * rule: 15.1.2, "The Right of Reply and Extra Prosecutorial Duties (Rule
   * 3.6(c)–(d); Rule 3.8(f))", with its box "Rule 3.6(c)–(d) and Rule
   * 3.8(f) -- ...", teaches Rule 3.8(f), so its "Rule 3.8(f)" mentions do
   * not send the reader away. Both are needed: a comparison table's label
   * alone (13.2.5, "Rule 3.3, Rule 3.6, and Rule 3.8(f) at a glance") or a
   * heading that only lists several rules (4.1.2) is not the teaching.
   */
  hereNames?: Record<string, string[]>;
};

export type LinkSpan = { start: number; end: number; href: string; ruleId: string };

/**
 * The stretches of `text` that should become links, in order, never
 * overlapping. A mention of one rule links as a whole ("Rule 1.8(a)", "CJC
 * Rule 2.11"); a mention of several ("Rules 5.5 and 5.3") links each number
 * on its own and leaves the word "Rules" plain, since the two numbers go to
 * two places. A number only a range implies ("2.13" in "2.12-2.14") has no
 * text of its own and is skipped. No link at all for a rule the screen
 * itself teaches: any section on the rule's bold list, not only the first.
 */
export function linkSpans(text: string, ctx: RuleLinkContext, scanner?: Scanner): LinkSpan[] {
  const sc =
    scanner ??
    createScanner(
      { mrpc: ctx.mrpc, cjc: ctx.cjc },
      { screenId: ctx.hereId, cjc: ctx.cjcOnScreen },
      { chain: true },
    );
  const out: LinkSpan[] = [];
  for (const m of sc.scanMentions(text, ctx.hereId)) {
    const whole = m.written.length === 1;
    for (const { ref, span } of m.written) {
      const id = ruleId(ref);
      const teaching = ctx.sections[id];
      if (!teaching?.length || teaching.includes(ctx.hereId)) continue;
      // The number parser reads one subsection paren after a number unless
      // a second sits straight against it (that is how the index has always
      // been built, and it must not change under the script). A link, though,
      // should cover the whole citation the reader sees: "Rule 3.3(a)(2)",
      // not "Rule 3.3(a)" with "(2)" hanging off it. So the link alone runs
      // on over any parens that follow directly, with no space between.
      let end = span.end;
      for (;;) {
        const more = /^\([a-zA-Z0-9]+\)/.exec(text.slice(end));
        if (!more) break;
        end += more[0].length;
      }
      const paths = parseSubsections(text, span.start + ref.number.length);
      if (paths.length && coversAll(ctx.hereNames?.[id], paths)) continue;
      const target = pickTarget(teaching, ctx.named?.[id], paths, LETTER_ONLY_RULES.has(id));
      if (!target) continue;
      out.push({
        start: whole ? m.start : span.start,
        end,
        href: sectionHref(ctx.course, target),
        ruleId: id,
      });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** True when every path is named, or sits under a name, in `names` ("b" covers "b.2"). */
function coversAll(names: string[] | undefined, paths: string[][]): boolean {
  if (!names?.length) return false;
  const split = names.map((n) => n.split("."));
  return paths.every((p) => split.some((q) => q.length <= p.length && q.every((part, k) => part === p[k])));
}
