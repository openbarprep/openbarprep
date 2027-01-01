/**
 * The public frame, in both of the states it now has.
 *
 * It used to have one. Every page under it — the course page, the downloads,
 * About, Terms, Privacy, Corrections — offered "Sign in" to everybody,
 * including the reader who was already signed in and had just walked out of
 * the study shell to check a correction. That is the frame telling a reader
 * their account does not exist.
 *
 * So it resolves the session the way the study layout does: the auth cookie
 * is a string comparison, and `currentUser()` is asked ONLY when the cookie is
 * there. Both halves of that are under test here, because the cheap half is
 * the half that rots: a frame that asks the auth server on every visitor's
 * every page view would still render correctly and would still be wrong.
 *
 * The initials it prints are the study header's initials, off the reader's
 * saved name, and the profile read behind them is stubbed here for the same
 * reason the session is: what is under test is WHEN the frame asks, not what
 * a database would have said. In a real request `currentUser` and
 * `readDisplayName` are both `React.cache`d, so the two of them are one round
 * trip and one query however many times the frame calls them.
 *
 * The cookie store, the session and the profile read are stubbed. Nothing
 * here touches Supabase or the database.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/** The cookies this request carries, by name. */
let cookieNames: string[] = [];
/** Their values, where a test cares (the theme cookie). */
let cookieValues: Record<string, string> = {};
/** The session `currentUser()` hands back, and how often it was asked. */
let user: { email: string | null } | null = null;
const asked = vi.fn();
/** The name on the profile row, and how often the profile was read. */
let displayName: string | null = null;
const profileRead = vi.fn();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => cookieNames.map((name) => ({ name, value: cookieValues[name] })),
  }),
}));

vi.mock("@/lib/supabase/server", async () => {
  const real = await vi.importActual<typeof import("@/lib/supabase/server")>(
    "@/lib/supabase/server",
  );
  return {
    // The real cookie-name test: what is stubbed is the round trip, not the
    // rule for when to make it.
    hasSupabaseSession: real.hasSupabaseSession,
    currentUser: async () => {
      asked();
      return user;
    },
  };
});

vi.mock("@/app/(study)/[course]/enrollment-read", () => ({
  readDisplayName: async () => {
    profileRead();
    return displayName;
  },
}));

const { PublicFrame } = await import("@/components/public/PublicFrame");

/** One `sb-…-auth-token` cookie, spelled the way the library spells it. */
const SIGNED_IN = ["sb-abcdefgh-auth-token", "obr-theme"];

async function render(): Promise<string> {
  return renderToStaticMarkup(await PublicFrame({ children: <p>Body</p> }));
}

beforeEach(() => {
  cookieNames = [];
  cookieValues = {};
  user = null;
  displayName = null;
  asked.mockClear();
  profileRead.mockClear();
});

describe("a visitor with no account", () => {
  it("is offered the way to make one", async () => {
    const html = await render();
    expect(html).toContain('href="/sign-in"');
    expect(html).toContain(">Sign in<");
    expect(html).not.toContain("pubnav-you");
  });

  /**
   * With no cookie there is nothing to verify, and `getUser()` would spend a
   * round trip on the auth server proving it — on every page view of every
   * house page, for every visitor who has never signed up. This is the whole
   * cost argument for reading the session here at all.
   */
  it("costs no round trip at all, and no query either", async () => {
    await render();
    expect(asked).not.toHaveBeenCalled();
    expect(profileRead).not.toHaveBeenCalled();
  });

  it("asks nothing either when the cookies are somebody else's", async () => {
    cookieNames = ["obr-theme", "obr-shell", "sb-abcdefgh-something-else"];
    await render();
    expect(asked).not.toHaveBeenCalled();
    expect(await render()).toContain(">Sign in<");
  });
});

