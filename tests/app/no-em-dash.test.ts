import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * No em dash in anything a reader is served.
 *
 * The house rule, and it is not a stylistic preference: a screen reader gives
 * an em dash a pause of no stated length, so a name like "Try again — Mark
 * Exam strategy done" is read as two fragments with a hole between them. A
 * colon says what the dash was standing in for. In body copy the same dash is
 * an author's tic the book's own style guide has already ruled out, and it
 * shipped twice before anything looked for it.
 *
 * Comments are exempt: every explanation in `src/` uses them, and so does
 * this one. So are regular-expression literals — `Blocks.tsx` carries three
 * that MATCH the em dashes in the book's markdown, which is the opposite of
 * printing one.
 *
 * Which means the scan has to know the difference between a `//` that starts
 * a comment and a `//` inside a string, and between a `/` that opens a regex
 * and one that divides. A substring search cannot; a tokenizer can, so this
 * is a small one. It blanks what it removes rather than deleting it, so a
 * reported line number is the line number in the file.
 */

const ROOTS = ["src/components", "src/app"];
const EXT = /\.tsx?$/;

/** Every .ts/.tsx file under a directory, recursively. */
function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return walk(path);
    return EXT.test(e.name) ? [path] : [];
  });
}

/**
 * Does a `/` here open a regular expression, or divide?
 *
 * The same test a parser makes: look back at the last character that is not
 * whitespace. After a value — a name, a number, a closing bracket — a slash
 * divides. After an operator, a comma, an opening bracket, or nothing at all,
 * it opens a regex. `)` is called division, which is wrong for `if (x) /re/`
 * and right for `(a + b) / 2`; the second is the one that occurs.
 */
function opensRegex(out: string[], i: number): boolean {
  for (let k = i - 1; k >= 0; k--) {
    const c = out[k];
    if (c === " " || c === "\n" || c === "\t") continue;
    return !/[A-Za-z0-9_$)\]]/.test(c);
  }
  return true;
}

/**
 * The source with everything that is not served blanked out.
 *
 * One pass, one state machine, and every removed character replaced by a
 * space — newlines are always kept — so the result is the same shape as the
 * file and `served(src).split("\n")[n]` is the file's line `n`.
 */
export function served(src: string): string {
  const out: string[] = [];
  /** Blank a character, but never a newline: lines must not merge. */
  const blank = (c: string) => out.push(c === "\n" ? "\n" : " ");
  // Where a template literal's `${` left off, so `}` knows to go back into it.
  const tpl: number[] = [];
  let i = 0;

  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];

    if (c === "/" && next === "/") {
      while (i < src.length && src[i] !== "\n") blank(src[i++]);
      continue;
    }
    if (c === "/" && next === "*") {
      blank(src[i++]);
      blank(src[i++]);
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/"))
        blank(src[i++]);
      if (i < src.length) {
        blank(src[i++]);
        blank(src[i++]);
      }
      continue;
    }
    if (c === '"' || c === "'") {
      out.push(src[i++]);
      while (i < src.length && src[i] !== c && src[i] !== "\n") {
        if (src[i] === "\\") out.push(src[i++]);
        if (i < src.length) out.push(src[i++]);
      }
      if (i < src.length && src[i] === c) out.push(src[i++]);
      continue;
    }
    if (c === "`") {
      out.push(src[i++]);
      while (i < src.length) {
        if (src[i] === "\\") {
          out.push(src[i++]);
          if (i < src.length) out.push(src[i++]);
          continue;
        }
        if (src[i] === "$" && src[i + 1] === "{") {
          out.push(src[i++]);
          out.push(src[i++]);
          tpl.push(1);
          break;
        }
        if (src[i] === "`") {
          out.push(src[i++]);
          break;
        }
        out.push(src[i++]);
      }
      continue;
    }
    if (c === "}" && tpl.length) {
      tpl.pop();
      out.push(src[i++]);
      // Back into the template the `${` interrupted.
      while (i < src.length) {
        if (src[i] === "\\") {
          out.push(src[i++]);
          if (i < src.length) out.push(src[i++]);
          continue;
        }
        if (src[i] === "$" && src[i + 1] === "{") {
          out.push(src[i++]);
          out.push(src[i++]);
          tpl.push(1);
          break;
        }
        if (src[i] === "`") {
          out.push(src[i++]);
          break;
        }
        out.push(src[i++]);
      }
      continue;
    }
    if (c === "/" && opensRegex(out, out.length)) {
      // A regex literal never crosses a line, so a `/` with no partner on
      // this line was division after all and is left where it is.
      let j = i + 1;
      let closed = false;
      let cls = false;
      for (; j < src.length && src[j] !== "\n"; j++) {
        if (src[j] === "\\") {
          j++;
          continue;
        }
        if (src[j] === "[") cls = true;
        else if (src[j] === "]") cls = false;
        else if (src[j] === "/" && !cls) {
          closed = true;
          break;
        }
      }
      if (closed) {
        while (i <= j) blank(src[i++]);
        while (i < src.length && /[gimsuy]/.test(src[i])) blank(src[i++]);
        continue;
      }
    }
    out.push(src[i++]);
  }
  return out.join("");
}

