/**
 * The analytics beacon, both ways.
 *
 * The state that matters is the one every dev server, every CI run and every
 * reader of a site whose owner has not made a Cloudflare Web Analytics site
 * is in: no token, and therefore no script tag at all. A beacon that shipped
 * with an empty token would be a request to a third party on every page load
 * that measured nothing.
 */

import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Analytics } from "@/components/site/Analytics";

describe("with no token", () => {
  it("renders nothing", () => {
    expect(renderToStaticMarkup(<Analytics token={undefined} />)).toBe("");
  });

  it("renders nothing for an empty string either", () => {
    // An unset variable in a `.env` file reads as "" rather than undefined,
    // which is the likelier of the two ways to have no token.
    expect(renderToStaticMarkup(<Analytics token="" />)).toBe("");
  });
});

describe("with a token", () => {
  const out = renderToStaticMarkup(<Analytics token="abc123" />);

  it("loads Cloudflare's beacon, deferred", () => {
    expect(out).toContain("https://static.cloudflareinsights.com/beacon.min.js");
    expect(out).toContain("defer");
  });

  it("carries the token as the beacon's JSON attribute", () => {
    const attr = /data-cf-beacon="([^"]*)"/.exec(out)?.[1];
    expect(attr).toBeTruthy();
    // The attribute is HTML-escaped in the markup, so the quotes come back as
    // entities; what is under test is that it parses to the token.
    const json = attr!.replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
    expect(JSON.parse(json)).toEqual({ token: "abc123" });
  });
});

describe("the default token", () => {
  it("is the build environment's variable", () => {
    // Read as the whole expression, which is the literal text Next replaces
    // at build time. The suite runs with it unset, so the default is nothing
    // and the component renders nothing.
    expect(process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN).toBeFalsy();
    expect(renderToStaticMarkup(<Analytics />)).toBe("");
  });
});
