/**
 * Five looks at the live site after a deploy: `npm run live-probes`
 * (December audit, BE-18).
 *
 * A deploy can succeed and leave a site that does not answer. The browser
 * tests find that out in a quarter of an hour; this says so in a few
 * seconds, one line for each address:
 *
 * - the home page and the course page (the worker draws a page),
 * - `/api/health` (the worker reaches the database: the body must be `ok`),
 * - `/sign-in` (the page every account starts from),
 * - one PDF, asked for with HEAD so nothing is downloaded (Cloudflare's file
 *   store still holds the downloads).
 *
 * Each must answer 200 itself: a redirect is not followed, because a home
 * page that sends readers somewhere else is a thing to be told about. It
 * ends with 1 if any look fails, so it can gate a script.
 *
 * It reads and never writes: no sign-in, no form, no cookie. Another address
 * can be given, to try it on the local worker:
 * `npm run live-probes -- http://localhost:8787`.
 */
import { pathToFileURL } from "node:url";

/** The live site. */
export const LIVE = "https://openbarprep.com";

/** How long one address may take before it counts as no answer. */
const WAIT_MS = 15_000;

export type Probe = {
  /** What the line calls it. */
  name: string;
  method: "GET" | "HEAD";
  path: string;
  /** The exact body a good answer has, when that matters. */
  body?: string;
  /** What a good answer's Content-Type starts with, when that matters. */
  type?: string;
};

export const PROBES: Probe[] = [
  { name: "home page", method: "GET", path: "/" },
  { name: "course page", method: "GET", path: "/mpre" },
  { name: "health address", method: "GET", path: "/api/health", body: "ok" },
  { name: "sign-in page", method: "GET", path: "/sign-in" },
  { name: "one-sheet PDF", method: "HEAD", path: "/files/mpre/06-ONE-SHEET.pdf", type: "application/pdf" },
];

/** What came back from one address. `status` 0 means no answer at all. */
export type Answer = { status: number; body?: string; type?: string | null; ms: number };

/** What is wrong with this answer, or null if it is the one wanted. */
export function fault(probe: Probe, answer: Answer): string | null {
  if (answer.status === 0) return "no answer";
  if (answer.status !== 200) return `answered ${answer.status}, wanted 200`;
  if (probe.body !== undefined && answer.body?.trim() !== probe.body)
    return `answered 200 but did not say "${probe.body}"`;
  if (probe.type !== undefined && !answer.type?.toLowerCase().startsWith(probe.type))
    return `answered 200 but not as ${probe.type}`;
  return null;
}

/** The one line printed for an address. */
export function line(probe: Probe, answer: Answer): string {
  const why = fault(probe, answer);
  const status = answer.status === 0 ? "---" : String(answer.status);
  return (
    `${why ? "FAIL" : "ok  "}  ${status}  ${probe.method.padEnd(4)}  ${probe.path.padEnd(30)} ` +
    `${String(answer.ms).padStart(5)} ms  ${probe.name}${why ? `: ${why}` : ""}`
  );
}

/** Ask one address, without following a redirect. Never throws. */
export async function ask(
  base: string,
  probe: Probe,
  fetcher: typeof fetch = fetch,
): Promise<Answer> {
  const started = Date.now();
  try {
    const res = await fetcher(new URL(probe.path, base), {
      method: probe.method,
      redirect: "manual",
      signal: AbortSignal.timeout(WAIT_MS),
    });
    const body = probe.body !== undefined ? await res.text() : undefined;
    return {
      status: res.status,
      body,
      type: res.headers.get("content-type"),
      ms: Date.now() - started,
    };
  } catch {
    return { status: 0, ms: Date.now() - started };
  }
}

/** Ask all five, one after the other, printing each line. How many failed. */
export async function probeAll(
  base: string,
  say: (text: string) => void,
  fetcher: typeof fetch = fetch,
): Promise<number> {
  let failed = 0;
  for (const probe of PROBES) {
    const answer = await ask(base, probe, fetcher);
    if (fault(probe, answer)) failed++;
    say(line(probe, answer));
  }
  return failed;
}

async function main(): Promise<void> {
  const given = process.argv[2];
  let base: string;
  try {
    base = new URL(given ?? LIVE).origin;
  } catch {
    console.error(`"${given}" is not an address. Give one like ${LIVE}, or none for the live site.`);
    process.exit(1);
  }
  console.log(`Looking at ${base}`);
  const failed = await probeAll(base, (text) => console.log(text));
  const total = PROBES.length;
  console.log(
    failed === 0
      ? `${total} of ${total} answered as they should.`
      : `${failed} of ${total} did not answer as they should.`,
  );
  if (failed > 0) process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  void main();
}
