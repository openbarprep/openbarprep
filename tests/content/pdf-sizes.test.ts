import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** The Downloads page prints these numbers, and cannot measure the files itself. */
describe("sizes.json", () => {
  it("holds the real size of every PDF, and nothing else", () => {
    const dir = join("courses", "mpre", "files");
    const real = Object.fromEntries(
      readdirSync(dir)
        .filter((f) => f.endsWith(".pdf"))
        .map((f) => [f, statSync(join(dir, f)).size]),
    );
    expect(Object.keys(real)).toHaveLength(10);
    expect(JSON.parse(readFileSync(join(dir, "sizes.json"), "utf8"))).toEqual(real);
  });
});
