import { describe, expect, it } from "vitest";
import { smartQuotes } from "../../scripts/pdf/typography";

describe("smartQuotes", () => {
  it("opens a quote that opens bold or italic text", () => {
    expect(smartQuotes('- **"Tribunal"** includes courts')).toBe("- **“Tribunal”** includes courts");
    expect(smartQuotes('(*"Matter"* and "x")')).toBe("(*“Matter”* and “x”)");
    expect(smartQuotes("**'Knows'** means")).toBe("**‘Knows’** means");
  });

  it("still closes a quote at the end of bold text, and leaves apostrophes alone", () => {
    expect(smartQuotes('He said **"stop."** Then "go".')).toBe("He said **“stop.”** Then “go”.");
    expect(smartQuotes("the **lawyer's** duty")).toBe("the **lawyer’s** duty");
    expect(smartQuotes('**Rule** "x"')).toBe("**Rule** “x”");
  });
});