/** `line:text` for every em dash left in what is served. */
export function scan(src: string): { line: number; text: string }[] {
  return served(src)
    .split("\n")
    .flatMap((line, i) =>
      line.includes("—") ? [{ line: i + 1, text: line.trim() }] : [],
    );
}

describe("the em dash", () => {
  it("appears nowhere a reader is served", () => {
    const hits = ROOTS.flatMap(walk).flatMap((file) =>
      scan(readFileSync(file, "utf8")).map((h) => `${file}:${h.line}: ${h.text}`),
    );
    expect(hits).toEqual([]);
  });

  // The scan is worth nothing if it cannot see the thing it is for, so it is
  // shown every shape of that thing.
  describe("what it must flag", () => {
    const flags = (src: string) => scan(src).length;

    it("the line this test was written for", () => {
      expect(flags('  <span className="sr-only"> — {label}</span>')).toBe(1);
    });

    // The gap the re-review found: a `//` inside a string is not a comment,
    // and blanking the rest of that line hid the dash after it.
    it("a dash after a `//` that is inside a string", () => {
      expect(flags('const s = "a // b — c";')).toBe(1);
      expect(flags("const s = 'a // b — c';")).toBe(1);
      expect(flags("const s = `a // b — c`;")).toBe(1);
      expect(flags('<a href="https://x.test">A — B</a>')).toBe(1);
    });

    it("a dash in a template, and in one interrupted by a hole", () => {
      expect(flags("const s = `${a} — ${b}`;")).toBe(1);
      expect(flags("const s = `${a / 2} — done`;")).toBe(1);
    });

    it("a dash after a division that is not a regex", () => {
      expect(flags('const half = total / 2;\nconst dash = "—";')).toBe(1);
      expect(flags('const r = (a + b) / 2, s = "—";')).toBe(1);
    });

    it("a dash in plain JSX text", () => {
      expect(flags("      <p>Saved — for now.</p>")).toBe(1);
    });
  });

  describe("what it must let through", () => {
    const flags = (src: string) => scan(src).length;

    it("a comment, of either kind", () => {
      expect(flags("  // an em dash — in prose")).toBe(0);
      expect(flags("  {/* an em dash — in JSX */}")).toBe(0);
      expect(flags("/**\n * an em dash — in a doc block\n */")).toBe(0);
    });

    it("a regular expression that matches one", () => {
      expect(flags("const R = /^\\*\\*[—–-]\\s*/;")).toBe(0);
      expect(flags("const R = /^\\*\\*\\s*Mnemonic\\s*[—–:-]\\s*([^*:]+?)\\s*:?\\*\\*/;")).toBe(0);
      // A `/` inside a character class does not close the literal.
      expect(flags("const R = /[/—]/g;")).toBe(0);
    });
  });

  // A block comment used to be deleted rather than blanked, so every line
  // after one was reported several lines early — which is worse than no line
  // number, because it points at innocent code.
  it("reports the line the dash is actually on", () => {
    const src = [
      "/**",
      " * A doc block, four lines long,",
      " * with an em dash — in it.",
      " */",
      "const a = 1;",
      '        <span className="sr-only"> — {label}</span>',
    ].join("\n");
    expect(scan(src)).toEqual([
      { line: 6, text: '<span className="sr-only"> — {label}</span>' },
    ]);
  });

  // The same claim against the real file: put the dash back where round 1
  // took it from, and the line reported is the line it is on. The file's own
  // doc block has three em dashes in it above that line, so this is also the
  // proof that a comment's dash is neither reported nor counted as the line.
  it("reports the true line of the file it was written for", () => {
    const file = "src/components/plan/DoneTick.tsx";
    const src = readFileSync(file, "utf8");
    const fixed = '<span className="sr-only">: {label}</span>';
    expect(src).toContain(fixed);
    const broken = '<span className="sr-only"> — {label}</span>';
    const was = src.replace(fixed, broken);
    // The file really does carry em dashes in its prose above the span.
    const lines = was.split("\n");
    expect(lines.filter((l) => l.includes("—")).length).toBeGreaterThan(1);

    const hits = scan(was);
    expect(hits).toHaveLength(1);
    expect(hits[0].line).toBe(lines.findIndex((l) => l.includes(broken)) + 1);
  });
});
