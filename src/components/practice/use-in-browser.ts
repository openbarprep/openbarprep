"use client";

import { useSyncExternalStore } from "react";

const noChanges = () => () => {};
const yes = () => true;
const no = () => false;

/**
 * Whether this render may read what the browser holds.
 *
 * False on the server and while the server's page hydrates, so the two agree;
 * true straight after, and from the first render when the reader came by a
 * link inside the site. The same way in as `Checklist` and
 * `VisitorAnswersOffer`, for a caller that wants the moment and not a value.
 */
export function useInBrowser(): boolean {
  return useSyncExternalStore(noChanges, yes, no);
}
