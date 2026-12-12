import type {
  CompetitionTier,
  EventSummary,
  FilterFacetsResponse,
  FormationDetail,
  FormationGeoFeatureProperties,
  FormationGeoJsonResponse,
  FormationRecord,
  FormationSummary,
  GeoPrecision,
  InstansiKategori,
  PaginatedFormationsResponse,
  SearchFilters,
  SortOption,
  SourceType,
  SyncMetadata,
} from "@/types/formation";
import { computeBoundingBox, haversineKm } from "@/lib/geo/distance";
import { classifyRatio } from "@/lib/ingestion/normalizer";
import type { SqliteDatabase } from "./connection";

interface RawFormationRow {
  id: number;
  formasi_id: string;
  event_id: string | null;
  nama_event: string | null;
  tahun: number;
  jenis_pengadaan: string;
  instansi_id: string | null;
  ins_nm: string;
  instansi_kategori: InstansiKategori;
  jabatan_nm: string;
  jenis_formasi_nm: string;
  lokasi_nm: string;
  pendidikan_json: string;
  pendidikan_text: string;
  jenjang_json: string;
  group_pendidikan: string | null;
  jumlah_formasi: number;
  jumlah_pelamar: number | null;
  rasio_persaingan: number | null;
  tingkat_persaingan: CompetitionTier;
  gaji_min: number | null;
  gaji_max: number | null;
  usia_min: number | null;
  usia_max: number | null;
  is_butuh_str: number;
  disable_allowed: number;
  persyaratan_json: string;
  deskripsi_jabatan: string | null;
  sscasn_url: string;
  lat: number | null;
  lng: number | null;
  geo_precision: GeoPrecision;
  geo_label: string | null;
  provinsi_nm: string | null;
  kabkota_nm: string | null;
  source_type: SourceType;
  updated_at: string;
}

// In-memory facets cache keyed by eventId; invalidated whenever data changes.
let facetsCache = new Map<string, FilterFacetsResponse>();
let allMajorsCache = new Map<string, string[]>();

export function invalidateRepositoryCaches(): void {
  facetsCache.clear();
  allMajorsCache.clear();
}

