import { test, expect, type APIResponse } from "@playwright/test";
import { SECURITY_HEADERS } from "../src/lib/security-headers";

/**
 * What the site really sends, not what the settings say (October Stage 2
 * check, finding 9). Run against the live site after a deploy:
 * `E2E_BASE_URL=https://openbarprep.com npx playwright test`. A page, the
 * sign-in page, a PDF and a page-code file: on Cloudflare the last two are
 * served from the assets store by `public/_headers`, the first two by the
 * worker through next.config.ts. Reads only; signs in to nothing.
 */

// With no E2E_BASE_URL the tests run against `next dev` (playwright.config.ts),
// whose content policy alone adds 'unsafe-eval' (see security-headers.ts). Take
// it out before comparing there; a run against a built site compares exactly.
const againstDevServer = !process.env.E2E_BASE_URL;

function expectHeaders(res: APIResponse) {
  const h = res.headers();
  for (const { key, value } of SECURITY_HEADERS) {
    const sent = h[key.toLowerCase()];
    expect(againstDevServer ? sent?.replace(" 'unsafe-eval'", "") : sent, key).toBe(value);
  }
  expect(h["x-powered-by"]).toBeUndefined();
}

test("pages, PDFs and page code carry the security headers", async ({ request }) => {
  const home = await request.get("/");
  expect(home.status()).toBe(200);
  expectHeaders(home);

  const signIn = await request.get("/sign-in");
  expect(signIn.status()).toBe(200);
  expectHeaders(signIn);

  const pdf = await request.get("/files/mpre/01-BOOK.pdf");
  expect(pdf.status()).toBe(200);
  expectHeaders(pdf);

  const script = (await home.text()).match(/\/_next\/static\/[^"']+\.js/)?.[0];
  expect(script, "a page-code file linked from the home page").toBeTruthy();
  const code = await request.get(script!);
  expect(code.status()).toBe(200);
  expectHeaders(code);
});

/**
 * How long a browser may keep each kind of file (F4-06): Next's own files a
 * year, the PDFs a day, a page never (it is drawn per reader). Only on a
 * built site: `next dev` serves its files with its own development headers,
 * and on Cloudflare the first two come from `public/_headers`.
 */
test("page code is kept a year, PDFs a day, and a page is never kept", async ({ request }) => {
  test.skip(againstDevServer, "the dev server sends its own cache headers");
  const home = await request.get("/");
  expect(home.headers()["cache-control"]).toContain("no-store");

  const script = (await home.text()).match(/\/_next\/static\/[^"']+\.js/)?.[0];
  const code = await request.get(script!);
  expect(code.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");

  const pdf = await request.get("/files/mpre/01-BOOK.pdf");
  expect(pdf.headers()["cache-control"]).toBe("public, max-age=86400");
});
