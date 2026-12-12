import type {
  CompetitionTier,
  FormationRecord,
  GeoPrecision,
  SourceType,
} from "@/types/formation";
import { geocodeSscasnLocation, type GeocodeOptions } from "@/lib/geo/geocoder";
import { detectInstansiKategori } from "@/lib/geo/parser";
import crypto from "node:crypto";

export interface RawSscasnPersyaratanObj {
  id?: string;
  nama?: string;
  mandatory?: number | boolean;
}

export interface RawSscasnFormation {
  // Official 2026 api-rekrutmen.bkn.go.id fields + 2024 legacy aliases
  id?: string | number;
  formasi_id?: string | number;
  event_id?: string | null;
  nama_event?: string | null;
  tahun?: number | string;
  jp_nama?: string;
  jenis_pengadaan?: string;
  jenis_pengadaan_id?: string | number;
  instansi_id?: string;
  kode_instansi?: string;
  instansi?: string;
  ins_nm?: string;
  nama_instansi?: string;
  jabatan_nm?: string;
  nama_jabatan?: string;
  formasi_nm?: string;
  jenis_formasi?: string;
  jenis_formasi_nm?: string;
  nama_jenis_formasi?: string;
  lokasi_nm?: string;
  lokasi_penempatan?: string;
  lokasi_formasi?: string;
  nama_lokasi?: string;
  pendidikan?: string | string[] | null;
  nama_pendidikan?: string | string[] | null;
  kualifikasi_pendidikan?: string | string[] | null;
  nama_pddk?: string | string[] | null;
  group_pendidikan?: string | null;
  jumlah?: number | string;
  jumlah_formasi?: number | string;
  jml_formasi?: number | string;
  jumlah_buka?: number | string;
  jumlah_pelamar?: number | string | null;
  jumlah_ms?: number | string | null;
  jumlah_submit?: number | string | null;
  gaji_min?: number | string | null;
  gaji_max?: number | string | null;
  penghasilan_min?: number | string | null;
  penghasilan_max?: number | string | null;
  usia_min?: number | string | null;
  usia_max?: number | string | null;
  is_butuh_str?: string | number | boolean | null;
  is_disabilitas?: string | number | boolean | null;
  disable?: number | string | boolean | null;
  disable_allowed?: number | string | boolean | null;
  persyaratan?: string | Array<string | RawSscasnPersyaratanObj> | null;
  deskripsi_jabatan?: string | null;
  jobdesc?: string | null;
  sscasn_url?: string;
  // Optional pre-geocoded fields
  lat?: number | string | null;
  lng?: number | string | null;
  geo_precision?: GeoPrecision;
  geo_label?: string | null;
  provinsi_nm?: string | null;
  kabkota_nm?: string | null;
}

export function classifyRatio(ratio: number | null): CompetitionTier {
  if (ratio == null || !Number.isFinite(ratio)) return "belum_tersedia";
  if (ratio < 5) return "sepi";
  if (ratio < 20) return "sedang";
  if (ratio < 50) return "ketat";
  return "sangat_ketat";
}

export function classifyCompetition(
  pelamar: number | null,
  kuota: number
): { ratio: number | null; tier: CompetitionTier } {
  if (
    pelamar == null ||
    !Number.isFinite(pelamar) ||
    pelamar < 0 ||
    kuota <= 0
  ) {
    return { ratio: null, tier: "belum_tersedia" };
  }
  const ratio = Number((pelamar / kuota).toFixed(2));
  return { ratio, tier: classifyRatio(ratio) };
}

function toOptionalNumber(
  val: unknown,
  options: { decimalPointOnly?: boolean } = {}
): number | null {
  if (val == null || val === "") return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;

  const text = String(val).trim();

  // Coordinates: a lone dot is always the decimal point, never a thousands separator.
  if (options.decimalPointOnly) {
    const cleaned = text.replace(/[^\d.-]/g, "");
    if (!cleaned) return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }

  const negative = text.startsWith("-");
  const digits = text.replace(/[^\d.,]/g, "");
  if (!digits) return null;

  const dotCount = (digits.match(/\./g) ?? []).length;
  const commaCount = (digits.match(/,/g) ?? []).length;
  let normalized = digits;

  if (dotCount > 0 && commaCount > 0) {
    // Whichever separator comes last is the decimal separator.
    const decimalSep = digits.lastIndexOf(".") > digits.lastIndexOf(",") ? "." : ",";
    const thousandsSep = decimalSep === "." ? "," : ".";
    normalized = digits
      .split(thousandsSep)
      .join("")
      .replace(decimalSep, ".");
  } else if (dotCount + commaCount > 0) {
    const sep = dotCount > 0 ? "." : ",";
    const isGroupedThousands = /^\d{1,3}([.,]\d{3})+$/.test(digits);
    normalized =
      dotCount + commaCount > 1 || isGroupedThousands
        ? digits.split(sep).join("")
        : digits.replace(sep, ".");
  }

  const num = Number(negative ? `-${normalized}` : normalized);
  return Number.isFinite(num) ? num : null;
}

