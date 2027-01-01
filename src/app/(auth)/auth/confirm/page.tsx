import Link from "next/link";
import { confirmEmail } from "../../actions";
import { ConfirmButton } from "./ConfirmButton";
import { t } from "@/lib/messages";

export const metadata = { title: t("auth.confirm.metaTitle"), description: t("meta.confirm") };

/** Reads the link's query string on every visit; nothing here can be prebuilt. */
export const dynamic = "force-dynamic";

type Search = { token_hash?: string; type?: string; next?: string };

/**
 * Where a sign-up confirmation link opens (by way of `/auth/callback`).
 * Loading this page checks nothing: the token is checked only when the
 * reader presses the button (`confirmEmail`), so a mail scanner that opens
 * every link in an email does not use it up first (audit F3, option 1).
 * The token rides along in hidden fields, never in anything stored.
 */
export default async function Confirm({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const { token_hash, type, next } = await searchParams;
  const usable = Boolean(token_hash) && (type === "email" || type === "signup");
  return (
    <div className="mt-6 flex flex-col gap-7">
      <h1 className="authh1">{t("auth.confirm.title")}</h1>
      {usable ? (
        <form action={confirmEmail} className="flex flex-col gap-7">
          <p className="text-17 text-g700">{t("auth.confirm.lead")}</p>
          <input type="hidden" name="token_hash" value={token_hash} />
          <input type="hidden" name="type" value={type} />
          <input type="hidden" name="next" value={next ?? ""} />
          <ConfirmButton />
        </form>
      ) : (
        <p role="alert" className="font-mono text-12 text-sig-deep">
          {t("auth.confirm.bad")}
        </p>
      )}
      <p className="text-13 text-g600">
        <Link
          href={`/sign-in?resend=signup&next=${encodeURIComponent(next ?? "")}`}
          className="underline"
        >
          {t("auth.signUp.resend")}
        </Link>
      </p>
    </div>
  );
}
