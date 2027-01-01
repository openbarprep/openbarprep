import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { toCanonicalHost } from "@/lib/canonical-host";

const SITE = "https://openbarprep.com";

describe("toCanonicalHost", () => {
  it("lets a request on the public address through", () => {
    expect(
      toCanonicalHost(new NextRequest(`${SITE}/mpre/today`), SITE),
    ).toBeNull();
  });

  it("sends www to the public address, keeping path and query", () => {
    const res = toCanonicalHost(
      new NextRequest("https://www.openbarprep.com/auth/callback?code=abc&next=%2Fmpre%2Ftoday"),
      SITE,
    );
    expect(res?.status).toBe(307);
    expect(res?.headers.get("location")).toBe(
      "https://openbarprep.com/auth/callback?code=abc&next=%2Fmpre%2Ftoday",
    );
  });

  it("sends the workers.dev address to the public address", () => {
    const res = toCanonicalHost(
      new NextRequest(
        "https://openbarreview-site.openbarreview-site.workers.dev/sign-up",
      ),
      SITE,
    );
    expect(res?.status).toBe(307);
    expect(res?.headers.get("location")).toBe("https://openbarprep.com/sign-up");
  });

  // F5-12: a path that starts with `//` or `/\` must stay a path on the
  // public address, never become another site's address.
  it("keeps a path starting with // on the public address", () => {
    const req = new NextRequest("https://www.openbarprep.com/x");
    // NextRequest cleans `//` itself, so the crafted path is set afterwards,
    // the way a framework that did not clean it would hand it over.
    Object.defineProperty(req.nextUrl, "pathname", { value: "//evil.example/steal" });
    const res = toCanonicalHost(req, SITE);
    const location = new URL(res!.headers.get("location")!);
    expect(location.origin).toBe(SITE);
    expect(location.pathname).toBe("//evil.example/steal");
  });

  it("keeps a path starting with /\\ on the public address", () => {
    const req = new NextRequest("https://www.openbarprep.com/x");
    Object.defineProperty(req.nextUrl, "pathname", { value: "/\\evil.example/steal" });
    const res = toCanonicalHost(req, SITE);
    const location = new URL(res!.headers.get("location")!);
    expect(location.origin).toBe(SITE);
    expect(location.host).toBe("openbarprep.com");
  });

  it("the old way of building the address would have left the site (why the test exists)", () => {
    expect(new URL("//evil.example/steal", SITE).host).toBe("evil.example");
    expect(new URL("/\\evil.example/steal", SITE).host).toBe("evil.example");
  });

  it("ignores letter case in the host", () => {
    expect(
      toCanonicalHost(new NextRequest("https://OpenBarPrep.com/about"), SITE),
    ).toBeNull();
  });

  it("does nothing when the public address is this machine", () => {
    expect(
      toCanonicalHost(
        new NextRequest("http://127.0.0.1:8787/about"),
        "http://localhost:3000",
      ),
    ).toBeNull();
    expect(
      toCanonicalHost(
        new NextRequest("http://127.0.0.1:8787/about"),
        "https://localhost:3000",
      ),
    ).toBeNull();
  });

  it("does nothing when no usable public address is passed", () => {
    const req = new NextRequest("https://www.openbarprep.com/about");
    expect(toCanonicalHost(req, "")).toBeNull();
    expect(toCanonicalHost(req, "openbarprep.com")).toBeNull();
  });
});

// With no address passed, the function reads NEXT_PUBLIC_SITE_URL: that is
// what the middleware relies on.
describe("toCanonicalHost reading NEXT_PUBLIC_SITE_URL", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("does nothing when the variable is unset", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", undefined);
    expect(
      toCanonicalHost(new NextRequest("https://www.openbarprep.com/about")),
    ).toBeNull();
  });

  it("redirects to the address the variable holds", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
    const res = toCanonicalHost(
      new NextRequest("https://www.openbarprep.com/about"),
    );
    expect(res?.headers.get("location")).toBe("https://openbarprep.com/about");
  });
});
