"use client";

/**
 * The night-before checklist as tick boxes.
 *
 * The only client component in the reader, and it holds one thing: which
 * boxes are ticked. The check mark is ink: a ticked line is a line the reader
 * has finished, and under the amber rule in tokens.css amber is for where the
 * reader is and what is going worst.
 *
 * The item text arrives already rendered: the server page turns each item's
 * markdown into a node and passes the nodes down, so the markdown parser stays
 * on the server and out of the client bundle.
 *
 * WHERE THE TICKS LIVE. Given a `storageKey`, they survive a reload in
 * `localStorage`. That is a per-device convenience and NOT account data: it
 * never leaves the browser it was ticked in, so the same reader on their
 * phone sees an empty sheet, and clearing site data clears it. Nothing on
 * this list is a fact the product owes anybody later; a reader who has just
 * worked down twenty lines and hit reload should not have to do it twice.
 * With no key the ticks are held in memory for the life of the page, exactly
 * as they were.
 */

import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

/**
 * The ticks in what is stored under one key (`storedText`), or null when
 * there is nothing usable there.
 *
 * Every read is guarded, because every part of it can fail on a reader's
 * machine: `localStorage` itself throws in a browser set to block site data,
 * the value may be from a hand-edited console or another version of the site,
 * and the list may have gained or lost a line since it was written. A length
 * that no longer matches is not repairable (which line was inserted?), so it
 * is discarded and the sheet starts clean.
 */
function parsed(raw: string | null, length: number): boolean[] | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || value.length !== length) return null;
    if (!value.every((v) => typeof v === "boolean")) return null;
    return value as boolean[];
  } catch {
    return null;
  }
}

/** What is stored under `key`, as written; null when it cannot be read. */
function storedText(key: string | undefined): string | null {
  if (!key) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Nothing to listen to: only this list writes its key, and it holds what it
 * writes in its own state too, so the stored text is read as each render runs.
 */
function noChanges(): () => void {
  return () => {};
}

/** On the server, and while the page hydrates: nothing stored. */
function nothingStored(): string | null {
  return null;
}

export function Checklist({
  items,
  storageKey,
}: {
  items: ReactNode[];
  /**
   * Where this list's ticks are remembered on this device, e.g.
   * `review-sheet:mpre:closing`. Leave it out and they last one page view.
   */
  storageKey?: string;
}) {
  // Read only in the browser, through React's `useSyncExternalStore`: the
  // server has no localStorage, so a stored tick in the first render would
  // make the client's first markup disagree with the server's. Unticked is
  // what both sides agree on while the page hydrates; the stored ticks
  // arrive straight after.
  const text = useSyncExternalStore(
    noChanges,
    () => storedText(storageKey),
    nothingStored,
  );
  const held = useMemo(() => parsed(text, items.length), [text, items.length]);
  // The reader's own ticks on this page, for this key and this length of
  // list: a different list starts again from what is stored for it.
  const list = `${storageKey ?? ""}:${items.length}`;
  const [mine, setMine] = useState<{ list: string; ticks: boolean[] } | null>(null);
  const ticked =
    mine && mine.list === list ? mine.ticks : (held ?? items.map(() => false));

  function toggle(i: number) {
    const next = ticked.map((v, j) => (j === i ? !v : v));
    setMine({ list, ticks: next });
    if (!storageKey) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Site data blocked, or the quota is full. The tick still shows; it
      // just will not be there after a reload, which is where this started.
    }
  }

  return (
    <ul className="ticks">
      {items.map((item, i) => (
        <li key={i}>
          <label className="tick">
            <input
              type="checkbox"
              checked={ticked[i] ?? false}
              onChange={() => toggle(i)}
            />
            <span className="tick-text">{item}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}
