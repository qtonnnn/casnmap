import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJson } from "@/lib/http";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchJson", () => {
  it("throws on non-2xx instead of returning the error body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "boom" }), { status: 500 }))
    );

    await expect(fetchJson("/api/formations")).rejects.toThrow("HTTP 500");
  });

  it("returns parsed JSON on success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ total: 3 }), { status: 200 }))
    );

    await expect(fetchJson("/api/formations")).resolves.toEqual({ total: 3 });
  });
});
