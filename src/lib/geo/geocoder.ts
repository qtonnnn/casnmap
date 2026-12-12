import type { GeoPrecision } from "@/types/formation";
import type { SqliteDatabase } from "@/lib/db/connection";
import { haversineKm, isWithinIndonesia } from "./distance";
import { parseSscasnLocation, type ParsedLocation } from "./parser";

export interface GeocodeResult {
  lat: number | null;
  lng: number | null;
  geo_precision: GeoPrecision;
  geo_label: string | null;
  provinsi_nm: string | null;
  kabkota_nm: string | null;
  parsed: ParsedLocation;
}

export interface GeocodeOptions {
  enableOsm?: boolean;
  db?: SqliteDatabase;
  userAgent?: string;
  fetchImpl?: typeof fetch;
  memoryCache?: Map<string, GeocodeResult>;
  skipDbCacheWrite?: boolean;
}

let lastNominatimCallMs = 0;

async function throttleNominatim(): Promise<void> {
  const now = Date.now();
  const waitMs = Math.max(0, 1100 - (now - lastNominatimCallMs));
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  lastNominatimCallMs = Date.now();
}

async function queryNominatim(
  query: string,
  userAgent: string,
  fetchImpl: typeof fetch
): Promise<{ lat: number; lng: number; displayName: string } | null> {
  try {
    await throttleNominatim();
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", query);
    url.searchParams.set("format", "json");
    url.searchParams.set("countrycodes", "id");
    url.searchParams.set("limit", "1");

    const res = await fetchImpl(url.toString(), {
      headers: {
        "User-Agent": userAgent,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as Array<{
      lat?: string;
      lon?: string;
      display_name?: string;
    }>;
    if (!Array.isArray(data) || data.length === 0) return null;
    const lat = Number(data[0].lat);
    const lng = Number(data[0].lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (!isWithinIndonesia(lat, lng)) return null;

    return {
      lat,
      lng,
      displayName: data[0].display_name ?? query,
    };
  } catch {
    return null;
  }
}

function readGeocodeCache(
  db: SqliteDatabase | undefined,
  queryKey: string
): {
  lat: number | null;
  lng: number | null;
  geo_precision: GeoPrecision;
  display_name: string | null;
} | null {
  if (!db || !queryKey) return null;
  const row = db
    .prepare(
      "SELECT lat, lng, geo_precision, display_name FROM geocode_cache WHERE query_key = ?"
    )
    .get(queryKey);
  if (!row) return null;
  return {
    lat: row.lat == null ? null : Number(row.lat),
    lng: row.lng == null ? null : Number(row.lng),
    geo_precision: String(row.geo_precision) as GeoPrecision,
    display_name: row.display_name ? String(row.display_name) : null,
  };
}

function writeGeocodeCache(
  db: SqliteDatabase | undefined,
  queryKey: string,
  entry: {
    lat: number | null;
    lng: number | null;
    geo_precision: GeoPrecision;
    display_name: string | null;
    provider: string;
  }
): void {
  if (!db || !queryKey) return;
  db.prepare(
    `INSERT INTO geocode_cache (query_key, lat, lng, geo_precision, display_name, provider, cached_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(query_key) DO UPDATE SET
       lat = excluded.lat,
       lng = excluded.lng,
       geo_precision = excluded.geo_precision,
       display_name = excluded.display_name,
       provider = excluded.provider,
       cached_at = excluded.cached_at`
  ).run(
    queryKey,
    entry.lat,
    entry.lng,
    entry.geo_precision,
    entry.display_name,
    entry.provider,
    new Date().toISOString()
  );
}

/**
 * Multi-level geocoding waterfall:
 * 1. In-memory memoization (for fast 30k+ bulk syncs) & SQLite `geocode_cache`
 * 2. Curated verified landmarks (PTN/UIN/Politeknik, RSUP, Taman Nasional) -> `exact_unit`
 *    (respecting leaf Kab/Kota override when e.g. RSUP pembina supervises an RSUD in another regency)
 * 3. Optional OpenStreetMap Nominatim lookup when `enableOsm: true` -> `exact_unit`
 * 4. Complete 514 Kabupaten/Kota Indonesia master centroids -> `regency_centroid`
 * 5. Central Ministry HQ -> `exact_unit`, or 38 Province centroids -> `province_centroid`, or `national`
 */
export async function geocodeSscasnLocation(
  insNm: string,
  lokasiNm: string,
  options: GeocodeOptions = {}
): Promise<GeocodeResult> {
  const {
    enableOsm = false,
    db,
    userAgent = "CASNMap/1.0 (+https://github.com/casnmap)",
    fetchImpl = fetch,
    memoryCache,
    skipDbCacheWrite = false,
  } = options;

  const memoKey = `${insNm}||${lokasiNm}`;
  if (memoryCache?.has(memoKey)) {
    return memoryCache.get(memoKey)!;
  }

  const parsed = parseSscasnLocation(insNm, lokasiNm);
  const storeAndReturn = (result: GeocodeResult): GeocodeResult => {
    memoryCache?.set(memoKey, result);
    return result;
  };

  if (parsed.isNational) {
    return storeAndReturn({
      lat: null,
      lng: null,
      geo_precision: "national",
      geo_label: "Penempatan Nasional / Regional",
      provinsi_nm: null,
      kabkota_nm: null,
      parsed,
    });
  }

  // Check persistent DB cache when OSM mode is on or DB cache is available
  if (db && (enableOsm || !skipDbCacheWrite)) {
    const cached = readGeocodeCache(db, parsed.normalizedQueryKey);
    if (cached && cached.lat != null && cached.lng != null) {
      const canUpgradeToExact =
        enableOsm &&
        parsed.specificUnit != null &&
        cached.geo_precision !== "exact_unit";
      if (!canUpgradeToExact) {
        return storeAndReturn({
          lat: cached.lat,
          lng: cached.lng,
          geo_precision: cached.geo_precision,
          geo_label:
            cached.display_name ??
            parsed.matchedLandmark?.label ??
            parsed.matchedKabKota?.name ??
            parsed.matchedProvinsi?.name ??
            lokasiNm,
          provinsi_nm:
            parsed.matchedProvinsi?.name ??
            parsed.matchedLandmark?.provinsi ??
            parsed.matchedMinistryHq?.provinsi ??
            null,
          kabkota_nm:
            parsed.matchedKabKota?.name ??
            parsed.matchedLandmark?.kabkota ??
            parsed.matchedMinistryHq?.kabkota ??
            null,
          parsed,
        });
      }
    }
  }

  // Tier 1A: Verified Indonesian Landmark (Campus / RSUP / National Park)
  // Prefer landmark unless leaf segment explicitly named a DIFFERENT regency (e.g. RSUP Padang -> RSUD Natuna)
  if (
    parsed.matchedLandmark &&
    (!parsed.matchedKabKota ||
      parsed.matchedKabKota.name === parsed.matchedLandmark.kabkota)
  ) {
    const lm = parsed.matchedLandmark;
    if (!skipDbCacheWrite) {
      writeGeocodeCache(db, parsed.normalizedQueryKey, {
        lat: lm.lat,
        lng: lm.lng,
        geo_precision: "exact_unit",
        display_name: lm.label,
        provider: "landmark_master",
      });
    }
    return storeAndReturn({
      lat: lm.lat,
      lng: lm.lng,
      geo_precision: "exact_unit",
      geo_label: lm.label,
      provinsi_nm: lm.provinsi,
      kabkota_nm: lm.kabkota,
      parsed,
    });
  }

  // Tier 1B: Optional OpenStreetMap Nominatim for specific work unit
  if (enableOsm && parsed.specificUnit) {
    const queryParts = [
      parsed.specificUnit,
      parsed.matchedKabKota?.name ?? "",
      parsed.matchedProvinsi?.name ?? "",
      "Indonesia",
    ].filter(Boolean);

    const osmHit = await queryNominatim(
      queryParts.join(", "),
      userAgent,
      fetchImpl
    );

    if (osmHit) {
      const anchor = parsed.matchedKabKota ?? parsed.matchedProvinsi;
      const maxAllowedDistanceKm = parsed.matchedKabKota ? 80 : 250;
      const isConsistent =
        !anchor ||
        haversineKm(anchor.lat, anchor.lng, osmHit.lat, osmHit.lng) <=
          maxAllowedDistanceKm;

      if (isConsistent) {
        const label = [
          parsed.specificUnit,
          parsed.matchedKabKota?.name,
          parsed.matchedProvinsi?.name,
        ]
          .filter(Boolean)
          .join(", ");

        writeGeocodeCache(db, parsed.normalizedQueryKey, {
          lat: osmHit.lat,
          lng: osmHit.lng,
          geo_precision: "exact_unit",
          display_name: label,
          provider: "nominatim",
        });

        return storeAndReturn({
          lat: osmHit.lat,
          lng: osmHit.lng,
          geo_precision: "exact_unit",
          geo_label: label,
          provinsi_nm: parsed.matchedProvinsi?.name ?? null,
          kabkota_nm: parsed.matchedKabKota?.name ?? null,
          parsed,
        });
      }
    }
  }

  // Tier 2A: Matched Kabupaten / Kota from complete 514 Kab/Kota master
  if (parsed.matchedKabKota) {
    const label = parsed.specificUnit
      ? `${parsed.specificUnit} (${parsed.matchedKabKota.name}, ${parsed.matchedKabKota.provinsi})`
      : `${parsed.matchedKabKota.name}, ${parsed.matchedKabKota.provinsi}`;

    if (!skipDbCacheWrite) {
      writeGeocodeCache(db, parsed.normalizedQueryKey, {
        lat: parsed.matchedKabKota.lat,
        lng: parsed.matchedKabKota.lng,
        geo_precision: "regency_centroid",
        display_name: label,
        provider: "wilayah_master",
      });
    }

    return storeAndReturn({
      lat: parsed.matchedKabKota.lat,
      lng: parsed.matchedKabKota.lng,
      geo_precision: "regency_centroid",
      geo_label: label,
      provinsi_nm: parsed.matchedKabKota.provinsi,
      kabkota_nm: parsed.matchedKabKota.name,
      parsed,
    });
  }

  // Tier 2B: Known Central Ministry HQ
  if (parsed.isCentralHq && parsed.matchedMinistryHq) {
    const hq = parsed.matchedMinistryHq;
    if (!skipDbCacheWrite) {
      writeGeocodeCache(db, parsed.normalizedQueryKey, {
        lat: hq.lat,
        lng: hq.lng,
        geo_precision: "exact_unit",
        display_name: hq.label,
        provider: "ministry_hq",
      });
    }

    return storeAndReturn({
      lat: hq.lat,
      lng: hq.lng,
      geo_precision: "exact_unit",
      geo_label: hq.label,
      provinsi_nm: hq.provinsi,
      kabkota_nm: hq.kabkota,
      parsed,
    });
  }

  // Tier 3: Matched Province centroid
  if (parsed.matchedProvinsi) {
    const label = parsed.specificUnit
      ? `${parsed.specificUnit} (Provinsi ${parsed.matchedProvinsi.name})`
      : `Provinsi ${parsed.matchedProvinsi.name}`;
    if (!skipDbCacheWrite) {
      writeGeocodeCache(db, parsed.normalizedQueryKey, {
        lat: parsed.matchedProvinsi.lat,
        lng: parsed.matchedProvinsi.lng,
        geo_precision: "province_centroid",
        display_name: label,
        provider: "wilayah_master",
      });
    }

    return storeAndReturn({
      lat: parsed.matchedProvinsi.lat,
      lng: parsed.matchedProvinsi.lng,
      geo_precision: "province_centroid",
      geo_label: label,
      provinsi_nm: parsed.matchedProvinsi.name,
      kabkota_nm: null,
      parsed,
    });
  }

  // Fallback for unspecified central ministry: treat as National
  if (parsed.instansiKategori === "pusat") {
    return storeAndReturn({
      lat: null,
      lng: null,
      geo_precision: "national",
      geo_label: `${insNm} (Penempatan Nasional / Kantor Pusat)`,
      provinsi_nm: null,
      kabkota_nm: null,
      parsed,
    });
  }

  return storeAndReturn({
    lat: null,
    lng: null,
    geo_precision: "unresolved",
    geo_label: lokasiNm,
    provinsi_nm: null,
    kabkota_nm: null,
    parsed,
  });
}
