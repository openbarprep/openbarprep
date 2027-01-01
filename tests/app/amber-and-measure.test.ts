import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The two house rules a stylesheet cannot enforce on itself.
 *
 * THE AMBER RULE (tokens.css): amber marks the thing the reader is currently
 * inside, or the single worst number on the page, and nothing else. Nothing in
 * CSS stops a later hand from painting a score, a tick or a finished state
 * amber again — every one of those had happened by the end of phase 4 — so the
 * list of places allowed to use `--sig` lives here, in full. Adding an amber
 * use means adding a line to `ALLOWED`, which is the point: it has to be a
 * decision someone took, and the diff has to show it.
 *
 * The list is keyed on the SELECTOR, not the line number, so the stylesheets
 * can be re-commented and re-ordered without touching this file; it is a
 * multiset, so a second amber declaration inside an already-allowed selector
 * fails too. A rule written as a comma-separated group is keyed once per
 * selector in it, so `.a, .b { color: var(--sig) }` cannot smuggle `.b` in
 * behind `.a`.
 *
 * ONE PAGE MEASURE: `--page` is defined once, in tokens.css, every screen with
 * an account behind it takes it, and the widths it replaced are gone. The
 * readiness meter is the same width on Today and on Progress, which is what
 * `--rail-w` and `--rail-gap` exist for.
 */

const ROOT = path.resolve(__dirname, "../..");
const APP = path.join(ROOT, "src/app");
const STYLES = path.join(APP, "styles");
const SRC = path.join(ROOT, "src");

/** `[file, selector (or Tailwind class prefix, or `var`), token]`. */
type Use = [string, string, string];

const ALLOWED: Use[] = [
  // ── the reader's own error lines ────────────────────────────────────────
  // The one standing exception in the rule: this house has no red, so a field
  // that failed takes the deep amber.
  ["app/(auth)/RobotCheck.tsx", "text", "sig-deep"], // Stage 8 B: the robot check is not done or did not load
  ["app/(auth)/auth/confirm/page.tsx", "text", "sig-deep"], // Stage 3: a broken link
  ["app/(auth)/reset/ResetForm.tsx", "text", "sig-deep"], // Stage 3: unavailable, too many
  ["app/(auth)/reset/update/ResetUpdateForm.tsx", "text", "sig-deep"],
  ["app/(auth)/reset/update/page.tsx", "text", "sig-deep"], // Stage 4b: unavailable
  ["app/(auth)/sign-in/ResendBox.tsx", "text", "sig-deep"], // Stage 3
  ["app/(auth)/sign-in/SignInForm.tsx", "text", "sig-deep"],
  ["app/(auth)/sign-up/SignUpForm.tsx", "text", "sig-deep"],
  ["app/(auth)/sign-up/SignUpForm.tsx", "text", "sig-deep"], // Stage 3: the resend's own error
  ["components/plan/EnrollmentForm.tsx", "text", "sig-deep"],
  ["components/ui/Field.tsx", "text", "sig-deep"],

  // ── where the reader is ─────────────────────────────────────────────────
  ["components/shell/Header.tsx", "bg", "sig"], // the countdown's mark
  ["components/shell/Sidebar.tsx", "bg", "sig"], // the current nav item, open
  ["components/shell/Sidebar.tsx", "bg", "sig"], // ...and collapsed
  ["section.css", '.mnav a[aria-current="page"]', "sig"],
  ["section.css", ".sec-no", "sig"], // the section being read
  ["section.css", ".secfoot-at", "sig-deep"], // how far down it
  ["exams.css", ".exam-cell-now", "sig"], // the question in hand
  ["today.css", ".segbar i.edge", "sig"], // where the meter has reached
  ["practice.css", ".run-prog-fill", "sig"], // how far into this run
  ["plan.css", ".planrow-on .plankey", "sig"], // the plan row chosen
  ["plan.css", ".planrow-on .planmk", "sig"],
  ["cards.css", ".cp-rate-on", "sig"], // the rating under the finger
  ["cards.css", ".cp-rate-on", "sig-tint"],
  ["cards.css", ".cp-rate-on .cp-hint", "sig-deep"],
  ["cards.css", ".cp-rate-on .cp-key", "sig-deep"],
  ["cards.css", ".cp-rate:active", "sig"], // ...by mouse
  ["cards.css", ".cp-rate:active", "sig-tint"],
  ["cards.css", ".cp-rate:active .cp-hint", "sig-deep"],
  ["cards.css", ".cp-rate:active .cp-key", "sig-deep"],
  ["exams.css", ".exam-link:hover", "sig"], // the link under the pointer
  ["exams.css", ".exres-order:hover", "sig"],
  ["practice.css", ".qp-note-link:hover", "sig"],
  ["public.css", ".homego a:hover", "sig"],
  ["plan.css", ".planrow:has(.planradio:focus-visible)", "sig"],
  ["tokens.css", ":focus-visible", "sig"],
  // The product pages (phase 5): the section the contents rail says the
  // reader is inside, and the review-sheet row they jumped to by `:target`.
  ["products.css", ".prod-toc li[data-here]", "sig"],
  ["products.css", ".prod-toc li[data-here]::before", "sig-deep"],
  ["products.css", ".ri-list > li:target", "sig-tint"], // the row, and the
  ["products.css", ".ri-list > li:target", "sig-tint"], // two shadows that
  ["products.css", ".ri-list > li:target", "sig-tint"], // carry it to the bleed

  // ── the worst thing on the page ─────────────────────────────────────────
  ["today.css", ".tcard-sig", "sig"], // misses to fix
  ["progress.css", ".prg-pct-weak", "sig-deep"], // the weakest subject
  ["practice.css", ".run-rail-miss", "sig-deep"], // misses in this run
  ["exams.css", ".exres-over", "sig-deep"], // the paper ran over time
  ["exams.css", ".exres-q-missed", "sig"], // the questions missed
  ["exams.css", ".exam-cell-miss", "sig"], // ...and their cells in the grid
  ["practice.css", ".qp-row-chosen-wrong", "sig-tint"], // the wrong answer given
  ["practice.css", ".qp-row-chosen-wrong .qp-ltr", "sig"],
  // The letter and the "Your answer" mark used to be `--sig-deep` ON the
  // tint, which measures 4.41:1. Both are `--ink` now: see tokens.css.
  ["practice.css", ".qp-eb-chosen", "sig"], // and why it was wrong
  ["reader.css", ".label-trap", "sig-deep"], // the trap in this passage
  ["reader.css", ".reader .mlabel-trap", "sig-deep"],
  ["products.css", ".open-one-bar", "sig"], // the heaviest of the twelve bands

  // ── the tokens themselves ───────────────────────────────────────────────
  ["tokens.css", "@theme inline", "sig"],
  ["tokens.css", "@theme inline", "sig-deep"],
  ["tokens.css", "@theme inline", "sig-tint"],
];

