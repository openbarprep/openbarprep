// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { NotesSwitch } from "@/components/reader/NotesSwitch";
import type { NotesView } from "@/lib/content/view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const draw = (view: NotesView) => act(async () => root.render(<NotesSwitch view={view} />));
const button = (name: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === name)!;
const press = (name: string) => act(async () => button(name).click());

describe("NotesSwitch", () => {
  beforeEach(() => {
    refresh.mockClear();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("says which length is on the page", async () => {
    await draw("short");
    expect(button("Short").getAttribute("aria-pressed")).toBe("true");
    expect(button("Full notes").getAttribute("aria-pressed")).toBe("false");
  });

  it("saves the other length first, then draws the page again", async () => {
    let land: (r: { ok: boolean }) => void = () => {};
    const fetch = vi.fn(() => new Promise<{ ok: boolean }>((r) => (land = r)));
    vi.stubGlobal("fetch", fetch);
    await draw("short");
    await press("Full notes");
    expect(fetch).toHaveBeenCalledWith("/api/prefs", {
      method: "POST",
      body: JSON.stringify({ key: "obr-notes", value: "full" }),
    });
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => land({ ok: true }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("does nothing when the length in use is pressed", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await draw("full");
    await press("Full notes");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("says so when the choice did not save, and leaves the page alone", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500 })));
    await draw("short");
    await press("Full notes");
    expect(host.querySelector('[role="status"]')!.textContent).toContain("did not save");
    expect(refresh).not.toHaveBeenCalled();
  });
});
