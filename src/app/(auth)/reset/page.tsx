import { Suspense } from "react";
import { ResetForm } from "./ResetForm";
import { t } from "@/lib/messages";

export const metadata = { title: t("auth.reset.metaTitle"), description: t("meta.reset") };

// The form reads `?next=` for its "Back to sign in" link, so it needs a
// Suspense boundary to prerender, the same as the sign-in page. The fallback
// carries the heading, so the page never flashes an empty column.
export default function Reset() {
  return (
    <Suspense fallback={<h1 className="authh1 mt-6">{t("auth.reset.title")}</h1>}>
      <ResetForm />
    </Suspense>
  );
}