/** Every stylesheet the app ships: the split files and the one that imports them. */
function cssFiles(): { name: string; file: string }[] {
  const split = readdirSync(STYLES)
    .filter((f) => f.endsWith(".css"))
    .sort()
    .map((name) => ({ name, file: path.join(STYLES, name) }));
  return [
    { name: "globals.css", file: path.join(APP, "globals.css") },
    ...split,
  ];
}

/** Every file of any kind under a directory, at any depth. */
function everyFile(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...everyFile(full));
    else out.push(full);
  }
  return out;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

const read = (file: string) => readFileSync(file, "utf8");
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/**
 * Every declaration in a stylesheet, with the selectors that own it.
 *
 * A hand-rolled walk rather than a parser dependency: it needs to survive
 * multi-line preludes (`.a:active,\n.a-on {`) and at-rule nesting (`@media`,
 * `@theme`), and nothing else. The owner of a declaration is the innermost
 * open block, so a declaration inside `@media { .x { } }` belongs to `.x` and
 * one inside `@theme inline { }` belongs to the at-rule.
 */
function declarations(css: string): { selectors: string[]; text: string }[] {
  const out: { selectors: string[]; text: string }[] = [];
  const stack: string[][] = [];
  let buffer = "";
  for (const ch of stripComments(css)) {
    if (ch === "{") {
      stack.push(
        buffer
          .split(",")
          .map((s) => s.replace(/\s+/g, " ").trim())
          .filter(Boolean),
      );
      buffer = "";
    } else if (ch === "}") {
      if (buffer.trim() && stack.length)
        out.push({ selectors: stack[stack.length - 1], text: buffer });
      stack.pop();
      buffer = "";
    } else if (ch === ";") {
      if (stack.length) out.push({ selectors: stack[stack.length - 1], text: buffer });
      buffer = "";
    } else buffer += ch;
  }
  return out;
}

