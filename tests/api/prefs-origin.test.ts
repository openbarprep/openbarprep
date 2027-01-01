import { describe, it, expect } from "vitest";
import { POST } from "@/app/api/prefs/route";

const post = (headers: Record<string, string>, body: unknown) =>
  POST(
    new Request("http://localhost:3000/api/prefs", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );

// The route sets cookies, so only the paths that return before touching
// `cookies()` are exercised here; a real cookie write needs a request scope.
describe("POST /api/prefs origin check", () => {
  it("refuses a cross-origin post with 403", async () => {
    const res = await post({ origin: "https://evil.example" }, { key: "obr-theme", value: "dark" });
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({ ok: false });
  });

  it("lets a same-origin post past the check (400 on the body, not 403)", async () => {
    const res = await post({ origin: "http://localhost:3000" }, { key: "nope", value: "dark" });
    expect(res.status).toBe(400);
  });

  it("lets a post with no origin header past the check", async () => {
    const res = await post({}, { key: "nope", value: "dark" });
    expect(res.status).toBe(400);
  });
});
