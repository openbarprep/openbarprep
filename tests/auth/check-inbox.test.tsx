// @vitest-environment jsdom
/**
 * "Check your inbox" after signing up, and the button on "Confirm your email"
 * (W5 and W6 in the December audit). The page shows the address that was
 * typed, says to come back to this tab, and reads the same whether or not
 * that address already has an account.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  redirect: () => {
    throw new Error("redirect");
  },
}));
/** What Supabase answers: a new user, or its shape for an address already in use. */
let user: { id: string; identities: object[] };
vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: async () => ({
    auth: { signUp: async () => ({ data: { user, session: null }, error: null }) },
  }),
}));

const { SignUpForm } = await import("@/app/(auth)/sign-up/SignUpForm");
const { default: Confirm } = await import("@/app/(auth)/auth/confirm/page");

let root: Root | null = null;
let box: HTMLDivElement;

afterEach(() => {
  act(() => root?.unmount());
  box?.remove();
  root = null;
});

const wait = () => act(async () => void (await new Promise((r) => setTimeout(r, 50))));

/** Sign up with `email` and read the page that comes back. */
async function signUpAs(email: string): Promise<string> {
  box = document.createElement("div");
  document.body.appendChild(box);
  root = createRoot(box);
  act(() => root!.render(<SignUpForm />));
  box.querySelector<HTMLInputElement>("#email")!.value = email;
  box.querySelector<HTMLInputElement>("#password")!.value = "a-long-password";
  act(() => box.querySelector("form")!.requestSubmit());
  await wait();
  await wait();
  return box.innerHTML;
}

describe("Check your inbox", () => {
  it("shows the address typed, and says to come back to this tab", async () => {
    user = { id: "new", identities: [{}] };
    await signUpAs("reader@example.com");
    expect(box.querySelector("h1")!.textContent).toBe("Check your inbox");
    expect(box.querySelector('[role="status"]')!.textContent).toBe(
      "We sent a link to reader@example.com. Open it on any device and press the button on the page it opens, then come back to this tab and sign in.",
    );
  });

  it("reads the same, to the letter, for an address that already has an account", async () => {
    user = { id: "new", identities: [{}] };
    const fresh = await signUpAs("reader@example.com");
    act(() => root!.unmount());
    box.remove();
    user = { id: "old", identities: [] };
    expect(await signUpAs("reader@example.com")).toBe(fresh);
  });
});

it("the confirm page's button reads 'Finish and sign in'", async () => {
  const html = renderToStaticMarkup(
    await Confirm({ searchParams: Promise.resolve({ token_hash: "h", type: "email" }) }),
  );
  expect(html).toContain(">Finish and sign in</button>");
  expect(html).not.toContain("Confirm my email");
});