/** Every `var(--sig*)` and `*-sig*` class in the app, with what it is on. */
function amberUses(): Use[] {
  const uses: Use[] = [];
  for (const { name, file } of cssFiles())
    for (const { selectors, text } of declarations(read(file)))
      for (const m of text.matchAll(/var\(\s*--(sig(?:-deep|-tint)?)\s*\)/g))
        for (const selector of selectors.length ? selectors : [""])
          uses.push([name, selector, m[1]]);

  for (const file of sourceFiles(SRC)) {
    if (file.startsWith(STYLES)) continue;
    const rel = path.relative(SRC, file);
    const text = read(file);
    // `text-sig-deep`, `bg-sig` — the Tailwind colours off the theme.
    for (const m of text.matchAll(
      /\b(text|bg|border|ring|fill|stroke|decoration|outline)-(sig(?:-deep|-tint)?)\b/g,
    ))
      uses.push([rel, m[1], m[2]]);
    // `style={{ color: "var(--sig)" }}` and `bg-[var(--sig)]` — the two ways
    // round the theme, both of which a class-name scan alone would miss.
    for (const m of text.matchAll(/var\(\s*--(sig(?:-deep|-tint)?)\s*\)/g))
      uses.push([rel, "var", m[1]]);
  }
  return uses;
}

const key = (u: Use) => u.join(" · ");

describe("the amber rule", () => {
  it("is written at the top of tokens.css, above the values", () => {
    const tokens = read(path.join(STYLES, "tokens.css"));
    expect(tokens).toContain(
      "Amber marks the thing the reader is currently inside, or the single worst\n     number on the page, and nothing else.",
    );
    expect(tokens.indexOf("THE AMBER RULE")).toBeLessThan(
      tokens.indexOf("--sig:#"),
    );
  });

  it("names the one exception it makes, so it is not discovered", () => {
    // Five forms print an error line in the deep amber. The palette has no
    // red; the rule says so rather than leaving five silent breaches.
    expect(read(path.join(STYLES, "tokens.css"))).toMatch(
      /exception[\s\S]{0,120}error line[\s\S]{0,120}no red/,
    );
  });

  it("keeps the contrast ratios the two values were chosen for", () => {
    const tokens = read(path.join(STYLES, "tokens.css"));
    expect(tokens).toContain("--sig:#c2841a");
    expect(tokens).toContain("--sig-deep:#9a6710");
    expect(tokens).toContain("--sig-deep:#e0a43a");
    // The comments state these; if a value moves, the comment has lied.
    for (const ratio of ["4.86:1", "8.58:1", "3.18:1", "5.94:1", "3.89:1"])
      expect(tokens).toContain(ratio);
  });

  it("is used in exactly the places the allow-list names", () => {
    const found = amberUses().map(key).sort();
    const allowed = ALLOWED.map(key).sort();
    // Printed as two sorted lists so a failure names the line to add or drop.
    expect(found).toEqual(allowed);
  });

  it("paints no score, no finished state and no tick-that-went-right", () => {
    const found = new Set(amberUses().map(key));
    for (const gone of [
      "exams.css · .exam-mark · sig-deep", // hub "2 of 60" / "in progress"
      "exams.css · .exres-n · sig", // the results score
      "practice.css · .run-score-n · sig", // the end-of-run score
      "practice.css · .prac-prog-fill · sig", // eight bars down the hub
      "practice.css · .prac-done · sig-deep", // a round already finished
      "practice.css · .qp-tick · sig", // the tick on the right answer
      "practice.css · .qp-row-correct .qp-ltr · sig",
      "progress.css · .prg-cond-done .prg-cond-mark · sig", // a condition met
      "today.css · .tick-set · sig", // a block already ticked
      "map.css · .tick input:checked · sig", // a checklist line ticked
    ])
      expect(found.has(gone)).toBe(false);
  });

  it("never gives a hovered empty box the colour of a ticked one", () => {
    // They both read `--ink` for a moment, and the only difference between a
    // box you are pointing at and a box you have ticked was the mark inside.
    const map = read(path.join(STYLES, "map.css"));
    const border = (selector: string) =>
      declarations(map)
        .filter((d) => d.selectors.includes(selector))
        .map((d) => d.text)
        .join(" ")
        .match(/border-color:\s*var\(--([a-z0-9]+)\)/)?.[1];
    expect(border(".tick:hover input")).toBe("g600");
    expect(border(".tick input:checked")).toBe("ink");
  });
});

