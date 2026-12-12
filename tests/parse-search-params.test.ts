import { describe, expect, it } from "vitest";
import { parseSearchFilters } from "@/lib/api/parse-search-params";

describe("parseSearchFilters", () => {
  it("drops only an overlong q while keeping every other filter", () => {
    const filters = parseSearchFilters(
      new URLSearchParams({
        eventId: "ev-2026",
        q: "a".repeat(161),
        lat: "-6.9175",
        lng: "107.6191",
        radiusKm: "25",
        sort: "nearest",
        page: "3",
      })
    );

    expect(filters.q).toBeUndefined();
    expect(filters.eventId).toBe("ev-2026");
    expect(filters.lat).toBe(-6.9175);
    expect(filters.lng).toBe(107.6191);
    expect(filters.radiusKm).toBe(25);
    expect(filters.sort).toBe("nearest");
    expect(filters.page).toBe(3);
  });

  it("drops only an invalid enum while keeping bbox and other filters", () => {
    const filters = parseSearchFilters(
      new URLSearchParams({
        eventId: "ev-2026",
        bbox: "107.55,-6.98,107.7,-6.85",
        sort: "terdekat",
        persaingan: "mustahil",
      })
    );

    expect(filters.sort).toBeUndefined();
    expect(filters.persaingan).toBeUndefined();
    expect(filters.eventId).toBe("ev-2026");
    expect(filters.bbox).toEqual([107.55, -6.98, 107.7, -6.85]);
  });

  it("still parses an all-valid query", () => {
    const filters = parseSearchFilters(
      new URLSearchParams({
        q: "perawat",
        jenjang: "S-1",
        sort: "most_slots",
        limit: "999",
      })
    );

    expect(filters.q).toBe("perawat");
    expect(filters.jenjang).toBe("S-1");
    expect(filters.sort).toBe("most_slots");
    expect(filters.limit).toBe(100);
  });
});
