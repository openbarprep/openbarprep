"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { NotesView } from "@/lib/content/view";
import { t } from "@/lib/messages";

const VIEWS = [
  { view: "short", label: "notes.short" },
  { view: "full", label: "notes.full" },
] as const;

/**
 * Short or full: which length of the chapter is on the page.
 *
 * Two buttons, the one in use pressed. Pressing the other saves the choice
 * (the `obr-notes` cookie, through `/api/prefs` like the theme) and draws the
 * same page again in that length, so the reader stays on the section they are
 * on and every page after it follows. The save has to land before the page is
 * asked for again: the server picks the text from the cookie. When it does
 * not land, nothing changes and the line under the buttons says so.
 */
export function NotesSwitch({ view }: { view: NotesView }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [drawing, startTransition] = useTransition();
  const busy = saving || drawing;

  const choose = async (next: NotesView) => {
    if (next === view || busy) return;
    setFailed(false);
    setSaving(true);
    try {
      const res = await fetch("/api/prefs", {
        method: "POST",
        body: JSON.stringify({ key: "obr-notes", value: next }),
      });
      if (!res.ok) throw new Error(String(res.status));
      startTransition(() => router.refresh());
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="notesw-wrap">
      <div role="group" aria-label={t("notes.label")} className="notesw" aria-busy={busy}>
        {VIEWS.map((v) => (
          <button
            key={v.view}
            type="button"
            aria-pressed={v.view === view}
            onClick={() => void choose(v.view)}
          >
            {t(v.label)}
          </button>
        ))}
      </div>
      <p role="status" className="notesw-err">
        {failed ? t("notes.failed") : ""}
      </p>
    </div>
  );
}
