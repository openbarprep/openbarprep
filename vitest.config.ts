import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [tsconfigPaths()],
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["tests/**/*.test.{ts,tsx}"],
    // The robot check's keys are blanked for every unit test, whatever the
    // shell holds (CI sets Cloudflare's test keys for its browser tests). With
    // no secret outside production the server check stands down, and with no
    // site key the widget draws nothing; the tests of the check itself set
    // their own values (tests/auth/turnstile*.test.ts).
    env: { TURNSTILE_SECRET_KEY: "", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "" },
  },
});
