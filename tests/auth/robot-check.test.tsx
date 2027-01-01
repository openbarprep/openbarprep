// @vitest-environment jsdom

/**
 * The robot check's widget (Stage 8 B, E5), with Cloudflare's script
 * replaced by a stand-in `window.turnstile` that records what it is asked to
 * draw. Nothing loads from the network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Options = Record<string, unknown> & { callback: (t: string) => void };
let rendered: { el: HTMLElement; options: Options }[] = [];
const api = {
  render: vi.fn((el: HTMLElement, options: Options) => {
    rendered.push({ el, options });
    return `w${rendered.length}`;
  }),
  reset: vi.fn(),
  remove: vi.fn(),
};

let root: Root | null = null;
let host: HTMLDivElement | null = null;

async function load(siteKey: string) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", siteKey);
  const { RobotCheck } = await import("@/app/(auth)/RobotCheck");
  const { t } = await import("@/lib/messages");
  return { RobotCheck, t };
}

async function mount(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(node));
  return host;
}

const hidden = () => host!.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')!;

beforeEach(() => {
  rendered = [];
  Object.values(api).forEach((f) => f.mockClear());
  (window as unknown as { turnstile?: typeof api }).turnstile = api;
  document.documentElement.dataset.theme = "light";
});

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  root = null;
  vi.unstubAllEnvs();
});

describe("RobotCheck", () => {
  it("draws Cloudflare's widget for its form, in the site's theme, and posts no token yet", async () => {
    const { RobotCheck } = await load("1x00000000000000000000AA");
    await mount(<RobotCheck action="signup" resetKey={{}} />);
    expect(api.render).toHaveBeenCalledTimes(1);
    const { el, options } = rendered[0];
    expect(el.dataset.testid).toBe("robot-check");
    expect(options).toMatchObject({
      sitekey: "1x00000000000000000000AA",
      action: "signup",
      theme: "light",
      size: "flexible",
      "response-field": false,
    });
    expect(hidden().value).toBe("");
  });

  it("puts the token in the form once the check is done", async () => {
    const { RobotCheck } = await load("1x00000000000000000000AA");
    await mount(<RobotCheck action="reset" resetKey={{}} />);
    await act(async () => rendered[0].options.callback("tok-1"));
    expect(hidden().value).toBe("tok-1");
  });

  it("stops a press before the check is done, says why, and lets the next press through", async () => {
    const { RobotCheck, t } = await load("1x00000000000000000000AA");
    const action = vi.fn(async () => {});
    await mount(
      <form action={action}>
        <RobotCheck action="resend" resetKey={{}} />
        <button type="submit">Go</button>
      </form>,
    );
    await act(async () => host!.querySelector("button")!.click());
    expect(action).not.toHaveBeenCalled();
    expect(host!.querySelector('[role="alert"]')?.textContent).toBe(t("auth.robot.missing"));

    await act(async () => rendered[0].options.callback("tok-2"));
    expect(host!.querySelector('[role="alert"]')).toBeNull();
    await act(async () => host!.querySelector("button")!.click());
    expect(action).toHaveBeenCalledTimes(1);
    const sent = (action.mock.calls[0] as unknown as [FormData])[0];
    expect(sent.get("cf-turnstile-response")).toBe("tok-2");
  });

  it("asks for a fresh token after each answer from the server", async () => {
    const { RobotCheck } = await load("1x00000000000000000000AA");
    await mount(<RobotCheck action="signup" resetKey={{ n: 1 }} />);
    await act(async () => rendered[0].options.callback("spent"));
    await act(async () => root!.render(<RobotCheck action="signup" resetKey={{ n: 2 }} />));
    expect(api.reset).toHaveBeenCalledWith("w1");
    expect(hidden().value).toBe("");
  });

  it("follows the dark theme, and redraws when the switch changes it", async () => {
    document.documentElement.dataset.theme = "dark";
    const { RobotCheck } = await load("1x00000000000000000000AA");
    await mount(<RobotCheck action="signup" resetKey={{}} />);
    expect(rendered[0].options.theme).toBe("dark");
    await act(async () => {
      document.documentElement.dataset.theme = "light";
      await new Promise((r) => setTimeout(r, 0)); // the MutationObserver's turn
    });
    expect(api.remove).toHaveBeenCalledWith("w1");
    expect(rendered.at(-1)?.options.theme).toBe("light");
  });

  it("draws no widget in the server's markup, and draws it once, in the painted theme, on hydration", async () => {
    document.documentElement.dataset.theme = "dark";
    const { RobotCheck } = await load("1x00000000000000000000AA");
    const node = <RobotCheck action="signup" resetKey="r0" />;
    const html = renderToString(node);
    expect(html).toContain('data-testid="robot-check"');
    expect(api.render).not.toHaveBeenCalled();
    host = document.createElement("div");
    host.innerHTML = html;
    document.body.appendChild(host);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await act(async () => {
      root = hydrateRoot(host!, node);
    });
    // No hydration mismatch: the server and the first browser render agree.
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    expect(api.render).toHaveBeenCalledTimes(1);
    expect(rendered[0].options.theme).toBe("dark");
  });

  it("says so when the check cannot load", async () => {
    const { RobotCheck, t } = await load("1x00000000000000000000AA");
    await mount(<RobotCheck action="signup" resetKey={{}} />);
    await act(async () => (rendered[0].options["error-callback"] as () => void)());
    expect(host!.querySelector('[role="alert"]')?.textContent).toBe(t("auth.robot.loadFailed"));
  });

  it("removes the widget when the form goes away", async () => {
    const { RobotCheck } = await load("1x00000000000000000000AA");
    await mount(<RobotCheck action="signup" resetKey={{}} />);
    await act(async () => root!.unmount());
    root = null;
    expect(api.remove).toHaveBeenCalledWith("w1");
  });

  it("draws nothing and stops nothing without a site key", async () => {
    const { RobotCheck } = await load("");
    const action = vi.fn(async () => {});
    await mount(
      <form action={action}>
        <RobotCheck action="signup" resetKey={{}} />
        <button type="submit">Go</button>
      </form>,
    );
    expect(api.render).not.toHaveBeenCalled();
    expect(host!.querySelector('[data-testid="robot-check"]')).toBeNull();
    await act(async () => host!.querySelector("button")!.click());
    expect(action).toHaveBeenCalledTimes(1);
  });
});
