import type { MessageKey } from "./messages";
import { safeNext } from "./safe-next";

/** The words for one account-only page: its name, and what it is for. */
export type Door = { title: MessageKey; what?: MessageKey };

/**
 * The five groups the middleware protects (`PROTECTED` in
 * `supabase/middleware.ts`), and what `/account` says about each.
 */
const DOORS: Record<string, Door> = {
  today: { title: "nav.today", what: "door.today" },
  progress: { title: "nav.progress", what: "door.progress" },
  settings: { title: "nav.settings", what: "door.settings" },
  start: { title: "door.startTitle", what: "door.start" },
  exams: { title: "nav.exams", what: "door.exams" },
};

/** For any other address, and for none: still a page with the two ways in. */
const OTHER: Door = { title: "door.metaTitle" };

/**
 * Which page a visitor was turned away from, read off `next`. A stranger can
 * write that value, so it goes through `safeNext` and then only picks one of
 * the fixed entries above; nothing of it is ever printed.
 */
export function doorFor(next: string): Door {
  const page = /^\/[^/]+\/(start|today|progress|settings|exams)(?=[/?#]|$)/.exec(
    safeNext(next, ""),
  )?.[1];
  return page ? DOORS[page] : OTHER;
}
