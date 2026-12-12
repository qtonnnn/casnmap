import { describe, expect, it } from "vitest";
import { parseSscasnLocation } from "@/lib/geo/parser";
import { geocodeSscasnLocation } from "@/lib/geo/geocoder";
import { openDatabase } from "@/lib/db/connection";

describe("Indonesian SSCASN location parser & multi-level geocoder", () => {
  it("disambiguates Kab. Bandung vs Kota Bandung and extracts specific Puskesmas unit", () => {
    const parsedKab = parseSscasnLocation(
      "Pemerintah Kab. Bandung",
      "DINAS KESEHATAN | UPTD PUSKESMAS SOREANG"
    );
    expect(parsedKab.instansiKategori).toBe("daerah");
    expect(parsedKab.isNational).toBe(false);
    expect(parsedKab.matchedKabKota?.name).toBe("Kab. Bandung");
    expect(parsedKab.matchedProvinsi?.name).toBe("Jawa Barat");
    expect(parsedKab.specificUnit).toBe("UPTD PUSKESMAS SOREANG");

    const parsedKota = parseSscasnLocation(
      "Pemerintah Kota Bandung",
      "DINAS KOMUNIKASI DAN INFORMATIKA KOTA BANDUNG"
    );
    expect(parsedKota.matchedKabKota?.name).toBe("Kota Bandung");
  });

  it("extracts regional branch city from central ministry placement", () => {
    const parsed = parseSscasnLocation(
      "Kementerian Keuangan",
      "DIREKTORAT JENDERAL PAJAK | KPP PRATAMA MALANG SELATAN"
    );
    expect(parsed.instansiKategori).toBe("pusat");
    expect(parsed.isNational).toBe(false);
    expect(parsed.matchedKabKota?.name).toBe("Kota Malang");
    expect(parsed.matchedProvinsi?.name).toBe("Jawa Timur");
    expect(parsed.specificUnit).toBe("KPP PRATAMA MALANG SELATAN");
  });

  it("detects nationwide / Penempatan Seluruh Indonesia accurately", () => {
    const parsed = parseSscasnLocation(
      "Kejaksaan Republik Indonesia",
      "KEJAKSAAN AGUNG RI | PENEMPATAN SELURUH WILAYAH INDONESIA"
    );
    expect(parsed.isNational).toBe(true);
    expect(parsed.instansiKategori).toBe("pusat");
  });

  it("upgrades a coarse cached centroid to exact_unit when enableOsm is on and a specific unit exists", async () => {
    const db = openDatabase(":memory:");
    try {
      const insNm = "Pemerintah Kab. Bandung";
      const lokasiNm = "DINAS KESEHATAN | UPTD PUSKESMAS SOREANG";
      const parsed = parseSscasnLocation(insNm, lokasiNm);
      expect(parsed.specificUnit).toBe("UPTD PUSKESMAS SOREANG");

      db.prepare(
        `INSERT INTO geocode_cache (query_key, lat, lng, geo_precision, display_name, provider, cached_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        parsed.normalizedQueryKey,
        -7.05,
        107.52,
        "regency_centroid",
        "cached regency centroid",
        "wilayah_master",
        new Date().toISOString()
      );

      let fetchCalls = 0;
      const fetchImpl = (async () => {
        fetchCalls++;
        return new Response(
          JSON.stringify([
            { lat: "-7.01", lon: "107.55", display_name: "Puskesmas Soreang" },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as unknown as typeof fetch;

      const upgraded = await geocodeSscasnLocation(insNm, lokasiNm, {
        db,
        enableOsm: true,
        fetchImpl,
      });

      expect(fetchCalls).toBe(1);
      expect(upgraded.geo_precision).toBe("exact_unit");
      expect(upgraded.lat).toBe(-7.01);
      expect(upgraded.lng).toBe(107.55);

      // Without a specific unit there is nothing to upgrade; coarse cache is still reused.
      const plainParsed = parseSscasnLocation(
        "Pemerintah Kota Bandung",
        "KOTA BANDUNG"
      );
      expect(plainParsed.specificUnit).toBeNull();
      db.prepare(
        `INSERT INTO geocode_cache (query_key, lat, lng, geo_precision, display_name, provider, cached_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        plainParsed.normalizedQueryKey,
        -6.9,
        107.6,
        "regency_centroid",
        "cached kota bandung",
        "wilayah_master",
        new Date().toISOString()
      );

      const cached = await geocodeSscasnLocation(
        "Pemerintah Kota Bandung",
        "KOTA BANDUNG",
        { db, enableOsm: true, fetchImpl }
      );

      expect(fetchCalls).toBe(1);
      expect(cached.geo_precision).toBe("regency_centroid");
      expect(cached.lat).toBe(-6.9);
    } finally {
      db.close();
    }
  });

  it("uses 3-tier waterfall and caches geocode results in SQLite", async () => {
    const db = openDatabase(":memory:");
    try {
      const regencyResult = await geocodeSscasnLocation(
        "Pemerintah Kab. Sleman",
        "DINAS PENDIDIKAN | SD NEGERI SLEMAN",
        { db, enableOsm: false }
      );
      expect(regencyResult.geo_precision).toBe("regency_centroid");
      expect(regencyResult.kabkota_nm).toBe("Kab. Sleman");
      expect(regencyResult.provinsi_nm).toBe("DI Yogyakarta");
      expect(regencyResult.lat).not.toBeNull();

      // Verify persistent cache row was saved
      const cacheCount = db
        .prepare("SELECT COUNT(*) as cnt FROM geocode_cache")
        .get();
      expect(Number(cacheCount?.cnt)).toBe(1);

      // Verify national returns null coordinates and 'national' precision
      const natResult = await geocodeSscasnLocation(
        "Badan Pusat Statistik",
        "PENEMPATAN SELURUH WILAYAH INDONESIA",
        { db, enableOsm: false }
      );
      expect(natResult.geo_precision).toBe("national");
      expect(natResult.lat).toBeNull();
      expect(natResult.lng).toBeNull();

      // Verify central ministry HQ resolves to exact_unit HQ coordinates
      const hqResult = await geocodeSscasnLocation(
        "Badan Kepegawaian Negara",
        "KANTOR PUSAT BKN | SEKRETARIAT UTAMA",
        { db, enableOsm: false }
      );
      expect(hqResult.geo_precision).toBe("exact_unit");
      expect(hqResult.kabkota_nm).toBe("Kota Jakarta Timur");
    } finally {
      db.close();
    }
  });
});