function toBoolean(val: unknown): boolean {
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val === 1;
  if (typeof val === "string") {
    const s = val.trim().toLowerCase();
    return s === "1" || s === "true" || s === "ya" || s === "y";
  }
  return false;
}

function stripHtmlTags(str: string): string {
  return str
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?[^>]+(>|$)/g, "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeJenisPengadaan(
  raw: string | undefined,
  code?: string | number
): string {
  const text = (raw ?? "").trim();
  const lower = text.toLowerCase();
  if (lower.includes("cpns")) return "CPNS";
  if (lower.includes("guru")) return "PPPK Guru";
  if (lower.includes("nakes") || lower.includes("kesehatan")) return "PPPK Nakes";
  if (lower.includes("teknis") || lower.includes("pppk")) return "PPPK Teknis";
  if (text.length > 0) return text;
  if (code != null) {
    const c = String(code).trim();
    if (c === "1" || c === "3") return "CPNS";
    if (c === "2") return "PPPK Guru";
    if (c === "4") return "PPPK Nakes";
    if (c === "5") return "PPPK Teknis";
  }
  return "CPNS";
}

/**
 * Splits SSCASN degree strings on '|' or '/' outside parentheses (matching official sscasn.bkn.go.id).
 */
function splitOutsideParens(input: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "(") {
      depth++;
      current += ch;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if ((ch === "|" || ch === "/" || ch === ";") && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

export function normalizePendidikanList(
  raw: string | string[] | null | undefined,
  groupFallback?: string | null
): string[] {
  if (!raw) {
    if (groupFallback && groupFallback.trim()) {
      return splitOutsideParens(groupFallback).filter(Boolean);
    }
    return [];
  }

  const rawItems = Array.isArray(raw) ? raw : splitOutsideParens(String(raw));

  const normalized = rawItems
    .map((item) =>
      String(item)
        .trim()
        .replace(/^S1\b/i, "S-1")
        .replace(/^S2\b/i, "S-2")
        .replace(/^S3\b/i, "S-3")
        .replace(/^D4\b/i, "D-IV")
        .replace(/^D3\b/i, "D-III")
        .replace(/^D2\b/i, "D-II")
        .replace(/\s+/g, " ")
    )
    .filter((item) => item.length > 1);

  return [...new Set(normalized)];
}

export function extractJenjangList(
  pendidikanList: string[],
  groupPendidikan?: string | null
): string[] {
  const levels = new Set<string>();
  const sources = groupPendidikan
    ? [...pendidikanList, groupPendidikan]
    : pendidikanList;

  for (const item of sources) {
    const upper = item.toUpperCase();
    if (/\b(SMA|SMK|SLTA|MA|SEDERAJAT)\b/.test(upper)) levels.add("SMA/SMK");
    if (/\b(D-?II|D2|DIPLOMA\s+II)\b/.test(upper)) levels.add("D-II");
    if (/\b(D-?III|D3|DIPLOMA\s+III)\b/.test(upper)) levels.add("D-III");
    if (/\b(D-?IV|D4|DIPLOMA\s+IV)\b/.test(upper)) levels.add("D-IV");
    if (/\b(S-?1|SARJANA)\b/.test(upper)) levels.add("S-1");
    if (/\b(PROFESI|NERS|APOTEKER|DOKTER|BIDAN PROFESI|SPESIALIS)\b/.test(upper)) {
      levels.add("Profesi");
    }
    if (/\b(S-?2|MAGISTER)\b/.test(upper)) levels.add("S-2");
    if (/\b(S-?3|DOKTOR)\b/.test(upper)) levels.add("S-3");
  }
  return [...levels];
}

function normalizePersyaratan(
  raw: string | Array<string | RawSscasnPersyaratanObj> | null | undefined,
  isButuhStr: boolean,
  jenisFormasiNm: string
): string[] {
  const list: string[] = [];

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === "string") {
        const clean = stripHtmlTags(item);
        if (clean) list.push(clean);
      } else if (item && typeof item === "object" && item.nama) {
        const clean = stripHtmlTags(String(item.nama));
        if (clean) {
          const suffix = item.mandatory === 0 ? " (Opsional)" : "";
          list.push(`${clean}${suffix}`);
        }
      }
    }
  } else if (typeof raw === "string" && raw.trim()) {
    for (const part of raw.split(/\s*(?:\n|;|\|)\s*/)) {
      const clean = stripHtmlTags(part);
      if (clean) list.push(clean);
    }
  }

  // Match official SSCASN client-side dynamic requirement additions
  if (isButuhStr && !list.some((s) => /\bSTR\b/i.test(s))) {
    list.push("Surat Tanda Registrasi (STR) Tenaga Kesehatan yang masih berlaku.");
  }
  if (
    jenisFormasiNm.includes("DISABILITAS") &&
    !list.some((s) => /disabilitas/i.test(s))
  ) {
    list.push(
      "Surat Keterangan Dokter dari RS Pemerintah/Puskesmas yang menerangkan jenis dan derajat kedisabilitasan."
    );
  }

  return [...new Set(list)];
}

