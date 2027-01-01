"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/Button";
import { t } from "@/lib/messages";

/** The one button on `/auth/confirm`, greyed while the check runs. */
export function ConfirmButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? t("auth.confirm.pending") : t("auth.confirm.submit")}
    </Button>
  );
}
