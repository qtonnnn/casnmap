import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { openDatabase, type SqliteDatabase } from "@/lib/db/connection";
import { seedDatabase } from "@/lib/db/ensure-seeded";
import {
  buildFtsQuery,
  getFilterFacets,
  getFormationDetail,
  queryFormations,
  queryFormationsGeoJson,
  upsertFormationsBatch,
} from "@/lib/db/repository";

describe("SQLite R-Tree spatial & FTS5 formation repository", () => {
  let db: SqliteDatabase;

  beforeAll(async () => {
    db = openDatabase(":memory:");
    const res = await seedDatabase(db, { force: true });
    expect(res.upserted).toBeGreaterThan(150);
  });

  afterAll(() => {
    db.close();
  });

  it("returns only formations within radius sorted nearest-first and tracks nationalCount separately", () => {
    // Bandung City Center
    const bandungLat = -6.9175;
    const bandungLng = 107.6191;

    const withoutNat = queryFormations(db, {
      lat: bandungLat,
      lng: bandungLng,
      radiusKm: 25,
      includeNational: false,
      sort: "nearest",
    });

    expect(withoutNat.total).toBeGreaterThan(0);
    expect(withoutNat.nationalCount).toBeGreaterThan(0);
    expect(
      withoutNat.items.every(
        (item) =>
          item.geo_precision !== "national" &&
          item.distance_km != null &&
          item.distance_km <= 25
      )
    ).toBe(true);

    // Check ascending distance sort
    for (let i = 1; i < withoutNat.items.length; i++) {
      expect(withoutNat.items[i].distance_km!).toBeGreaterThanOrEqual(
        withoutNat.items[i - 1].distance_km!
      );
    }

    const withNat = queryFormations(db, {
      lat: bandungLat,
      lng: bandungLng,
      radiusKm: 25,
      includeNational: true,
      sort: "nearest",
      limit: 100,
    });

    expect(withNat.total).toBe(withoutNat.total + withoutNat.nationalCount);
    expect(withNat.items.some((item) => item.geo_precision === "national")).toBe(true);
  });

  it("applies bbox search when an anchor is set and sort is nearest without radius", () => {
    const bbox: [number, number, number, number] = [107.55, -6.98, 107.7, -6.85];

    const filtered = queryFormations(db, {
      lat: -6.9175,
      lng: 107.6191,
      bbox,
      sort: "nearest",
      limit: 100,
    });
    const nationwide = queryFormations(db, { sort: "nearest", limit: 1 });

    expect(filtered.total).toBeGreaterThan(0);
    expect(filtered.total).toBeLessThan(nationwide.total);
    expect(
      filtered.items.every(
        (item) =>
          item.lat != null &&
          item.lng != null &&
          item.lat >= bbox[1] &&
          item.lat <= bbox[3] &&
          item.lng >= bbox[0] &&
          item.lng <= bbox[2]
      )
    ).toBe(true);

    const geo = queryFormationsGeoJson(db, {
      lat: -6.9175,
      lng: 107.6191,
      bbox,
      sort: "nearest",
    });
    expect(geo.features.length).toBeGreaterThan(0);
    expect(
      geo.features.every((f) => {
        const [lng, lat] = f.geometry.coordinates;
        return lat >= bbox[1] && lat <= bbox[3] && lng >= bbox[0] && lng <= bbox[2];
      })
    ).toBe(true);
  });

  it("supports FTS5 search with special punctuation without SQL syntax errors", () => {
    expect(buildFtsQuery("S-1 Teknik (Informatika) + C++")).toBe(
      '"Teknik"* "Informatika"*'
    );

    const res = queryFormations(db, {
      q: "S-1 Pranata Komputer (Bandung)",
    });
    expect(res.total).toBeGreaterThan(0);
    expect(
      res.items.some((i) => i.jabatan_nm.toLowerCase().includes("pranata komputer"))
    ).toBe(true);
  });

  it("sorts by lowest_competition (highest chance) with nulls last", () => {
    const res = queryFormations(db, {
      sort: "lowest_competition",
      limit: 100,
    });
    expect(res.items.length).toBeGreaterThan(10);

    let seenNull = false;
    for (let i = 0; i < res.items.length; i++) {
      const r = res.items[i].rasio_persaingan;
      if (r == null) {
        seenNull = true;
      } else {
        expect(seenNull).toBe(false);
        if (i > 0 && res.items[i - 1].rasio_persaingan != null) {
          expect(r).toBeGreaterThanOrEqual(res.items[i - 1].rasio_persaingan!);
        }
      }
    }
  });

  it("returns GeoJSON points excluding national rows and exposes sibling formations in detail", () => {
    const geo = queryFormationsGeoJson(db, { jenisPengadaan: "CPNS" });
    expect(geo.type).toBe("FeatureCollection");
    expect(geo.features.length).toBeGreaterThan(20);
    expect(
      geo.features.every((f) => f.properties.geo_precision !== "national")
    ).toBe(true);

    // RSUD Dr. Soetomo Surabaya has 3 stacked formations at exact same coordinates
    const soetomoList = queryFormations(db, { q: "Soetomo" });
    expect(soetomoList.items.length).toBeGreaterThanOrEqual(2);
    const detail = getFormationDetail(db, String(soetomoList.items[0].id));
    expect(detail).not.toBeNull();
    expect(detail!.same_location_formations.length).toBeGreaterThanOrEqual(2);

    const facets = getFilterFacets(db);
    expect(facets.jenjang).toContain("S-1");
    expect(facets.jenisPengadaan).toContain("CPNS");
  });

  it("derives aggregated pin competition tier from the min ratio, not alphabetical MIN(text)", () => {
    const tempDb = openDatabase(":memory:");
    try {
      const { id: _id, distance_km: _distance, ...base } = queryFormations(db, {
        limit: 1,
      }).items[0];
      const records = Array.from({ length: 1201 }, (_, i) => ({
        ...base,
        formasi_id: `uuid-agg-${i}`,
        jumlah_formasi: 1,
        jumlah_pelamar: i < 600 ? 2 : null,
        rasio_persaingan: i < 600 ? 2 : null,
        tingkat_persaingan: i < 600 ? ("sepi" as const) : ("belum_tersedia" as const),
      }));

      upsertFormationsBatch(tempDb, records, { sourceType: "sscasn_api" });

      const geo = queryFormationsGeoJson(tempDb, {});
      expect(geo.meta.aggregated).toBe(true);
      expect(geo.features).toHaveLength(1);
      expect(geo.features[0].properties.site_count).toBe(1201);
      expect(geo.features[0].properties.rasio_persaingan).toBe(2);
      expect(geo.features[0].properties.tingkat_persaingan).toBe("sepi");
    } finally {
      tempDb.close();
    }
  });

  it("treats LIKE wildcard characters in attribute filters as literal text", () => {
    expect(queryFormations(db, { insNm: "%" }).total).toBe(0);
    expect(queryFormations(db, { pendidikan: "%" }).total).toBe(0);
    expect(queryFormations(db, { jenjang: "%" }).total).toBe(0);
    expect(queryFormations(db, { q: "%" }).total).toBe(0);
    expect(queryFormationsGeoJson(db, { insNm: "%" }).features).toHaveLength(0);

    // Normal substring searches must keep working after escaping.
    expect(queryFormations(db, { insNm: "Kementerian" }).total).toBeGreaterThan(0);
  });

  it("limits national same-location formations to the same event", () => {
    const tempDb = openDatabase(":memory:");
    try {
      const base = {
        event_id: "ev-a",
        nama_event: "Seleksi A",
        tahun: 2026,
        jenis_pengadaan: "CPNS",
        instansi_id: null,
        ins_nm: "Badan Pusat Statistik",
        instansi_kategori: "pusat" as const,
        jabatan_nm: "Statistisi Ahli Pertama",
        jenis_formasi_nm: "UMUM",
        lokasi_nm: "PENEMPATAN SELURUH WILAYAH INDONESIA",
        pendidikan: ["S-1 Statistika"],
        jenjang: ["S-1"],
        group_pendidikan: "Sarjana",
        jumlah_formasi: 1,
        jumlah_pelamar: null,
        rasio_persaingan: null,
        tingkat_persaingan: "belum_tersedia" as const,
        gaji_min: null,
        gaji_max: null,
        usia_min: null,
        usia_max: null,
        is_butuh_str: false,
        disable_allowed: false,
        persyaratan: [],
        deskripsi_jabatan: null,
        sscasn_url: "https://sscasn.bkn.go.id/daftar-formasi/",
        lat: null,
        lng: null,
        geo_precision: "national" as const,
        geo_label: "Penempatan Nasional / Regional",
        provinsi_nm: null,
        kabkota_nm: null,
        source_type: "sscasn_api" as const,
        updated_at: new Date().toISOString(),
      };

      upsertFormationsBatch(
        tempDb,
        [
          { ...base, formasi_id: "nat-ev-a" },
          {
            ...base,
            formasi_id: "nat-ev-b",
            event_id: "ev-b",
            nama_event: "Seleksi B",
            jabatan_nm: "Statistisi Ahli Muda",
          },
        ],
        { sourceType: "sscasn_api" }
      );

      const detail = getFormationDetail(tempDb, "nat-ev-a");
      expect(detail).not.toBeNull();
      expect(
        detail!.same_location_formations.map((item) => item.formasi_id)
      ).toEqual([]);
    } finally {
      tempDb.close();
    }
  });

  it("preserves row IDs across replaceAll syncs and resolves detail by immutable formasi_id UUID", () => {
    const tempDb = openDatabase(":memory:");
    try {
      const baseRec = {
        formasi_id: "uuid-unej-umum",
        event_id: "ev-2026",
        nama_event: "Seleksi CASN Nasional 2026",
        tahun: 2026,
        jenis_pengadaan: "CPNS",
        instansi_id: null,
        ins_nm: "Kementerian Pendidikan Tinggi, Sains, dan Teknologi",
        instansi_kategori: "pusat" as const,
        jabatan_nm: "Perawat Terampil",
        jenis_formasi_nm: "UMUM",
        lokasi_nm: "221 | Universitas Jember | Biro Keuangan dan Umum | RSPTN",
        pendidikan: ["D-III KEPERAWATAN"],
        jenjang: ["D-III"],
        group_pendidikan: "Diploma III",
        jumlah_formasi: 9,
        jumlah_pelamar: null,
        rasio_persaingan: null,
        tingkat_persaingan: "belum_tersedia" as const,
        gaji_min: 2500000,
        gaji_max: 6000000,
        usia_min: 18,
        usia_max: 35,
        is_butuh_str: true,
        disable_allowed: false,
        persyaratan: [],
        deskripsi_jabatan: null,
        sscasn_url: "https://sscasn.bkn.go.id/daftar-formasi/",
        lat: -8.1649,
        lng: 113.7169,
        geo_precision: "exact_unit" as const,
        geo_label: "Universitas Jember (Unej), Kab. Jember",
        provinsi_nm: "Jawa Timur",
        kabkota_nm: "Kab. Jember",
        source_type: "sscasn_api" as const,
        updated_at: new Date().toISOString(),
      };

      const staleRec = {
        ...baseRec,
        formasi_id: "uuid-stale-removed",
        jabatan_nm: "Removed Role",
      };

      upsertFormationsBatch(tempDb, [baseRec, staleRec], {
        sourceType: "sscasn_api",
        replaceAll: true,
      });

      const before = getFormationDetail(tempDb, "uuid-unej-umum");
      expect(before).not.toBeNull();
      const originalRowId = before!.id;

      // Second replaceAll sync removes staleRec but MUST keep originalRowId for uuid-unej-umum
      upsertFormationsBatch(tempDb, [{ ...baseRec, jumlah_formasi: 10 }], {
        sourceType: "sscasn_api",
        replaceAll: true,
      });

      const after = getFormationDetail(tempDb, "uuid-unej-umum");
      expect(after).not.toBeNull();
      expect(after!.id).toBe(originalRowId);
      expect(after!.jumlah_formasi).toBe(10);
      expect(after!.lokasi_nm).toContain("Universitas Jember");
      expect(getFormationDetail(tempDb, "uuid-stale-removed")).toBeNull();
    } finally {
      tempDb.close();
    }
  });
});
