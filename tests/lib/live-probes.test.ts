import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LIVE, PROBES, ask, fault, line, probeAll, type Probe } from "../../scripts/live-probes";

/**
 * `npm run live-probes`: five looks at the live site after a deploy
 * (December audit, BE-18). The network is answered for here; the script was
 * run by hand against the local worker (the build report has the output).
 */

/** A site that answers each path with what `answers` says, and writes down what it was asked. */
function site(answers: Record<string, () => Response>) {
  const asked: { url: string; method?: string; redirect?: string }[] = [];
  const fetcher = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    asked.push({ url, method: init?.method, redirect: init?.redirect });
    const answer = answers[new URL(url).pathname];
    if (!answer) throw new TypeError("fetch failed");
    return answer();
  }) as typeof fetch;
  return { fetcher, asked };
}

const page = () => new Response("<html></html>", { headers: { "content-type": "text/html; charset=utf-8" } });
const healthy = {
  "/": page,
  "/mpre": page,
  "/api/health": () => new Response("ok", { headers: { "content-type": "text/plain; charset=utf-8" } }),
  "/sign-in": page,
  "/files/mpre/06-ONE-SHEET.pdf": () => new Response(null, { headers: { "content-type": "application/pdf" } }),
};

describe("live probes: the five addresses", () => {
  it("are the home page, the course page, the health address, sign-in and one PDF by HEAD", () => {
    expect(PROBES.map((p) => `${p.method} ${p.path}`)).toEqual([
      "GET /",
      "GET /mpre",
      "GET /api/health",
      "GET /sign-in",
      "HEAD /files/mpre/06-ONE-SHEET.pdf",
    ]);
    expect(LIVE).toBe("https://openbarprep.com");
  });

  it("the PDF it asks for is one the course really ships", () => {
    const sizes = JSON.parse(readFileSync("courses/mpre/files/sizes.json", "utf8")) as Record<
      string,
      unknown
    >;
    expect(Object.keys(sizes)).toContain("06-ONE-SHEET.pdf");
  });
});

describe("live probes: what counts as a good answer", () => {
  const home = PROBES[0];
  const health = PROBES[2];
  const pdf = PROBES[4];

  it("a 200 is good", () => {
    expect(fault(home, { status: 200, ms: 1 })).toBeNull();
  });

  it("anything else is not: a redirect, a missing page, a server error, no answer", () => {
    expect(fault(home, { status: 307, ms: 1 })).toBe("answered 307, wanted 200");
    expect(fault(home, { status: 404, ms: 1 })).toBe("answered 404, wanted 200");
    expect(fault(home, { status: 500, ms: 1 })).toBe("answered 500, wanted 200");
    expect(fault(home, { status: 0, ms: 1 })).toBe("no answer");
  });

  it("the health address must say ok, not only answer", () => {
    expect(fault(health, { status: 200, body: "ok", ms: 1 })).toBeNull();
    expect(fault(health, { status: 200, body: "ok\n", ms: 1 })).toBeNull();
    expect(fault(health, { status: 200, body: "<html>", ms: 1 })).not.toBeNull();
    expect(fault(health, { status: 503, body: "database unreachable", ms: 1 })).toBe(
      "answered 503, wanted 200",
    );
  });

  it("the PDF must come back as a PDF", () => {
    expect(fault(pdf, { status: 200, type: "application/pdf", ms: 1 })).toBeNull();
    expect(fault(pdf, { status: 200, type: "text/html; charset=utf-8", ms: 1 })).not.toBeNull();
    expect(fault(pdf, { status: 200, type: null, ms: 1 })).not.toBeNull();
  });
});

describe("live probes: the line for each address", () => {
  const health: Probe = PROBES[2];

  it("is one line: ok or FAIL, the status, the method, the path, the time, the name", () => {
    const good = line(health, { status: 200, body: "ok", ms: 412 });
    expect(good).toMatch(/^ok {4}200 {2}GET {3}\/api\/health +412 ms {2}health address$/);
    const bad = line(health, { status: 503, body: "database unreachable", ms: 9 });
    expect(bad).toMatch(/^FAIL {2}503 {2}GET {3}\/api\/health +9 ms {2}health address: answered 503, wanted 200$/);
    expect(line(health, { status: 0, ms: 15000 })).toMatch(/^FAIL {2}--- .*: no answer$/);
    for (const text of [good, bad]) expect(text).not.toContain("\n");
  });
});

describe("live probes: asking", () => {
  it("asks each address once, with its own method, and follows no redirect", async () => {
    const { fetcher, asked } = site(healthy);
    const said: string[] = [];
    expect(await probeAll("https://openbarprep.com", (t) => said.push(t), fetcher)).toBe(0);
    expect(asked).toEqual([
      { url: "https://openbarprep.com/", method: "GET", redirect: "manual" },
      { url: "https://openbarprep.com/mpre", method: "GET", redirect: "manual" },
      { url: "https://openbarprep.com/api/health", method: "GET", redirect: "manual" },
      { url: "https://openbarprep.com/sign-in", method: "GET", redirect: "manual" },
      { url: "https://openbarprep.com/files/mpre/06-ONE-SHEET.pdf", method: "HEAD", redirect: "manual" },
    ]);
    expect(said).toHaveLength(5);
    expect(said.every((t) => t.startsWith("ok"))).toBe(true);
  });

  it("counts every address that did not answer as it should, and still prints five lines", async () => {
    const { fetcher } = site({
      ...healthy,
      "/api/health": () => new Response("database unreachable", { status: 503 }),
      "/sign-in": () => new Response(null, { status: 307, headers: { location: "/" } }),
    });
    const said: string[] = [];
    expect(await probeAll("https://openbarprep.com", (t) => said.push(t), fetcher)).toBe(2);
    expect(said).toHaveLength(5);
    expect(said.filter((t) => t.startsWith("FAIL"))).toHaveLength(2);
  });

  it("a site that cannot be reached is five failures, not a crash", async () => {
    const { fetcher } = site({});
    const said: string[] = [];
    expect(await probeAll("https://openbarprep.com", (t) => said.push(t), fetcher)).toBe(5);
    expect(said.every((t) => t.includes("no answer"))).toBe(true);
  });

  it("can be pointed at another address, such as the local worker", async () => {
    const { fetcher, asked } = site(healthy);
    await ask("http://localhost:8787", PROBES[1], fetcher);
    expect(asked[0].url).toBe("http://localhost:8787/mpre");
  });
});
