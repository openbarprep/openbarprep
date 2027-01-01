import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import GlobalError from "@/app/global-error";

describe("the last-resort error page", () => {
  const html = renderToStaticMarkup(
    <GlobalError error={new Error("boom")} reset={() => {}} />,
  );

  it("brings its own document, since it replaces the root layout", () => {
    expect(html).toMatch(/^<html lang="en"><head><title>Something went wrong<\/title><\/head><body/);
  });

  it("says one sentence and offers a way out, without the broken router", () => {
    expect(html).toContain("Something went wrong.");
    expect(html).toContain("Try again");
    expect(html).toContain('<a href="/"');
  });

  it("never shows the error's own text to the reader", () => {
    expect(html).not.toContain("boom");
  });
});
