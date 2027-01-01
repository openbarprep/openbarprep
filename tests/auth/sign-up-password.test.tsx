// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";

/**
 * December audit, report 02 row 132 and report 03 W4: the sign-up form said
 * nothing of its one password rule until it refused a password, and gave no
 * way to read back what was typed.
 *
 * Now the rule sits under the box and is tied to it for a screen reader, and
 * a switch shows the password. The switch is never sent with the form.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  redirect: () => {
    throw new Error("redirect");
  },
}));
/** What reached the sign-in service, which refuses every sign-up here. */
const sentToService: { email: string; password: string }[] = [];
vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: async () => ({
    auth: {
      signUp: async (a: { email: string; password: string }) => {
        sentToService.push({ email: a.email, password: a.password });
        return {
          data: { user: null, session: null },
          error: { message: "refused by the stand-in", status: 422, code: "weak_password" },
        };
      },
    },
  }),
}));

const { SignUpForm } = await import("@/app/(auth)/sign-up/SignUpForm");

let root: Root | null = null;
let box: HTMLDivElement | null = null;

function mount() {
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
  act(() => root!.render(<SignUpForm />));
  return box;
}

afterEach(() => {
  act(() => root?.unmount());
  box?.remove();
  root = null;
  box = null;
  sentToService.length = 0;
});

/** Send the form and wait for the server's answer to be drawn. */
async function submit(form: HTMLFormElement) {
  await act(async () => {
    form.requestSubmit();
    await new Promise((r) => setTimeout(r, 50));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
}

describe("sign-up: the password rule and the show switch", () => {
  it("prints the 10-character rule from the server, before anything is typed", () => {
    const html = renderToString(<SignUpForm />);
    expect(html).toContain("At least 10 characters.");
  });

  it("ties the rule to the password box for a screen reader", () => {
    const el = mount();
    const input = el.querySelector<HTMLInputElement>("#password")!;
    const hint = el.querySelector("#password-hint")!;
    expect(hint.textContent).toBe("At least 10 characters.");
    expect(input.getAttribute("aria-describedby")).toBe("password-hint");
    expect(input.minLength).toBe(10);
  });

  it("hides the password at first, and the switch shows and hides it", () => {
    const el = mount();
    const input = el.querySelector<HTMLInputElement>("#password")!;
    const toggle = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(input.type).toBe("password");
    expect(toggle.checked).toBe(false);
    expect(toggle.closest("label")!.textContent).toBe("Show the password");

    act(() => toggle.click());
    expect(input.type).toBe("text");
    expect(toggle.checked).toBe(true);
    // Still the same box, still the new-password box a password manager fills.
    expect(input.getAttribute("autocomplete")).toBe("new-password");

    act(() => toggle.click());
    expect(input.type).toBe("password");
  });

  it("never sends the switch with the form", () => {
    const el = mount();
    const form = el.querySelector("form")!;
    const toggle = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    act(() => toggle.click());
    expect(toggle.hasAttribute("name")).toBe(false);
    expect([...new FormData(form).keys()].sort()).toEqual(["email", "next", "password"]);
  });

  it("after a refusal the box and the switch agree: hidden and unticked, and one click shows", async () => {
    // React empties a form and unticks its boxes when the action answers. A
    // switch that stayed "on" inside the component would leave the box in
    // plain text under a tick that is gone.
    const el = mount();
    const form = el.querySelector("form")!;
    el.querySelector<HTMLInputElement>("#email")!.value = "reader@example.org";
    el.querySelector<HTMLInputElement>("#password")!.value = "correct horse battery";
    act(() => el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    expect(el.querySelector<HTMLInputElement>("#password")!.type).toBe("text");

    await submit(form);
    // The password went to the service once, as typed, shown or not.
    expect(sentToService).toEqual([{ email: "reader@example.org", password: "correct horse battery" }]);
    expect(el.querySelector('[role="alert"]')).not.toBeNull();

    const input = el.querySelector<HTMLInputElement>("#password")!;
    const toggle = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(toggle.checked).toBe(false);
    expect(input.type).toBe("password");

    act(() => toggle.click());
    expect(toggle.checked).toBe(true);
    expect(input.type).toBe("text");
    act(() => toggle.click());
    expect(input.type).toBe("password");
  });
});
