import { z } from "zod";
import type { SearchFilters } from "@/types/formation";

const optionalNumber = z
  .string()
  .optional()
  .transform((val) => {
    if (val == null || val.trim() === "") return undefined;
    const n = Number(val);
    return Number.isFinite(n) ? n : undefined;
  });

const optionalBoolean = z
  .string()
  .optional()
  .transform((val) => {
    if (val == null || val.trim() === "") return undefined;
    const s = val.trim().toLowerCase();
    return s === "true" || s === "1" || s === "yes";
  });

const optionalText = (max: number) =>
  z.string().max(max).optional().catch(undefined);

const searchQuerySchema = z.object({
  eventId: optionalText(80),
  q: optionalText(160),
  jenjang: optionalText(40),
  pendidikan: optionalText(160),
  jenisPengadaan: optionalText(60),
  jenisFormasi: optionalText(80),
  instansiKategori: z.enum(["pusat", "daerah"]).optional().catch(undefined),
  insNm: optionalText(160),
  gajiMin: optionalNumber,
  persaingan: z
    .enum(["sepi", "sedang", "ketat", "sangat_ketat", "belum_tersedia"])
    .optional()
    .catch(undefined),
  disableOnly: optionalBoolean,
  lat: optionalNumber,
  lng: optionalNumber,
  radiusKm: optionalNumber,
  includeNational: optionalBoolean,
  bbox: z.string().optional(),
  sort: z
    .enum(["nearest", "lowest_competition", "highest_salary", "most_slots"])
    .optional()
    .catch(undefined),
  page: optionalNumber,
  limit: optionalNumber,
});

export function parseSearchFilters(searchParams: URLSearchParams): SearchFilters {
  const rawObj: Record<string, string | undefined> = {};
  for (const [key, value] of searchParams.entries()) {
    if (value.trim() !== "") {
      rawObj[key] = value.trim();
    }
  }

  const parsed = searchQuerySchema.safeParse(rawObj);
  if (!parsed.success) {
    return {};
  }

  const d = parsed.data;
  let bbox: [number, number, number, number] | undefined;
  if (d.bbox) {
    const parts = d.bbox.split(",").map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite)) {
      bbox = [parts[0], parts[1], parts[2], parts[3]];
    }
  }

  return {
    eventId: d.eventId,
    q: d.q,
    jenjang: d.jenjang,
    pendidikan: d.pendidikan,
    jenisPengadaan: d.jenisPengadaan,
    jenisFormasi: d.jenisFormasi,
    instansiKategori: d.instansiKategori,
    insNm: d.insNm,
    gajiMin: d.gajiMin,
    persaingan: d.persaingan,
    disableOnly: d.disableOnly,
    lat: d.lat,
    lng: d.lng,
    radiusKm:
      d.radiusKm != null ? Math.min(500, Math.max(1, d.radiusKm)) : undefined,
    includeNational: d.includeNational ?? false,
    bbox,
    sort: d.sort,
    page: d.page != null ? Math.max(1, Math.floor(d.page)) : 1,
    limit: d.limit != null ? Math.min(100, Math.max(1, Math.floor(d.limit))) : 30,
  };
}
