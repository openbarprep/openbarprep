import { Suspense } from "react";
import { SignInForm } from "./SignInForm";
import { t } from "@/lib/messages";

export const metadata = { title: t("auth.signIn.title"), description: t("meta.signIn") };

// The form reads `?next=`, so it needs a Suspense boundary to prerender. The
// fallback carries the heading, so the page never flashes an empty column.
export default function SignIn() {
  return (
    <Suspense fallback={<h1 className="authh1 mt-6">{t("auth.signIn.title")}</h1>}>
      <SignInForm />
    </Suspense>
  );
}
