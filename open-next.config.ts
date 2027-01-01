/**
 * OpenNext adapter config for Cloudflare Workers.
 *
 * Defaults only. No R2 incremental cache yet: every study page is dynamic
 * (it reads the session) and the reader pages are cheap to render from the
 * bundled course files, so there is nothing worth caching between requests.
 * Add `r2IncrementalCache` here when ISR arrives.
 */
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

const config = defineCloudflareConfig({});

/**
 * The adapter reads `.next/` by name; it does not honour `distDir`. Our own
 * `npm run build` writes to `.next-build` so it cannot clobber a running dev
 * server, so the adapter gets its own command that writes where it looks.
 *
 * That command lives in `package.json` as `build:cf`, next to `build`, so a
 * step added to one build has an obvious sibling to add to the other.
 */
config.buildCommand = "npm run build:cf";

export default config;