function extractYearFromEvent(
  namaEvent: string | null | undefined,
  explicitYear: number | string | undefined
): number {
  const explicit = toOptionalNumber(explicitYear);
  if (explicit != null && explicit >= 2020 && explicit <= 2035) {
    return Math.round(explicit);
  }
  if (namaEvent) {
    const m = namaEvent.match(/\b(202\d|203\d)\b/);
    if (m) return Number(m[1]);
  }
  return 2026;
}

export async function normalizeAndGeocodeFormation(
  raw: RawSscasnFormation,
  sourceType: SourceType,
  geocodeOptions: GeocodeOptions = {}
): Promise<FormationRecord> {
  const insNm = String(
    raw.instansi ?? raw.ins_nm ?? raw.nama_instansi ?? "Instansi Pemerintah"
  ).trim();
  const jabatanNm = String(
    raw.nama_jabatan ?? raw.jabatan_nm ?? "Jabatan Fungsional"
  ).trim();
  const lokasiNm = String(
    raw.lokasi_formasi ??
      raw.lokasi_nm ??
      raw.lokasi_penempatan ??
      raw.nama_lokasi ??
      insNm
  )
    .replace(/[\t\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const eventId = raw.event_id ? String(raw.event_id).trim() : null;
  const namaEvent = raw.nama_event ? String(raw.nama_event).trim() : null;
  const tahun = extractYearFromEvent(namaEvent, raw.tahun);

  const jenisPengadaan = normalizeJenisPengadaan(
    raw.jenis_pengadaan ?? raw.jp_nama,
    raw.jenis_pengadaan_id
  );
  const jenisFormasiNm = String(
    raw.jenis_formasi ??
      raw.formasi_nm ??
      raw.jenis_formasi_nm ??
      raw.nama_jenis_formasi ??
      "UMUM"
  )
    .trim()
    .toUpperCase();

  const groupPendidikan = raw.group_pendidikan
    ? String(raw.group_pendidikan).trim()
    : null;
  const pendidikan = normalizePendidikanList(
    raw.nama_pendidikan ??
      raw.pendidikan ??
      raw.kualifikasi_pendidikan ??
      raw.nama_pddk,
    groupPendidikan
  );
  const jenjang = extractJenjangList(pendidikan, groupPendidikan);

  const jumlahFormasi = Math.max(
    1,
    Math.round(
      toOptionalNumber(
        raw.jumlah ?? raw.jumlah_formasi ?? raw.jml_formasi ?? raw.jumlah_buka
      ) ?? 1
    )
  );
  const jumlahPelamarRaw = toOptionalNumber(
    raw.jumlah_pelamar ?? raw.jumlah_ms ?? raw.jumlah_submit
  );
  const jumlahPelamar =
    jumlahPelamarRaw != null && jumlahPelamarRaw >= 0
      ? Math.round(jumlahPelamarRaw)
      : null;

  const { ratio, tier } = classifyCompetition(jumlahPelamar, jumlahFormasi);

  const gajiMin = toOptionalNumber(raw.penghasilan_min ?? raw.gaji_min);
  const gajiMax = toOptionalNumber(raw.penghasilan_max ?? raw.gaji_max);
  const usiaMin = toOptionalNumber(raw.usia_min);
  const usiaMax = toOptionalNumber(raw.usia_max);
  const isButuhStr = toBoolean(raw.is_butuh_str);
  const disableAllowed =
    toBoolean(raw.is_disabilitas ?? raw.disable_allowed ?? raw.disable) ||
    jenisFormasiNm.includes("DISABILITAS");

  const stableKey = `${tahun}|${eventId ?? ""}|${insNm}|${jabatanNm}|${jenisFormasiNm}|${lokasiNm}|${pendidikan[0] ?? ""}`;
  const formasiId =
    raw.formasi_id != null && String(raw.formasi_id).trim() !== ""
      ? String(raw.formasi_id).trim()
      : raw.id != null && String(raw.id).trim() !== ""
        ? String(raw.id).trim()
        : `casn-${crypto.createHash("sha1").update(stableKey).digest("hex").slice(0, 14)}`;

  const preLat = toOptionalNumber(raw.lat, { decimalPointOnly: true });
  const preLng = toOptionalNumber(raw.lng, { decimalPointOnly: true });

  let lat: number | null;
  let lng: number | null;
  let geoPrecision: GeoPrecision;
  let geoLabel: string | null;
  let provinsiNm: string | null;
  let kabkotaNm: string | null;
  let instansiKategori = detectInstansiKategori(insNm);

  if (raw.geo_precision === "national") {
    lat = null;
    lng = null;
    geoPrecision = "national";
    geoLabel = raw.geo_label ?? "Penempatan Seluruh Wilayah Indonesia";
    provinsiNm = null;
    kabkotaNm = null;
  } else if (preLat != null && preLng != null && raw.geo_precision) {
    lat = preLat;
    lng = preLng;
    geoPrecision = raw.geo_precision;
    geoLabel = raw.geo_label ?? lokasiNm;
    provinsiNm = raw.provinsi_nm ?? null;
    kabkotaNm = raw.kabkota_nm ?? null;
  } else {
    const geo = await geocodeSscasnLocation(insNm, lokasiNm, geocodeOptions);
    lat = geo.lat;
    lng = geo.lng;
    geoPrecision = geo.geo_precision;
    geoLabel = geo.geo_label;
    provinsiNm = geo.provinsi_nm;
    kabkotaNm = geo.kabkota_nm;
    instansiKategori = geo.parsed.instansiKategori;
  }

  const deskripsiRaw = raw.jobdesc ?? raw.deskripsi_jabatan;

  return {
    formasi_id: formasiId,
    event_id: eventId,
    nama_event: namaEvent,
    tahun,
    jenis_pengadaan: jenisPengadaan,
    instansi_id: raw.instansi_id ?? raw.kode_instansi ?? null,
    ins_nm: insNm,
    instansi_kategori: instansiKategori,
    jabatan_nm: jabatanNm,
    jenis_formasi_nm: jenisFormasiNm,
    lokasi_nm: lokasiNm,
    pendidikan,
    jenjang,
    group_pendidikan: groupPendidikan,
    jumlah_formasi: jumlahFormasi,
    jumlah_pelamar: jumlahPelamar,
    rasio_persaingan: ratio,
    tingkat_persaingan: tier,
    gaji_min: gajiMin != null && gajiMin > 0 ? Math.round(gajiMin) : null,
    gaji_max: gajiMax != null && gajiMax > 0 ? Math.round(gajiMax) : null,
    usia_min: usiaMin != null && usiaMin > 0 ? Math.round(usiaMin) : null,
    usia_max: usiaMax != null && usiaMax > 0 ? Math.round(usiaMax) : null,
    is_butuh_str: isButuhStr,
    disable_allowed: disableAllowed,
    persyaratan: normalizePersyaratan(raw.persyaratan, isButuhStr, jenisFormasiNm),
    deskripsi_jabatan: deskripsiRaw ? stripHtmlTags(deskripsiRaw) : null,
    sscasn_url:
      raw.sscasn_url?.trim() || "https://sscasn.bkn.go.id/daftar-formasi/",
    lat,
    lng,
    geo_precision: geoPrecision,
    geo_label: geoLabel,
    provinsi_nm: provinsiNm,
    kabkota_nm: kabkotaNm,
    source_type: sourceType,
    updated_at: new Date().toISOString(),
  };
}