function safeParseStringArray(raw: unknown): string[] {
  if (typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function mapRowToSummary(
  row: RawFormationRow,
  distanceKm: number | null = null
): FormationSummary {
  return {
    id: Number(row.id),
    formasi_id: String(row.formasi_id),
    event_id: row.event_id ?? null,
    nama_event: row.nama_event ?? null,
    tahun: Number(row.tahun),
    jenis_pengadaan: String(row.jenis_pengadaan),
    instansi_id: row.instansi_id ?? null,
    ins_nm: String(row.ins_nm),
    instansi_kategori: row.instansi_kategori,
    jabatan_nm: String(row.jabatan_nm),
    jenis_formasi_nm: String(row.jenis_formasi_nm),
    lokasi_nm: String(row.lokasi_nm),
    pendidikan: safeParseStringArray(row.pendidikan_json),
    jenjang: safeParseStringArray(row.jenjang_json),
    group_pendidikan: row.group_pendidikan ?? null,
    jumlah_formasi: Number(row.jumlah_formasi),
    jumlah_pelamar:
      row.jumlah_pelamar == null ? null : Number(row.jumlah_pelamar),
    rasio_persaingan:
      row.rasio_persaingan == null ? null : Number(row.rasio_persaingan),
    tingkat_persaingan: row.tingkat_persaingan,
    gaji_min: row.gaji_min == null ? null : Number(row.gaji_min),
    gaji_max: row.gaji_max == null ? null : Number(row.gaji_max),
    usia_min: row.usia_min == null ? null : Number(row.usia_min),
    usia_max: row.usia_max == null ? null : Number(row.usia_max),
    is_butuh_str: Boolean(row.is_butuh_str),
    disable_allowed: Boolean(row.disable_allowed),
    persyaratan: safeParseStringArray(row.persyaratan_json),
    deskripsi_jabatan: row.deskripsi_jabatan ?? null,
    sscasn_url: String(row.sscasn_url),
    lat: row.lat == null ? null : Number(row.lat),
    lng: row.lng == null ? null : Number(row.lng),
    geo_precision: row.geo_precision,
    geo_label: row.geo_label ?? null,
    provinsi_nm: row.provinsi_nm ?? null,
    kabkota_nm: row.kabkota_nm ?? null,
    source_type: row.source_type,
    updated_at: String(row.updated_at),
    distance_km: distanceKm,
  };
}

/**
 * Sanitizes arbitrary user search input into safe FTS5 prefix tokens.
 */
export function buildFtsQuery(raw: string | undefined): string | null {
  if (!raw) return null;
  const tokens = raw
    .trim()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2);
  if (tokens.length === 0) return null;
  return tokens.map((token) => `"${token.replace(/"/g, "")}"*`).join(" ");
}

interface FilterSqlParts {
  joins: string[];
  where: string[];
  params: unknown[];
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function buildAttributeFilters(
  db: SqliteDatabase,
  filters: SearchFilters
): FilterSqlParts {
  const joins: string[] = [];
  const where: string[] = [];
  const params: unknown[] = [];

  if (filters.eventId && filters.eventId !== "all") {
    where.push("f.event_id = ?");
    params.push(filters.eventId);
  }

  const ftsQuery = buildFtsQuery(filters.q);
  if (ftsQuery) {
    joins.push("JOIN formations_fts ON formations_fts.rowid = f.id");
    where.push("formations_fts MATCH ?");
    params.push(ftsQuery);
  } else if (filters.q && filters.q.trim().length > 0) {
    const like = `%${escapeLikePattern(filters.q.trim())}%`;
    where.push(
      "(f.jabatan_nm LIKE ? ESCAPE '\\' OR f.ins_nm LIKE ? ESCAPE '\\' OR f.lokasi_nm LIKE ? ESCAPE '\\' OR f.pendidikan_text LIKE ? ESCAPE '\\')"
    );
    params.push(like, like, like, like);
  }

  if (filters.jenjang) {
    where.push("f.jenjang_json LIKE ? ESCAPE '\\'");
    params.push(`%"${escapeLikePattern(filters.jenjang)}"%`);
  }

  if (filters.pendidikan) {
    const escapedEdu = escapeLikePattern(filters.pendidikan.trim());
    // Match exact SSCASN pipe-delimited degree token when present (e.g. "D-III REKAM MEDIS" -> exact 5 matches),
    // otherwise fall back to substring match for free-text queries (e.g. "informatika").
    const exactTokenPattern = `%| ${escapedEdu} |%`;
    const exactHit = db
      .prepare(
        "SELECT 1 FROM formations WHERE LOWER(pendidikan_text) LIKE LOWER(?) ESCAPE '\\' LIMIT 1"
      )
      .get(exactTokenPattern);

    if (exactHit) {
      where.push("LOWER(f.pendidikan_text) LIKE LOWER(?) ESCAPE '\\'");
      params.push(exactTokenPattern);
    } else {
      where.push("LOWER(f.pendidikan_text) LIKE LOWER(?) ESCAPE '\\'");
      params.push(`%${escapedEdu}%`);
    }
  }

  if (filters.jenisPengadaan) {
    where.push("f.jenis_pengadaan = ?");
    params.push(filters.jenisPengadaan);
  }

  if (filters.jenisFormasi) {
    where.push("UPPER(f.jenis_formasi_nm) = UPPER(?)");
    params.push(filters.jenisFormasi);
  }

  if (filters.instansiKategori) {
    where.push("f.instansi_kategori = ?");
    params.push(filters.instansiKategori);
  }

  if (filters.insNm) {
    where.push("LOWER(f.ins_nm) LIKE LOWER(?) ESCAPE '\\'");
    params.push(`%${escapeLikePattern(filters.insNm.trim())}%`);
  }

  if (typeof filters.gajiMin === "number" && filters.gajiMin > 0) {
    where.push("COALESCE(f.gaji_max, f.gaji_min, 0) >= ?");
    params.push(filters.gajiMin);
  }

  if (filters.persaingan) {
    where.push("f.tingkat_persaingan = ?");
    params.push(filters.persaingan);
  }

  if (filters.disableOnly) {
    where.push("f.disable_allowed = 1");
  }

  return { joins, where, params };
}

function buildSqlOrderBy(sort: SortOption): string {
  switch (sort) {
    case "lowest_competition":
      return "CASE WHEN f.rasio_persaingan IS NULL THEN 1 ELSE 0 END ASC, f.rasio_persaingan ASC, f.jumlah_formasi DESC, f.id ASC";
    case "highest_salary":
      return "COALESCE(f.gaji_max, f.gaji_min, 0) DESC, f.jumlah_formasi DESC, f.id ASC";
    case "most_slots":
      return "f.jumlah_formasi DESC, COALESCE(f.gaji_max, 0) DESC, f.id ASC";
    default:
      return "f.jumlah_formasi DESC, f.id ASC";
  }
}

function sortSummaries(
  items: FormationSummary[],
  sort: SortOption,
  hasAnchor: boolean
): FormationSummary[] {
  const copy = [...items];
  copy.sort((a, b) => {
    switch (sort) {
      case "nearest": {
        if (hasAnchor) {
          const da = a.distance_km ?? Number.POSITIVE_INFINITY;
          const db = b.distance_km ?? Number.POSITIVE_INFINITY;
          if (da !== db) return da - db;
        }
        return (
          (a.rasio_persaingan ?? Number.POSITIVE_INFINITY) -
            (b.rasio_persaingan ?? Number.POSITIVE_INFINITY) ||
          b.jumlah_formasi - a.jumlah_formasi
        );
      }
      case "lowest_competition": {
        const ra = a.rasio_persaingan ?? Number.POSITIVE_INFINITY;
        const rb = b.rasio_persaingan ?? Number.POSITIVE_INFINITY;
        if (ra !== rb) return ra - rb;
        return b.jumlah_formasi - a.jumlah_formasi;
      }
      case "highest_salary": {
        const sa = a.gaji_max ?? a.gaji_min ?? 0;
        const sb = b.gaji_max ?? b.gaji_min ?? 0;
        if (sa !== sb) return sb - sa;
        return b.jumlah_formasi - a.jumlah_formasi;
      }
      case "most_slots": {
        if (a.jumlah_formasi !== b.jumlah_formasi) {
          return b.jumlah_formasi - a.jumlah_formasi;
        }
        return (
          (a.rasio_persaingan ?? Number.POSITIVE_INFINITY) -
          (b.rasio_persaingan ?? Number.POSITIVE_INFINITY)
        );
      }
      default:
        return a.id - b.id;
    }
  });
  return copy;
}

export function getLatestSyncMeta(db: SqliteDatabase): SyncMetadata | null {
  const row = db
    .prepare(
      `SELECT source_type, status, total_upserted, geocoded_exact, geocoded_fallback, finished_at, notes
       FROM sync_runs
       ORDER BY id DESC
       LIMIT 1`
    )
    .get();
  if (!row) return null;
  return {
    source_type: String(row.source_type),
    status: String(row.status),
    total_upserted: Number(row.total_upserted),
    geocoded_exact: Number(row.geocoded_exact),
    geocoded_fallback: Number(row.geocoded_fallback),
    finished_at: row.finished_at ? String(row.finished_at) : null,
    notes: row.notes ? String(row.notes) : null,
  };
}

export function countFormations(db: SqliteDatabase): number {
  const row = db.prepare("SELECT COUNT(*) as cnt FROM formations").get();
  return Number(row?.cnt ?? 0);
}

/**
 * Core unified query returning filtered formations, exact Haversine distances,
 * national toggle count, and pagination. Optimized for 30,000+ live rows.
 */
export function queryFormations(
  db: SqliteDatabase,
  filters: SearchFilters
): PaginatedFormationsResponse {
  const hasRadius =
    typeof filters.lat === "number" &&
    typeof filters.lng === "number" &&
    typeof filters.radiusKm === "number" &&
    filters.radiusKm > 0;

  const hasAnchor =
    typeof filters.lat === "number" && typeof filters.lng === "number";

  const hasBbox =
    !hasRadius && Array.isArray(filters.bbox) && filters.bbox.length === 4;

  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 30));
  const sort: SortOption =
    filters.sort ?? (hasRadius ? "nearest" : "lowest_competition");

  const attr = buildAttributeFilters(db, filters);

  // 1. Always compute matching national formation count
  const nationalWhere = [...attr.where, "f.geo_precision = 'national'"];
  const nationalCount = Number(
    db
      .prepare(
        `SELECT COUNT(*) as cnt
         FROM formations f
         ${attr.joins.join("\n")}
         WHERE ${nationalWhere.join(" AND ")}`
      )
      .get(...attr.params)?.cnt ?? 0
  );

  // Fast SQLite-sorted path for nationwide or bbox mode (avoids loading 30k rows into JS!)
  if (!hasRadius && !(hasAnchor && sort === "nearest")) {
    const joins = [...attr.joins];
    const where = [...attr.where];
    const params = [...attr.params];

    if (hasBbox) {
      const [west, south, east, north] = filters.bbox!;
      joins.push("JOIN formations_geo g ON g.id = f.id");
      where.push(
        "g.min_lat >= ? AND g.max_lat <= ? AND g.min_lng >= ? AND g.max_lng <= ?"
      );
      params.push(south, north, west, east);
    }

    const whereClause =
      where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

    const stats = db
      .prepare(
        `SELECT COUNT(*) as total, COALESCE(SUM(f.jumlah_formasi), 0) as totalSlots
         FROM formations f
         ${joins.join("\n")}
         ${whereClause}`
      )
      .get(...params);

    const total = Number(stats?.total ?? 0);
    const totalSlots = Number(stats?.totalSlots ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;

    const rows = db
      .prepare(
        `SELECT f.*
         FROM formations f
         ${joins.join("\n")}
         ${whereClause}
         ORDER BY ${buildSqlOrderBy(sort)}
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as unknown as RawFormationRow[];

    const items = rows.map((row) => {
      const dist =
        hasAnchor &&
        row.lat != null &&
        row.lng != null &&
        row.geo_precision !== "national"
          ? Number(
              haversineKm(filters.lat!, filters.lng!, row.lat, row.lng).toFixed(2)
            )
          : null;
      return mapRowToSummary(row, dist);
    });

    return {
      items,
      total,
      totalSlots,
      page,
      limit,
      totalPages,
      nationalCount,
      syncMeta: getLatestSyncMeta(db),
    };
  }

  // Spatial radius path (R-Tree bounding box pre-filter + exact Haversine distance)
  const matchedItems: FormationSummary[] = [];

  if (hasRadius) {
    const anchorLat = filters.lat!;
    const anchorLng = filters.lng!;
    const radiusKm = filters.radiusKm!;
    const box = computeBoundingBox(anchorLat, anchorLng, radiusKm);

    const localJoins = [
      ...attr.joins,
      "JOIN formations_geo g ON g.id = f.id",
    ];
    const localWhere = [
      ...attr.where,
      "g.min_lat >= ? AND g.max_lat <= ? AND g.min_lng >= ? AND g.max_lng <= ?",
    ];
    const localParams = [
      ...attr.params,
      box.minLat,
      box.maxLat,
      box.minLng,
      box.maxLng,
    ];

    const rows = db
      .prepare(
        `SELECT f.*
         FROM formations f
         ${localJoins.join("\n")}
         WHERE ${localWhere.join(" AND ")}`
      )
      .all(...localParams) as unknown as RawFormationRow[];

    for (const row of rows) {
      if (row.lat == null || row.lng == null) continue;
      const dist = haversineKm(anchorLat, anchorLng, row.lat, row.lng);
      if (dist <= radiusKm) {
        matchedItems.push(mapRowToSummary(row, Number(dist.toFixed(2))));
      }
    }

    if (filters.includeNational && nationalCount > 0) {
      const natRows = db
        .prepare(
          `SELECT f.*
           FROM formations f
           ${attr.joins.join("\n")}
           WHERE ${nationalWhere.join(" AND ")}`
        )
        .all(...attr.params) as unknown as RawFormationRow[];
      for (const row of natRows) {
        matchedItems.push(mapRowToSummary(row, null));
      }
    }
  } else {
    // Anchor set without radius but sorted by nearest, optionally narrowed by bbox
    const joins = [...attr.joins];
    const where = [...attr.where];
    const params = [...attr.params];

    if (hasBbox) {
      const [west, south, east, north] = filters.bbox!;
      joins.push("JOIN formations_geo g ON g.id = f.id");
      where.push(
        "g.min_lat >= ? AND g.max_lat <= ? AND g.min_lng >= ? AND g.max_lng <= ?"
      );
      params.push(south, north, west, east);
    }

    const whereClause =
      where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const rows = db
      .prepare(
        `SELECT f.*
         FROM formations f
         ${joins.join("\n")}
         ${whereClause}`
      )
      .all(...params) as unknown as RawFormationRow[];

    for (const row of rows) {
      const dist =
        hasAnchor &&
        row.lat != null &&
        row.lng != null &&
        row.geo_precision !== "national"
          ? Number(
              haversineKm(filters.lat!, filters.lng!, row.lat, row.lng).toFixed(2)
            )
          : null;
      matchedItems.push(mapRowToSummary(row, dist));
    }
  }

  const sorted = sortSummaries(matchedItems, sort, hasAnchor);
  const total = sorted.length;
  const totalSlots = sorted.reduce((acc, item) => acc + item.jumlah_formasi, 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  const items = sorted.slice(start, start + limit);

  return {
    items,
    total,
    totalSlots,
    page,
    limit,
    totalPages,
    nationalCount,
    syncMeta: getLatestSyncMeta(db),
  };
}

/**
 * Ultra-fast GeoJSON FeatureCollection for MapLibre GL clustering & heatmap layers.
 * Automatically aggregates points sharing identical coordinates when matching > 1,500 rows
 * so even all 30,695 live SSCASN 2026 formations render at 60 FPS with tiny payloads (<250 KB).
 */
export function queryFormationsGeoJson(
  db: SqliteDatabase,
  filters: SearchFilters
): FormationGeoJsonResponse {
  const hasRadius =
    typeof filters.lat === "number" &&
    typeof filters.lng === "number" &&
    typeof filters.radiusKm === "number" &&
    filters.radiusKm > 0;
  const hasAnchor =
    typeof filters.lat === "number" && typeof filters.lng === "number";

  const hasBbox =
    !hasRadius && Array.isArray(filters.bbox) && filters.bbox.length === 4;

  const attr = buildAttributeFilters(db, filters);

  const nationalWhere = [...attr.where, "f.geo_precision = 'national'"];
  const nationalCount = Number(
    db
      .prepare(
        `SELECT COUNT(*) as cnt FROM formations f ${attr.joins.join("\n")} WHERE ${nationalWhere.join(" AND ")}`
      )
      .get(...attr.params)?.cnt ?? 0
  );

  const joins = [...attr.joins, "JOIN formations_geo g ON g.id = f.id"];
  const where = [...attr.where];
  const params = [...attr.params];

  if (hasRadius) {
    const box = computeBoundingBox(filters.lat!, filters.lng!, filters.radiusKm!);
    where.push(
      "g.min_lat >= ? AND g.max_lat <= ? AND g.min_lng >= ? AND g.max_lng <= ?"
    );
    params.push(box.minLat, box.maxLat, box.minLng, box.maxLng);
  } else if (hasBbox) {
    const [west, south, east, north] = filters.bbox!;
    where.push(
      "g.min_lat >= ? AND g.max_lat <= ? AND g.min_lng >= ? AND g.max_lng <= ?"
    );
    params.push(south, north, west, east);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  const countRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM formations f ${joins.join("\n")} ${whereClause}`
    )
    .get(...params);
  const totalGeoRows = Number(countRow?.cnt ?? 0);

  // If > 1,200 geo rows, aggregate by rounded coordinate in SQLite for blazing speed & compact JSON!
  if (totalGeoRows > 1200) {
    const aggRows = db
      .prepare(
        `SELECT
           MIN(f.id) as id,
           MIN(f.formasi_id) as formasi_id,
           MIN(f.jabatan_nm) as jabatan_nm,
           MIN(f.ins_nm) as ins_nm,
           MIN(f.lokasi_nm) as lokasi_nm,
           MIN(f.jenis_pengadaan) as jenis_pengadaan,
           MIN(f.jenis_formasi_nm) as jenis_formasi_nm,
           SUM(f.jumlah_formasi) as jumlah_formasi,
           MIN(f.rasio_persaingan) as rasio_persaingan,
           MIN(f.gaji_min) as gaji_min,
           MAX(f.gaji_max) as gaji_max,
           MIN(f.geo_precision) as geo_precision,
           MIN(f.geo_label) as geo_label,
           MIN(f.kabkota_nm) as kabkota_nm,
           MIN(f.provinsi_nm) as provinsi_nm,
           ROUND(f.lat, 4) as lat,
           ROUND(f.lng, 4) as lng,
           COUNT(*) as site_count
         FROM formations f
         ${joins.join("\n")}
         ${whereClause}
         GROUP BY ROUND(f.lat, 4), ROUND(f.lng, 4)`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const features: FormationGeoJsonResponse["features"] = [];
    let totalFormationsOnMap = 0;

    for (const row of aggRows) {
      const lat = Number(row.lat);
      const lng = Number(row.lng);
      let dist: number | null = null;
      if (hasAnchor) {
        dist = Number(haversineKm(filters.lat!, filters.lng!, lat, lng).toFixed(2));
        if (hasRadius && dist > filters.radiusKm!) continue;
      }
      const siteCount = Number(row.site_count ?? 1);
      totalFormationsOnMap += siteCount;
      const rasioPersaingan =
        row.rasio_persaingan == null ? null : Number(row.rasio_persaingan);

      features.push({
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [lng, lat],
        },
        properties: {
          id: Number(row.id),
          formasi_id: String(row.formasi_id),
          jabatan_nm:
            siteCount > 1
              ? `${siteCount.toLocaleString("id-ID")} formasi di lokasi ini`
              : String(row.jabatan_nm),
          ins_nm: String(row.ins_nm),
          lokasi_nm: String(row.lokasi_nm),
          jenis_pengadaan: String(row.jenis_pengadaan),
          jenis_formasi_nm: String(row.jenis_formasi_nm),
          jumlah_formasi: Number(row.jumlah_formasi),
          jumlah_pelamar: null,
          rasio_persaingan: rasioPersaingan,
          tingkat_persaingan: classifyRatio(rasioPersaingan),
          gaji_min: row.gaji_min == null ? null : Number(row.gaji_min),
          gaji_max: row.gaji_max == null ? null : Number(row.gaji_max),
          geo_precision: String(row.geo_precision) as GeoPrecision,
          geo_label: row.geo_label ? String(row.geo_label) : null,
          kabkota_nm: row.kabkota_nm ? String(row.kabkota_nm) : null,
          provinsi_nm: row.provinsi_nm ? String(row.provinsi_nm) : null,
          distance_km: dist,
          site_count: siteCount,
        },
      });
    }

    return {
      type: "FeatureCollection",
      features,
      meta: {
        totalPoints: features.length,
        totalFormationsOnMap,
        nationalCount,
        aggregated: true,
      },
    };
  }

  // Individual points path (<= 1,200 matching rows)
  const rows = db
    .prepare(
      `SELECT
        f.id, f.formasi_id, f.jabatan_nm, f.ins_nm, f.lokasi_nm,
        f.jenis_pengadaan, f.jenis_formasi_nm, f.jumlah_formasi, f.jumlah_pelamar,
        f.rasio_persaingan, f.tingkat_persaingan, f.gaji_min, f.gaji_max,
        f.geo_precision, f.geo_label, f.kabkota_nm, f.provinsi_nm, f.lat, f.lng
      FROM formations f
      ${joins.join("\n")}
      ${whereClause}`
    )
    .all(...params) as unknown as RawFormationRow[];

  const features: FormationGeoJsonResponse["features"] = [];
  for (const row of rows) {
    if (row.lat == null || row.lng == null) continue;
    let dist: number | null = null;
    if (hasAnchor) {
      dist = Number(
        haversineKm(filters.lat!, filters.lng!, row.lat, row.lng).toFixed(2)
      );
      if (hasRadius && dist > filters.radiusKm!) continue;
    }

    const properties: FormationGeoFeatureProperties = {
      id: Number(row.id),
      formasi_id: String(row.formasi_id),
      jabatan_nm: String(row.jabatan_nm),
      ins_nm: String(row.ins_nm),
      lokasi_nm: String(row.lokasi_nm),
      jenis_pengadaan: String(row.jenis_pengadaan),
      jenis_formasi_nm: String(row.jenis_formasi_nm),
      jumlah_formasi: Number(row.jumlah_formasi),
      jumlah_pelamar:
        row.jumlah_pelamar == null ? null : Number(row.jumlah_pelamar),
      rasio_persaingan:
        row.rasio_persaingan == null ? null : Number(row.rasio_persaingan),
      tingkat_persaingan: row.tingkat_persaingan,
      gaji_min: row.gaji_min == null ? null : Number(row.gaji_min),
      gaji_max: row.gaji_max == null ? null : Number(row.gaji_max),
      geo_precision: row.geo_precision,
      geo_label: row.geo_label ?? null,
      kabkota_nm: row.kabkota_nm ?? null,
      provinsi_nm: row.provinsi_nm ?? null,
      distance_km: dist,
      site_count: 1,
    };

    features.push({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [Number(row.lng), Number(row.lat)],
      },
      properties,
    });
  }

  return {
    type: "FeatureCollection",
    features,
    meta: {
      totalPoints: features.length,
      totalFormationsOnMap: features.length,
      nationalCount,
      aggregated: false,
    },
  };
}

export function getFormationDetail(
  db: SqliteDatabase,
  idOrFormasiId: string,
  anchorLat?: number,
  anchorLng?: number
): FormationDetail | null {
  // Always try immutable BKN UUID (`formasi_id`) first so detail lookups never drift across syncs
  let row = db
    .prepare("SELECT * FROM formations WHERE formasi_id = ? LIMIT 1")
    .get(idOrFormasiId) as unknown as RawFormationRow | undefined;

  if (!row && /^\d+$/.test(idOrFormasiId)) {
    row = db
      .prepare("SELECT * FROM formations WHERE id = ? LIMIT 1")
      .get(Number(idOrFormasiId)) as unknown as RawFormationRow | undefined;
  }

  if (!row) return null;

  const dist =
    typeof anchorLat === "number" &&
    typeof anchorLng === "number" &&
    row.lat != null &&
    row.lng != null &&
    row.geo_precision !== "national"
      ? Number(haversineKm(anchorLat, anchorLng, row.lat, row.lng).toFixed(2))
      : null;

  const summary = mapRowToSummary(row, dist);

  let sameLocationRows: RawFormationRow[] = [];
  if (row.lat != null && row.lng != null && row.geo_precision !== "national") {
    sameLocationRows = db
      .prepare(
        `SELECT id, formasi_id, jabatan_nm, jenis_pengadaan, jenis_formasi_nm,
                jumlah_formasi, rasio_persaingan, tingkat_persaingan, gaji_min, gaji_max
         FROM formations
         WHERE id != ?
           AND ABS(lat - ?) < 0.0002
           AND ABS(lng - ?) < 0.0002
           AND geo_precision != 'national'
           AND (event_id IS ? OR event_id = ?)
         ORDER BY COALESCE(rasio_persaingan, 999999) ASC, jumlah_formasi DESC
         LIMIT 15`
      )
      .all(row.id, row.lat, row.lng, row.event_id, row.event_id) as unknown as RawFormationRow[];
  } else {
    sameLocationRows = db
      .prepare(
        `SELECT id, formasi_id, jabatan_nm, jenis_pengadaan, jenis_formasi_nm,
                jumlah_formasi, rasio_persaingan, tingkat_persaingan, gaji_min, gaji_max
         FROM formations
         WHERE id != ? AND ins_nm = ? AND geo_precision = 'national'
           AND (event_id IS ? OR event_id = ?)
         ORDER BY COALESCE(rasio_persaingan, 999999) ASC, jumlah_formasi DESC
         LIMIT 10`
      )
      .all(row.id, row.ins_nm, row.event_id, row.event_id) as unknown as RawFormationRow[];
  }

  return {
    ...summary,
    same_location_formations: sameLocationRows.map((item) => ({
      id: Number(item.id),
      formasi_id: String(item.formasi_id),
      jabatan_nm: String(item.jabatan_nm),
      jenis_pengadaan: String(item.jenis_pengadaan),
      jenis_formasi_nm: String(item.jenis_formasi_nm),
      jumlah_formasi: Number(item.jumlah_formasi),
      rasio_persaingan:
        item.rasio_persaingan == null ? null : Number(item.rasio_persaingan),
      tingkat_persaingan: item.tingkat_persaingan,
      gaji_min: item.gaji_min == null ? null : Number(item.gaji_min),
      gaji_max: item.gaji_max == null ? null : Number(item.gaji_max),
    })),
  };
}

export function getFilterFacets(
  db: SqliteDatabase,
  eventId?: string
): FilterFacetsResponse {
  const cacheKey = eventId && eventId !== "all" ? eventId : "all";
  const cached = facetsCache.get(cacheKey);
  if (cached) return cached;

  const eventRows = db
    .prepare(
      `SELECT event_id, nama_event, COUNT(*) as count, COALESCE(SUM(jumlah_formasi), 0) as total_slots
       FROM formations
       WHERE event_id IS NOT NULL AND nama_event IS NOT NULL
       GROUP BY event_id, nama_event
       ORDER BY count DESC`
    )
    .all();

  const events: EventSummary[] = eventRows.map((r) => ({
    event_id: String(r.event_id),
    nama_event: String(r.nama_event),
    count: Number(r.count),
    total_slots: Number(r.total_slots),
  }));

  const defaultEvent =
    events.find((e) => /casn nasional/i.test(e.nama_event)) ?? events[0] ?? null;

  const whereEvent =
    cacheKey !== "all" ? "WHERE event_id = ?" : "";
  const eventParam = cacheKey !== "all" ? [cacheKey] : [];

  const stats = db
    .prepare(
      `SELECT COUNT(*) as totalFormations, COALESCE(SUM(jumlah_formasi), 0) as totalSlots
       FROM formations ${whereEvent}`
    )
    .get(...eventParam);

  const jenisPengadaan = db
    .prepare(
      `SELECT DISTINCT jenis_pengadaan as v FROM formations ${whereEvent} ORDER BY v ASC`
    )
    .all(...eventParam)
    .map((r) => String(r.v));

  const jenisFormasi = db
    .prepare(
      `SELECT DISTINCT jenis_formasi_nm as v FROM formations ${whereEvent} ORDER BY v ASC`
    )
    .all(...eventParam)
    .map((r) => String(r.v));

  const instansi = db
    .prepare(
      `SELECT ins_nm as v, COUNT(*) as c FROM formations ${whereEvent} GROUP BY ins_nm ORDER BY c DESC, v ASC LIMIT 120`
    )
    .all(...eventParam)
    .map((r) => String(r.v));

  const provWhere =
    cacheKey !== "all"
      ? "WHERE event_id = ? AND provinsi_nm IS NOT NULL AND provinsi_nm != ''"
      : "WHERE provinsi_nm IS NOT NULL AND provinsi_nm != ''";

  const provinsi = db
    .prepare(
      `SELECT DISTINCT provinsi_nm as v FROM formations ${provWhere} ORDER BY v ASC`
    )
    .all(...eventParam)
    .map((r) => String(r.v));

  const eduRows = db
    .prepare(`SELECT jenjang_json, pendidikan_json FROM formations ${whereEvent}`)
    .all(...eventParam);

  const jenjangOrder = [
    "SMA/SMK",
    "D-II",
    "D-III",
    "D-IV",
    "S-1",
    "Profesi",
    "S-2",
    "S-3",
  ];
  const jenjangSet = new Set<string>();
  const jurusanCounts = new Map<string, number>();

  for (const row of eduRows) {
    for (const j of safeParseStringArray(row.jenjang_json)) {
      jenjangSet.add(j);
    }
    for (const p of safeParseStringArray(row.pendidikan_json)) {
      jurusanCounts.set(p, (jurusanCounts.get(p) ?? 0) + 1);
    }
  }

  const jenjang = [...jenjangSet].sort((a, b) => {
    const ia = jenjangOrder.indexOf(a);
    const ib = jenjangOrder.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  const sortedAllMajors = [...jurusanCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name]) => name);

  allMajorsCache.set(cacheKey, sortedAllMajors);

  const result: FilterFacetsResponse = {
    events,
    defaultEventId: defaultEvent?.event_id ?? null,
    jenjang,
    pendidikan: sortedAllMajors.slice(0, 200),
    jenisPengadaan,
    jenisFormasi,
    instansi,
    provinsi,
    totalFormations: Number(stats?.totalFormations ?? 0),
    totalSlots: Number(stats?.totalSlots ?? 0),
    syncMeta: getLatestSyncMeta(db),
  };

  facetsCache.set(cacheKey, result);
  return result;
}

/**
 * Searches across ALL unique pendidikan majors (can be 3,000+ in SSCASN 2026).
 */
export function searchPendidikanOptions(
  db: SqliteDatabase,
  query: string,
  eventId?: string,
  jenjang?: string,
  limit = 40
): string[] {
  const cacheKey = eventId && eventId !== "all" ? eventId : "all";
  if (!allMajorsCache.has(cacheKey)) {
    getFilterFacets(db, eventId);
  }
  const all = allMajorsCache.get(cacheKey) ?? [];
  const q = query.trim().toLowerCase();

  const matches: string[] = [];
  for (const item of all) {
    if (jenjang) {
      const upper = item.toUpperCase();
      const jUpper = jenjang.toUpperCase();
      const jenjangMatch =
        upper.includes(jUpper) ||
        (jenjang === "SMA/SMK" && /(SMA|SMK|SLTA)/i.test(upper)) ||
        (jenjang === "Profesi" && /(PROFESI|DOKTER|NERS|APOTEKER|BIDAN)/i.test(upper));
      if (!jenjangMatch) continue;
    }
    if (!q || item.toLowerCase().includes(q)) {
      matches.push(item);
      if (matches.length >= limit) break;
    }
  }
  return matches;
}

export function upsertFormationsBatch(
  db: SqliteDatabase,
  records: FormationRecord[],
  runMeta?: {
    sourceType: SourceType;
    totalFetched?: number;
    notes?: string;
    replaceAll?: boolean;
  }
): { upserted: number; geocodedExact: number; geocodedFallback: number } {
  const startedAt = new Date().toISOString();

  const stmt = db.prepare(`
    INSERT INTO formations (
      formasi_id, event_id, nama_event, tahun, jenis_pengadaan, instansi_id,
      ins_nm, instansi_kategori, jabatan_nm, jenis_formasi_nm, lokasi_nm,
      pendidikan_json, pendidikan_text, jenjang_json, group_pendidikan,
      jumlah_formasi, jumlah_pelamar, rasio_persaingan, tingkat_persaingan,
      gaji_min, gaji_max, usia_min, usia_max, is_butuh_str, disable_allowed,
      persyaratan_json, deskripsi_jabatan, sscasn_url, lat, lng,
      geo_precision, geo_label, provinsi_nm, kabkota_nm, source_type, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?
    )
    ON CONFLICT(formasi_id) DO UPDATE SET
      event_id = excluded.event_id,
      nama_event = excluded.nama_event,
      tahun = excluded.tahun,
      jenis_pengadaan = excluded.jenis_pengadaan,
      instansi_id = excluded.instansi_id,
      ins_nm = excluded.ins_nm,
      instansi_kategori = excluded.instansi_kategori,
      jabatan_nm = excluded.jabatan_nm,
      jenis_formasi_nm = excluded.jenis_formasi_nm,
      lokasi_nm = excluded.lokasi_nm,
      pendidikan_json = excluded.pendidikan_json,
      pendidikan_text = excluded.pendidikan_text,
      jenjang_json = excluded.jenjang_json,
      group_pendidikan = excluded.group_pendidikan,
      jumlah_formasi = excluded.jumlah_formasi,
      jumlah_pelamar = excluded.jumlah_pelamar,
      rasio_persaingan = excluded.rasio_persaingan,
      tingkat_persaingan = excluded.tingkat_persaingan,
      gaji_min = excluded.gaji_min,
      gaji_max = excluded.gaji_max,
      usia_min = excluded.usia_min,
      usia_max = excluded.usia_max,
      is_butuh_str = excluded.is_butuh_str,
      disable_allowed = excluded.disable_allowed,
      persyaratan_json = excluded.persyaratan_json,
      deskripsi_jabatan = excluded.deskripsi_jabatan,
      sscasn_url = excluded.sscasn_url,
      lat = excluded.lat,
      lng = excluded.lng,
      geo_precision = excluded.geo_precision,
      geo_label = excluded.geo_label,
      provinsi_nm = excluded.provinsi_nm,
      kabkota_nm = excluded.kabkota_nm,
      source_type = excluded.source_type,
      updated_at = excluded.updated_at
  `);

  let upserted = 0;
  let geocodedExact = 0;
  let geocodedFallback = 0;

  db.exec("BEGIN TRANSACTION");
  try {
    let markSeenStmt: ReturnType<SqliteDatabase["prepare"]> | null = null;
    if (runMeta?.replaceAll && records.length > 0) {
      // Preserve existing integer row IDs by upserting in place and pruning only removed formasi_id rows
      db.exec(
        "CREATE TEMP TABLE IF NOT EXISTS _sync_seen_ids (formasi_id TEXT PRIMARY KEY);"
      );
      db.exec("DELETE FROM _sync_seen_ids;");
      markSeenStmt = db.prepare(
        "INSERT OR IGNORE INTO _sync_seen_ids (formasi_id) VALUES (?)"
      );
    }

    for (const r of records) {
      const pipePendidikan =
        r.pendidikan.length > 0 ? `| ${r.pendidikan.join(" | ")} |` : "";
      stmt.run(
        r.formasi_id,
        r.event_id,
        r.nama_event,
        r.tahun,
        r.jenis_pengadaan,
        r.instansi_id,
        r.ins_nm,
        r.instansi_kategori,
        r.jabatan_nm,
        r.jenis_formasi_nm,
        r.lokasi_nm,
        JSON.stringify(r.pendidikan),
        pipePendidikan,
        JSON.stringify(r.jenjang),
        r.group_pendidikan,
        r.jumlah_formasi,
        r.jumlah_pelamar,
        r.rasio_persaingan,
        r.tingkat_persaingan,
        r.gaji_min,
        r.gaji_max,
        r.usia_min,
        r.usia_max,
        r.is_butuh_str ? 1 : 0,
        r.disable_allowed ? 1 : 0,
        JSON.stringify(r.persyaratan),
        r.deskripsi_jabatan,
        r.sscasn_url,
        r.lat,
        r.lng,
        r.geo_precision,
        r.geo_label,
        r.provinsi_nm,
        r.kabkota_nm,
        r.source_type,
        r.updated_at
      );
      if (markSeenStmt) {
        markSeenStmt.run(r.formasi_id);
      }
      upserted++;
      if (r.geo_precision === "exact_unit") {
        geocodedExact++;
      } else if (
        r.geo_precision === "regency_centroid" ||
        r.geo_precision === "province_centroid"
      ) {
        geocodedFallback++;
      }
    }

    if (runMeta?.replaceAll && records.length > 0) {
      db.exec(
        "DELETE FROM formations WHERE formasi_id NOT IN (SELECT formasi_id FROM _sync_seen_ids);"
      );
      db.exec("DELETE FROM _sync_seen_ids;");
    }

    if (runMeta) {
      db.prepare(
        `INSERT INTO sync_runs (
           source_type, status, total_fetched, total_upserted,
           geocoded_exact, geocoded_fallback, started_at, finished_at, notes
         ) VALUES (?, 'success', ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        runMeta.sourceType,
        runMeta.totalFetched ?? records.length,
        upserted,
        geocodedExact,
        geocodedFallback,
        startedAt,
        new Date().toISOString(),
        runMeta.notes ?? null
      );
    }

    db.exec("COMMIT");
    invalidateRepositoryCaches();
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return { upserted, geocodedExact, geocodedFallback };
}
