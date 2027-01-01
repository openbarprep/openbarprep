/**
 * Where "Delete my account" lands (F3-16 in the October audit).
 *
 * It used to land on the home page, signed out, with nothing saying the
 * account was gone, so a reader could not tell a deletion from a crash. This
 * page says it, and nothing else. It reads no cookie and no query string of
 * its own (the public frame around it reads the sign-in cookie, as it does on
 * every public page), and the home page did not have to change to say it.
 *
 * Kept out of search results (`robots`), and out of the sitemap: it is the
 * end of one action, not a page anyone looks for.
 */

import Link from "next/link";
import { t } from "@/lib/messages";

export const metadata = {
  title: "Account deleted",
  description: t("meta.deleted"),
  robots: { index: false },
};

export default function AccountDeleted() {
  return (
    <div className="pubprose">
      <h1 className="pubh1 pubh1-sm">Account deleted</h1>
      <p role="status" className="corr-lead">
        Your account and everything saved with it have been deleted.
      </p>
      <p className="corr-lead">
        Reading and practice still work without an account.{" "}
        <Link href="/" className="underline">
          Go to the home page
        </Link>
      </p>
    </div>
  );
}
