/**
 * Corrections: what we got wrong, and when we fixed it.
 *
 * A house page rather than a course page, like About: the promise is the
 * house's — the Terms say corrections will be listed with the date each was
 * made — so it lives at `/corrections` and reads the first course folder on
 * disk rather than taking a course out of the URL.
 *
 * The one table on this site with no owner. `listCorrections` takes no user
 * id because a correction has none, and `0001_rls.sql` already grants `anon`
 * the select and gives the table a `USING (true)` read policy (`obr_app`, the
 * site's own database user, gets the same read in `0007_app_role.sql`).
 *
 * Never stale: a correction published this morning has to be on the page this
 * afternoon without a deploy, which is what the README promises. So the page
 * is dynamic, like every other page on this site that reads the database.
 *
 * It was `revalidate = 60` once, and that was wrong in a way that only shows
 * up in production. The `(public)` layout reads no cookies, so Next prerenders
 * this route at build time; on Workers there is no incremental cache behind
 * the revalidate, so the prerendered HTML is the only HTML there will ever be.
 * The page would have frozen at whatever the build machine's database said —
 * including "could not be read" if it said nothing at all.
 */

import { notFound } from "next/navigation";
import { Corrections } from "@/components/public/Corrections";
import { listCourses, loadManifest } from "@/lib/content/course";
import { getDb } from "@/lib/db";
import { listCorrections, type Correction } from "@/lib/study/corrections";
import { logError } from "@/lib/log";
import { t } from "@/lib/messages";

export const metadata = { title: "Corrections", description: t("meta.corrections") };

/** Read per request: see the header. Never prerendered, never cached. */
export const dynamic = "force-dynamic";

export default async function CorrectionsPage() {
  const [course] = listCourses();
  if (!course) notFound();

  // A database that does not answer is a page that says so, not a 500 and not
  // an empty list: this page is read by someone checking whether the thing in
  // front of them is still right, and "None yet." would be the wrong answer.
  let rows: Correction[] | null;
  try {
    rows = await listCorrections(getDb(), course);
  } catch (e) {
    logError("page.corrections", e);
    rows = null;
  }

  // Optional, and read rather than required: no manifest carries a `contact`
  // today, and until one does the page sends a reader to About.
  const contact = loadManifest(course).contact ?? null;

  return <Corrections rows={rows} contact={contact} />;
}
