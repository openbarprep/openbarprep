import { Suspense } from "react";
import { SignUpForm } from "./SignUpForm";
import { t } from "@/lib/messages";

export const metadata = { title: t("auth.signUp.title"), description: t("meta.signUp") };

// The form reads `?next=`, so it needs a Suspense boundary to prerender. The
// fallback carries the heading, so the page never flashes an empty column.
export default function SignUp() {
  return (
    <Suspense fallback={<h1 className="authh1 mt-6">{t("auth.signUp.title")}</h1>}>
      <SignUpForm />
    </Suspense>
  );
}