describe("a reader who is already signed in", () => {
  beforeEach(() => {
    cookieNames = SIGNED_IN;
    user = { email: "reader@example.com" };
  });

  it("is shown their initials and the way back into the course", async () => {
    const html = await render();
    expect(html).toContain("pubnav-you");
    expect(html).toContain(">RE<");
    expect(html).toContain('href="/mpre/today"');
    expect(html).toContain('href="/mpre/settings"');
    expect(html).toContain('aria-label="Account RE"');
    // And is not told to sign in to the account they are holding.
    expect(html).not.toContain(">Sign in<");
    expect(html).not.toContain('href="/sign-in"');
  });

  /**
   * One round trip and one query. The query is the price of the box agreeing
   * with the study header, and it is bounded: a signed-in reader, a house
   * page, one profile row. A visitor pays neither (above).
   */
  it("asks the auth server once and the profile once", async () => {
    await render();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(profileRead).toHaveBeenCalledTimes(1);
  });

  /**
   * THE WHOLE POINT. A reader called "E2E Reader" was "ER" inside the course
   * and "E2" the moment they stepped out to read a correction: one person,
   * two identities, on one site.
   */
  it("prints the name's initials, the same two the study header prints", async () => {
    displayName = "E2E Reader";
    const html = await render();
    expect(html).toContain(">ER<");
    expect(html).toContain('aria-label="Account ER"');
    expect(html).not.toContain(">RE<");
  });

  /**
   * And falls back to the address for a reader who has never saved a name, or
   * whose profile would not read: `readDisplayName` answers null for both,
   * which is the same answer the study layout works from.
   */
  it("falls back to the address when there is no name on the profile", async () => {
    displayName = null;
    expect(await render()).toContain(">RE<");
    displayName = "   ";
    expect(await render()).toContain(">RE<");
  });

  /**
   * A cookie the auth server refuses is a signed-out reader, not a crash and
   * not an empty box: the frame falls all the way back to "Sign in".
   */
  it("falls back to Sign in when the cookie no longer verifies", async () => {
    user = null;
    const html = await render();
    expect(asked).toHaveBeenCalledTimes(1);
    // No session, so nothing to name: the profile is never opened.
    expect(profileRead).not.toHaveBeenCalled();
    expect(html).toContain(">Sign in<");
    expect(html).not.toContain("pubnav-you");
  });

  it("prints no box for a session with no address on it", async () => {
    user = { email: null };
    const html = await render();
    expect(html).toContain(">Sign in<");
    expect(html).not.toContain("pubnav-you");
  });
});

/**
 * The footer's separators, in the markup that produces them: each dot sits
 * INSIDE the span that closes on it, so at 390 — where the run wraps — no
 * line can open on a separator pointing back at nothing.
 */
describe("the footer's separators", () => {
  it("bind each dot to the word before it, and print none after the last", async () => {
    const html = await render();
    const foot = html.slice(html.indexOf("pubfoot-in"));
    expect(foot.match(/class="pubfoot-sep"/g)).toHaveLength(5);
    // House · Terms · Privacy · Corrections · Code · Contact — the last word carries
    // no dot, and it is the address rather than a route.
    expect(foot).toContain(
      '<span class="nodot pubfoot-item"><a href="mailto:hello@openbarprep.com" class="tap">Contact</a></span>',
    );
    // And no item OPENS on one.
    expect(foot).not.toMatch(/pubfoot-item"><span class="pubfoot-sep"/);
  });
});

/**
 * The dark-mode switch on the house pages (F2-25 in the October audit). The
 * frame reads the theme cookie it already has in hand, so the switch's first
 * paint is right; it costs no round trip, signed in or not.
 */
describe("the theme switch", () => {
  it("is in the bar, after the menu, named by its word", async () => {
    const html = await render();
    const bar = html.slice(html.indexOf('<header class="pubbar">'), html.indexOf("</header>"));
    expect(bar).toMatch(/<\/nav><button type="button" aria-pressed="false" class="pubtheme tap">Dark<\/button>/);
    expect(asked).not.toHaveBeenCalled();
  });

  it("is pressed when the cookie says dark", async () => {
    cookieNames = ["obr-theme"];
    cookieValues = { "obr-theme": "dark" };
    expect(await render()).toContain('aria-pressed="true" class="pubtheme tap"');
  });

  it("ignores a cookie that is neither theme", async () => {
    cookieNames = ["obr-theme"];
    cookieValues = { "obr-theme": "purple" };
    expect(await render()).toContain('aria-pressed="false" class="pubtheme tap"');
  });
});