describe("one page measure", () => {
  const tokens = () => read(path.join(STYLES, "tokens.css"));

  it("defines --page once, in tokens.css", () => {
    const definitions = cssFiles()
      .filter(({ file }) => /--page\s*:/.test(stripComments(read(file))))
      .map(({ name }) => name);
    expect(definitions).toEqual(["tokens.css"]);
    expect(stripComments(tokens())).toMatch(/--page\s*:\s*1060px\s*;/);
  });

  it("defines the rail beside it, so the meter can be one width", () => {
    const stripped = stripComments(tokens());
    expect(stripped).toMatch(/--rail-w\s*:\s*288px\s*;/);
    expect(stripped).toMatch(/--rail-gap\s*:\s*48px\s*;/);
  });

  it("leaves no stylesheet carrying the widths --page replaced", () => {
    const offenders = cssFiles()
      .filter(({ file }) => /\b(1020px|1088px)\b/.test(stripComments(read(file))))
      .map(({ name }) => name);
    expect(offenders).toEqual([]);
  });

  it("gives every signed-in wrapper the same measure", () => {
    const wrappers = [
      ".today",
      ".prgwrap",
      ".mapwrap", // the exams hub, the practice hub, the chapter map
      ".cardswrap",
      ".misswrap",
      ".runwrap", // a run, an exam and a results page
    ];
    const widths = new Map<string, string[]>();
    for (const { file } of cssFiles())
      for (const { selectors, text } of declarations(read(file))) {
        const m = text.match(/^\s*max-width:\s*(.+)$/);
        if (!m) continue;
        for (const s of selectors)
          widths.set(s, [...(widths.get(s) ?? []), m[1].trim()]);
      }
    for (const wrapper of wrappers)
      expect([wrapper, widths.get(wrapper)]).toEqual([wrapper, ["var(--page)"]]);
  });

  it("caps the readiness meter at the page less the rail, and nowhere at 560", () => {
    const capped = declarations(read(path.join(STYLES, "today.css"))).filter(
      (d) => d.selectors.includes(".rdy") && /max-width/.test(d.text),
    );
    expect(capped).toHaveLength(1);
    expect(capped[0].text.replace(/\s+/g, " ").trim()).toBe(
      "max-width: calc(var(--page) - var(--rail-w) - var(--rail-gap))",
    );
    // Today's left column is that same subtraction, so the two agree.
    const tgrid = declarations(read(path.join(STYLES, "today.css")))
      .filter((d) => d.selectors.includes(".tgrid"))
      .map((d) => d.text.replace(/\s+/g, " ").trim());
    expect(tgrid).toContain("grid-template-columns: minmax(0, 1fr) var(--rail-w)");
    expect(tgrid).toContain("gap: var(--rail-gap)");
    // The 560px cap that made Progress draw a different meter is gone, and
    // not only from the rule it was written in.
    for (const { name, file } of cssFiles())
      for (const { selectors, text } of declarations(read(file)))
        if (selectors.some((s) => s.includes(".rdy")))
          expect([name, text.includes("560px")]).toEqual([name, false]);
  });

  it("lets the runner's card take what the page leaves, not a width of its own", () => {
    // 1088 was 760 + 280 + 48 — the sum of the tracks. Under `--page` a fixed
    // 760 card no longer fits beside its rail, so the track is `1fr`.
    const desktop = declarations(read(path.join(STYLES, "practice.css")))
      .filter((d) => d.selectors.includes(".run"))
      .map((d) => d.text.replace(/\s+/g, " ").trim());
    expect(desktop).toContain(
      "grid-template-columns: minmax(0, 1fr) clamp(240px, 19vw, 280px)",
    );
    expect(desktop.join(" ")).not.toContain("minmax(0, 760px)");
  });
});

/**
 * THE SMALL-TYPE FLOOR.
 *
 * The house sets its labels in mono at 10-13px, which is where the grey ramp
 * stops being a matter of taste: `--g500` is 3.95:1 on paper and `--g400` is
 * 2.5:1, both under WCAG's 4.5:1 for text that is neither 24px nor 18.66px
 * bold. `--g600` is 5.74:1 and still reads a step behind the ink beside it, so
 * it is the floor for anything small enough to be read as a word.
 *
 * Best-effort by construction: it can only see a colour and a size written in
 * the SAME rule, which is how this house writes them. A label that inherits
 * its size from a parent (`.subj-band` inside `.subj-h`) has to be caught by
 * eye — the ratios are in the comments there.
 */
/**
 * Every rule in one stylesheet that sets small type in a grey under the floor.
 *
 * Pulled out of the test body so the walker can be pointed at a string as well
 * as at a file — which is what the self-check below does. A test that only ever
 * runs over clean stylesheets proves the stylesheets are clean OR that the
 * walker sees nothing; running it over a planted violation tells the two apart.
 */
