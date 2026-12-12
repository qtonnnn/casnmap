import { afterEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/sync/route";

const lastManualSyncKey = "__casnmapLastManualSyncMs";

describe("POST /api/sync guards", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>)[lastManualSyncKey];
  });

  it("rejects cross-origin requests", async () => {
    const res = await POST(
      new Request("http://localhost/api/sync", {
        method: "POST",
        headers: { origin: "https://evil.example" },
      })
    );
    expect(res.status).toBe(403);
  });

  it("rate limits repeated manual syncs", async () => {
    (globalThis as Record<string, unknown>)[lastManualSyncKey] = Date.now();
    const res = await POST(
      new Request("http://localhost/api/sync", { method: "POST" })
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
  });
});
