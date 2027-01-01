import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import { SECURITY_HEADERS } from "@/lib/security-headers";

/** `public/_headers` as Cloudflare reads it: path lines, then indented `Name: value` lines. */
function parseHeadersFile(text: string): Map<string, { key: string; value: string }[]> {
  const rules = new Map<string, { key: string; value: string }[]>();
  let current: { key: string; value: string }[] | null = null;
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      current = [];
      rules.set(line.trim(), current);
      continue;
    }
    const at = line.indexOf(":");
    current!.push({ key: line.slice(0, at).trim(), value: line.slice(at + 1).trim() });
  }
  return rules;
}

describe("security headers", () => {
  it("the worker sends the list on every path", async () => {
    const rules = await nextConfig.headers!();
    expect(rules).toEqual([{ source: "/:path*", headers: [...SECURITY_HEADERS] }]);
  });

  it("the fixed files Cloudflare serves get the same list from public/_headers", () => {
    const rules = parseHeadersFile(readFileSync("public/_headers", "utf8"));
    expect([...rules.keys()]).toEqual(["/*", "/_next/static/*", "/files/*", "/diagrams/*"]);
    expect(rules.get("/*")).toEqual([...SECURITY_HEADERS]);
  });

  // F4-06. Cloudflare applies every rule whose path matches and joins a
  // header named twice with a comma, so the cache rules must hold
  // Cache-Control and nothing else: a security header repeated there would
  // reach the browser as "DENY, DENY".
  describe("how long the fixed files are kept (F4-06)", () => {
    const rules = parseHeadersFile(readFileSync("public/_headers", "utf8"));
    /** Cloudflare's `_headers` paths: `*` matches anything, including slashes. */
    const matches = (rule: string, path: string) =>
      new RegExp(`^${rule.split("*").map((p) => p.replace(/[.?+^$()[\]{}|\\]/g, "\\$&")).join(".*")}$`).test(path);
    /** Every header a path gets, the way Cloudflare merges the rules. */
    const headersFor = (path: string) => {
      const out = new Map<string, string[]>();
      for (const [rule, list] of rules)
        if (matches(rule, path))
          for (const { key, value } of list) out.set(key, [...(out.get(key) ?? []), value]);
      return out;
    };

    it("Next's own files: a year, immutable (their names change with their content)", () => {
      expect(rules.get("/_next/static/*")).toEqual([
        { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
      ]);
    });

    it("the PDFs and the diagrams: a day (their names stay when they are rebuilt)", () => {
      for (const rule of ["/files/*", "/diagrams/*"])
        expect(rules.get(rule)).toEqual([{ key: "Cache-Control", value: "public, max-age=86400" }]);
    });

    it("every fixed file still gets every security header exactly once", () => {
      for (const path of [
        "/_next/static/chunks/main-abc.js",
        "/_next/static/media/33553e7595b74ccf-s.p.woff2",
        "/files/mpre/01-BOOK.pdf",
        "/diagrams/mpre/disputed-funds-bar.svg",
        "/favicon.ico",
      ]) {
        const got = headersFor(path);
        for (const { key, value } of SECURITY_HEADERS) expect(got.get(key)).toEqual([value]);
        expect((got.get("Cache-Control") ?? []).length).toBeLessThanOrEqual(1);
      }
    });

    it("no page the worker draws matches a cache rule", () => {
      for (const path of ["/", "/mpre/chapters", "/mpre/chapters/1/1.1.1", "/sign-in", "/mpre/today", "/api/prefs"])
        expect(headersFor(path).has("Cache-Control")).toBe(false);
    });
  });

  it("does not announce Next.js", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it("keeps HSTS a year, this domain only, and enforces the content policy", () => {
    const byName = new Map(SECURITY_HEADERS.map((h) => [h.key, h.value]));
    expect(byName.get("Strict-Transport-Security")).toBe("max-age=31536000");
    expect(byName.has("Content-Security-Policy-Report-Only")).toBe(false);
    expect(byName.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(byName.get("Content-Security-Policy")).not.toContain("unsafe-eval");
  });

  it("allows Cloudflare's robot check: its script and its frame, nothing more", () => {
    const csp = new Map(SECURITY_HEADERS.map((h) => [h.key, h.value])).get(
      "Content-Security-Policy",
    )!;
    const widget = readFileSync("src/lib/turnstile-widget.ts", "utf8");
    expect(widget).toContain("https://challenges.cloudflare.com/turnstile/v0/api.js");
    const directive = (name: string) =>
      csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";
    expect(directive("script-src")).toContain("https://challenges.cloudflare.com");
    expect(directive("frame-src")).toBe("frame-src 'self' https://challenges.cloudflare.com");
    // Nowhere else: not as a place to send data, a style, an image or a form.
    for (const name of ["connect-src", "style-src", "img-src", "font-src", "form-action", "default-src"])
      expect(directive(name), name).not.toContain("challenges.cloudflare.com");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("allows Cloudflare's visit counter, the one outside script the site loads besides the robot check", () => {
    const csp = new Map(SECURITY_HEADERS.map((h) => [h.key, h.value])).get(
      "Content-Security-Policy",
    )!;
    const analytics = readFileSync("src/components/site/Analytics.tsx", "utf8");
    expect(analytics).toContain("https://static.cloudflareinsights.com/beacon.min.js");
    expect(csp).toContain("script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com");
    expect(csp).toContain("connect-src 'self' https://cloudflareinsights.com");
  });
});
