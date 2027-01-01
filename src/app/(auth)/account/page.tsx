import Link from "next/link";
import { doorFor } from "@/lib/account-door";
import { t } from "@/lib/messages";
import { withNext } from "@/lib/safe-next";

export const metadata = {
  title: t("door.metaTitle"),
  description: t("door.why"),
  // Only ever reached by being turned away from another page.
  robots: { index: false },
};

/**
 * Where the middleware sends a visitor who asked for a page that needs an
 * account (W2 in the December audit): what that page is for, then "Create a
 * free account", then "Sign in". Both links carry `next`, so the reader ends
 * up on the page they asked for. It reads nothing about anyone.
 */
export default async function AccountDoor({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next: asked } = await searchParams;
  const next = typeof asked === "string" ? asked : "";
  const door = doorFor(next);
  return (
    <div className="mt-6 flex flex-col gap-7">
      <h1 className="authh1">{t(door.title)}</h1>
      {door.what && <p className="text-17 text-g700">{t(door.what)}</p>}
      <p className="text-17 text-g700">{t("door.why")}</p>
      <div className="flex flex-wrap gap-3">
        <Link href={withNext("/sign-up", next)} className="pubbtn">
          {t("auth.signUp.title")}
        </Link>
        <Link href={withNext("/sign-in", next)} className="pubbtn pubbtn-quiet">
          {t("auth.signIn.title")}
        </Link>
      </div>
      <p className="text-13 text-g600">{t("door.open")}</p>
    </div>
  );
}
