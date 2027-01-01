import { test, expect, type APIResponse } from "@playwright/test";
import { SECURITY_HEADERS } from "../src/lib/security-headers";

/**
 * The edge copy of the public reading pages (F4-07), seen from outside: a
 * signed-out reading page is drawn once and then answered from Cloudflare's
 * cache (`x-obr-cache: hit`), with the page's own no-store headers and the
 * same security headers; anything carrying a sign-in cookie, Next's own
 * navigation requests and pages off the list are never answered from it.
 *
 * The copy lives in the built worker (`npm run preview` locally, or the live
 * site), so against the dev server (CI) this file skips. Reads only; signs in
 * to nothing. The signed-in half is `edge-cache-account.spec.ts`.
 */
test.skip(!process.env.E2E_BASE_URL, "the edge copy runs only in the built worker");

const status = (res: APIResponse) => res.headers()["x-obr-cache"];

test("signed out: a reading page is drawn once, then answered from the edge copy", async ({ request }) => {
  const path = "/mpre/chapters/2";
  const first = await request.get(path);
  expect(first.status()).toBe(200);
  expect(["miss", "hit"]).toContain(status(first));
  const drawn = await first.text();

  // The copy is written just after the first answer goes out, so the next
  // load may still be a miss: ask until it is a hit.
  let hit: APIResponse | null = null;
  await expect(async () => {
    hit = await request.get(path);
    expect(status(hit)).toBe("hit");
  }).toPass({ timeout: 15_000 });

  expect(await hit!.text()).toBe(drawn);
  // The browser is still told not to keep it, and the security headers are the page's own.
  expect(hit!.headers()["cache-control"]).toContain("no-store");
  for (const { key, value } of SECURITY_HEADERS) expect(hit!.headers()[key.toLowerCase()], key).toBe(value);
});

test("a sign-in cookie always bypasses the copy", async ({ request }) => {
  const path = "/mpre/chapters/3";
  await request.get(path);
  await request.get(path);
  for (let i = 0; i < 3; i++) {
    const res = await request.get(path, {
      headers: { cookie: "obr-theme=light; sb-e2e-auth-token=not-a-real-session" },
    });
    expect(status(res)).toBe("bypass");
  }
});

test("Next's own navigation requests and pages off the list bypass it", async ({ request }) => {
  const nav = await request.get("/mpre/chapters", { headers: { RSC: "1" } });
  expect(status(nav)).toBe("bypass");
  for (const path of ["/mpre/practice", "/sign-in", "/corrections", "/mpre/chapters?x=1"]) {
    expect(status(await request.get(path)), path).toBe("bypass");
  }
});