function smallTypeOffenders(name: string, css: string): string[] {
  const offenders: string[] = [];
  // `declarations` hands every declaration of one block the SAME selector
  // array, so the array itself is the key that groups a rule back together.
  const rules = new Map<string[], string[]>();
  for (const { selectors, text } of declarations(css))
    rules.set(selectors, [...(rules.get(selectors) ?? []), text]);
  for (const [selectors, texts] of rules) {
    const body = texts.join(";");
    const size = /font-size:\s*(\d+(?:\.\d+)?)px/.exec(body);
    if (!size || Number(size[1]) > 13) continue;
    // `color:`, not `border-color:` or `background-color:`: a hairline may
    // be as faint as it likes.
    const grey = /(?:^|[^-\w])color:\s*var\(--(g500|g400)\)/.exec(body);
    if (grey)
      offenders.push(
        `${name} · ${selectors.join(", ")} · ${size[1]}px · --${grey[1]}`,
      );
  }
  return offenders;
}

describe("the small-type floor", () => {
  it("pairs no font-size at or under 13px with --g500 or --g400", () => {
    const offenders = cssFiles().flatMap(({ name, file }) =>
      smallTypeOffenders(name, read(file)),
    );
    expect(offenders).toEqual([]);
  });

  it("catches a planted violation, so an empty list means something", () => {
    const planted = `
      .fixture-label {
        font-family: var(--mono);
        font-size: 11px;
        color: var(--g500);
      }
    `;
    expect(smallTypeOffenders("fixture.css", planted)).toEqual([
      "fixture.css · .fixture-label · 11px · --g500",
    ]);
  });

  it("catches one written across a group and a nested at-rule", () => {
    // The two shapes the hand-rolled walk exists for: a comma-separated
    // prelude, and a rule inside `@media`. Both have to reach the offender.
    const grouped = `.a, .b { font-size: 13px; color: var(--g400) }`;
    expect(smallTypeOffenders("fixture.css", grouped)).toEqual([
      "fixture.css · .a, .b · 13px · --g400",
    ]);
    const nested = `@media (min-width: 60rem) { .c { font-size: 10px; color: var(--g500) } }`;
    expect(smallTypeOffenders("fixture.css", nested)).toEqual([
      "fixture.css · .c · 10px · --g500",
    ]);
  });

  it("lets through what it is meant to let through", () => {
    // 14px in the same grey is over the floor; a hairline and a background in
    // it at any size are not text; and `--g600` is the floor itself.
    const clean = `
      .fixture-body { font-size: 14px; color: var(--g500) }
      .fixture-line { font-size: 10px; border-color: var(--g400) }
      .fixture-fill { font-size: 11px; background-color: var(--g500) }
      .fixture-ok { font-size: 11px; color: var(--g600) }
    `;
    expect(smallTypeOffenders("fixture.css", clean)).toEqual([]);
  });
});

/**
 * THE AMBER VALUES ARE WRITTEN ONCE.
 *
 * `--sig` is a token so that changing the amber is one edit in one file. A raw
 * `#c2841a` pasted into a component or a second stylesheet is invisible to the
 * allow-list above — it is not a `var(--sig)`, so nothing counts it — and it
 * does not follow the dark theme, which repaints `--sig-deep` and `--sig-tint`
 * at different values. Both failures look fine on the screen the author had
 * open. tokens.css is the one file allowed to write the literals, because that
 * is where they are defined.
 */
describe("the amber literals", () => {
  // Not `g`: a lastIndex carried between files would skip one.
  const LITERAL = /#(?:c2841a|9a6710|e0a43a|fbf3e4)\b/i;
  const TOKENS = path.join(STYLES, "tokens.css");

  it("appear nowhere under src but tokens.css", () => {
    const guilty = everyFile(SRC)
      .filter((file) => file !== TOKENS)
      .filter((file) => LITERAL.test(read(file)))
      .map((file) => path.relative(ROOT, file));
    expect(guilty).toEqual([]);
  });

  it("are all still in tokens.css, so the scan is looking for live values", () => {
    const tokens = read(TOKENS);
    for (const value of ["#c2841a", "#9a6710", "#e0a43a", "#fbf3e4"])
      expect(tokens.toLowerCase()).toContain(value);
  });

  it("reads uppercase and mixed case the same way", () => {
    // A pasted hex arrives in whatever case the picker gave it.
    for (const written of ["#C2841A", "#9A6710", "#E0a43A", "#FBF3E4"])
      expect(LITERAL.test(`color: ${written};`)).toBe(true);
    expect(LITERAL.test("color: #c2841b;")).toBe(false);
  });
});
