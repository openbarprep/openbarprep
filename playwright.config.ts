import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

/**
 * The test account's login (`E2E_EMAIL`, `E2E_PASSWORD`) lives in
 * `.env.secrets`, not `.env.local`: the Cloudflare build copies everything in
 * `.env.local` into the uploaded worker (see `scripts/check-bundle-env.ts`).
 * Loaded here so a plain `npx playwright test` signs in, locally or against
 * the live site. Values already set in the shell win; CI sets them that way
 * and has no such file.
 */
if (existsSync(".env.secrets")) process.loadEnvFile(".env.secrets");

/**
 * Point the suite at a deployed URL with `E2E_BASE_URL`; with it unset the
 * run starts (or reuses) the local dev server itself.
 */
export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  // Prints as it goes and leaves nothing behind.
  reporter: "list",
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "on-first-retry",
  },
  /**
   * Two projects for one reason: the specs that sign in share a single test
   * account, and Playwright parallelises across files by default. Left alone,
   * `auth.spec.ts`, `journey.spec.ts`, `plan-account.spec.ts`,
   * `practice-account.spec.ts`, `exam-account.spec.ts`,
   * `progress-account.spec.ts` and `site-account.spec.ts` sign in as the same
   * user at the same moment and write to the same rows —
   * and `plan-account.spec.ts` changes that user's plan and puts it back,
   * which is exactly the kind of write another file must not be inside of.
   *
   * `workers: 1` on a project is the smallest thing that stops it — it is the
   * case Playwright documents the option for. `test.describe.configure({ mode:
   * "serial" })` would not have done: it orders the tests inside one file, and
   * these two files are already serial within themselves. The race is between
   * the files, which only a shared worker can settle.
   *
   * `site-account.spec.ts` writes one thing — the account's display name —
   * which nothing else reads. What puts it in here is the sign-in itself, and
   * that it asserts the plan is self-paced: an assertion about the plan
   * cannot stand beside the file that is moving the plan.
   *
   * `progress-account.spec.ts` writes nothing at all, but it READS every one
   * of those rows and prints counts off them, so it has to be outside the
   * files that are moving them rather than racing beside them.
   *
   * `edge-cache-account.spec.ts` writes nothing; it signs in, which is
   * reason enough to queue it with the rest.
   *
   * Everything else still runs at full width; only these queue up.
   *
   * The `(^|/)` on the front of the pattern is load-bearing: without it
   * `journey` also matches `practice-journey.spec.ts`, which is the signed-out
   * walk and belongs in the wide project with the rest of the visitor specs.
   *
   * `clear-test-account` is not a set of tests. It is one step that the
   * `account` project waits for: it removes the test account's own saved
   * answers and sittings, so the account never fills up
   * (`e2e/clear-test-account.ts` says what goes and what is never touched).
   * If it fails, the account tests do not run. The `rest` project never
   * signs in, so it does not wait for it, and running only visitor specs
   * clears nothing.
   */
  projects: [
    {
      name: "clear-test-account",
      testMatch: /(^|\/)clear-test-account\.setup\.ts$/,
    },
    {
      name: "account",
      testMatch:
        /(^|\/)(auth|journey|plan-account|practice-account|exam-account|progress-account|site-account|edge-cache-account)\.spec\.ts$/,
      workers: 1,
      dependencies: ["clear-test-account"],
      // No recording: it would keep what these tests type, the password included.
      use: { trace: "off" },
    },
    {
      name: "rest",
      testIgnore:
        /(^|\/)(auth|journey|plan-account|practice-account|exam-account|progress-account|site-account|edge-cache-account)\.spec\.ts$/,
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "npm run dev",
        url: "http://localhost:3000",
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
