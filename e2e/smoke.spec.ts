import { test, expect } from "@playwright/test";

test("home renders in the house fonts", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("The MPRE, Complete");
  const font = await page
    .getByRole("heading", { level: 1 })
    .evaluate((el) => getComputedStyle(el).fontFamily);
  expect(font).toContain("Bricolage");
});

// W2 in the December audit: a visitor is told what the page is for, with a
// new account first and sign-in second.
test("an account-only page tells a visitor what it is for", async ({ page }) => {
  await page.goto("/mpre/today");
  await expect(page).toHaveURL(/\/account\?next=%2Fmpre%2Ftoday/);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
  await expect(main).toContainText("Your study plan for the day");
  await expect(main.getByRole("link").first()).toHaveText("Create a free account");
  await expect(main.getByRole("link").first()).toHaveAttribute("href", "/sign-up?next=%2Fmpre%2Ftoday");
  await main.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fmpre%2Ftoday/);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

// The shell itself is only visible signed in, so the cookie contract is
// asserted through the prefs API instead.
test("prefs api accepts and rejects values", async ({ page }) => {
  const r = await page.request.post("/api/prefs", { data: { key: "obr-shell", value: "expanded" } });
  expect(r.ok()).toBeTruthy();
  const bad = await page.request.post("/api/prefs", { data: { key: "obr-shell", value: "sideways" } });
  expect(bad.status()).toBe(400);
});

// The uptime checker's address (`src/app/api/health/route.ts`). It asks the
// database, so a 200 here is a database that answers. Visits in a row, until
// one comes from the worker's own memory (30 seconds) and not from a new
// question. Up to forty: the live site answers from many running copies of
// the worker, each with a memory of its own (five visits were too few on
// 24 Dec 2026, when 43 of 60 were remembered).
test("the health address says ok, is not cached, and sets no cookie", async ({ request }) => {
  test.skip(
    !process.env.E2E_BASE_URL && !process.env.DATABASE_URL,
    "needs a database: set DATABASE_URL",
  );
  const kinds: string[] = [];
  for (let i = 0; i < 40 && !(i >= 5 && kinds.includes("remembered")); i++) {
    const res = await request.get("/api/health");
    expect(res.status()).toBe(200);
    expect(await res.text()).toBe("ok");
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(res.headers()["set-cookie"]).toBeUndefined();
    kinds.push(res.headers()["x-obr-health"]);
  }
  expect(kinds.every((k) => k === "asked" || k === "remembered")).toBe(true);
  expect(kinds).toContain("remembered");
});
