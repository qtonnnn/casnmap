import type { CompetitionTier, GeoPrecision } from "@/types/formation";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Safe for interpolating untrusted text into innerHTML/setHTML. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

export function formatRupiah(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatRupiahCompact(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "—";
  if (value >= 1_000_000) {
    const juta = value / 1_000_000;
    const formatted = Number.isInteger(juta)
      ? juta.toString()
      : juta.toFixed(1).replace(".", ",");
    return `Rp ${formatted} jt`;
  }
  return formatRupiah(value);
}

export function formatSalaryRange(
  min: number | null | undefined,
  max: number | null | undefined,
  compact = true
): string {
  const fmt = compact ? formatRupiahCompact : formatRupiah;
  if (min != null && max != null && min !== max) {
    return `${fmt(min)} – ${fmt(max)}`;
  }
  if (min != null) return fmt(min);
  if (max != null) return fmt(max);
  return "Belum tercantum";
}

export function formatDistance(km: number | null | undefined): string {
  if (km == null || Number.isNaN(km)) return "";
  if (km < 1) {
    return `${Math.round(km * 1000)} m`;
  }
  if (km < 10) {
    return `${km.toFixed(1).replace(".", ",")} km`;
  }
  return `${Math.round(km)} km`;
}

export function formatRatio(ratio: number | null | undefined): string {
  if (ratio == null || Number.isNaN(ratio)) return "—";
  if (ratio < 10) {
    return `1 : ${ratio.toFixed(1).replace(".", ",")}`;
  }
  return `1 : ${Math.round(ratio).toLocaleString("id-ID")}`;
}

export function estimatePassChancePercent(
  ratio: number | null | undefined
): string | null {
  if (ratio == null || ratio <= 0) return null;
  const chance = Math.min(100, (1 / ratio) * 100);
  if (chance >= 10) return `${Math.round(chance)}%`;
  return `${chance.toFixed(1).replace(".", ",")}%`;
}

export interface CompetitionStyle {
  label: string;
  shortLabel: string;
  description: string;
  colorHex: string;
  badgeClass: string;
  barClass: string;
  barWidthPercent: number;
}

export const COMPETITION_META: Record<CompetitionTier, CompetitionStyle> = {
  sepi: {
    label: "Sepi Peminat",
    shortLabel: "Sepi",
    description: "Rasio kurang dari 1 : 5 — peluang lolos tahap awal relatif tinggi.",
    colorHex: "#059669",
    badgeClass:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70",
    barClass: "bg-emerald-500",
    barWidthPercent: 22,
  },
  sedang: {
    label: "Persaingan Sedang",
    shortLabel: "Sedang",
    description: "Rasio antara 1 : 5 hingga 1 : 20 — kompetitif namun cukup terbuka.",
    colorHex: "#d97706",
    badgeClass:
      "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70",
    barClass: "bg-amber-500",
    barWidthPercent: 50,
  },
  ketat: {
    label: "Persaingan Ketat",
    shortLabel: "Ketat",
    description: "Rasio antara 1 : 20 hingga 1 : 50 — membutuhkan persiapan skor tinggi.",
    colorHex: "#ea580c",
    badgeClass:
      "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800/70",
    barClass: "bg-orange-500",
    barWidthPercent: 76,
  },
  sangat_ketat: {
    label: "Sangat Ketat",
    shortLabel: "Sangat Ketat",
    description: "Rasio di atas 1 : 50 — salah satu formasi paling diminati pelamar.",
    colorHex: "#e11d48",
    badgeClass:
      "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70",
    barClass: "bg-rose-500",
    barWidthPercent: 95,
  },
  belum_tersedia: {
    label: "Belum Ada Data",
    shortLabel: "Belum Ada Data",
    description: "Jumlah pelamar belum dirilis atau sedang diperbarui oleh SSCASN.",
    colorHex: "#2563eb",
    badgeClass:
      "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    barClass: "bg-slate-400",
    barWidthPercent: 10,
  },
};

export interface GeoPrecisionMeta {
  label: string;
  shortLabel: string;
  explanation: string;
  badgeClass: string;
}

export const GEO_PRECISION_META: Record<GeoPrecision, GeoPrecisionMeta> = {
  exact_unit: {
    label: "Titik Unit Kerja",
    shortLabel: "Titik Unit",
    explanation:
      "Koordinat mengarah langsung ke lokasi kantor/unit penempatan spesifik (RSUD, Puskesmas, KPP, Dinas, dll.).",
    badgeClass:
      "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/70",
  },
  regency_centroid: {
    label: "Estimasi Area Kab/Kota",
    shortLabel: "Area Kab/Kota",
    explanation:
      "Unit kerja spesifik tidak terpetakan secara presisi; pin ditempatkan pada titik pusat Kabupaten/Kota penempatan.",
    badgeClass:
      "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700",
  },
  province_centroid: {
    label: "Estimasi Provinsi",
    shortLabel: "Area Provinsi",
    explanation:
      "Hanya informasi Provinsi yang tercantum di data SSCASN; pin ditempatkan pada pusat wilayah Provinsi.",
    badgeClass:
      "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800/80 dark:text-slate-400 dark:border-slate-700",
  },
  national: {
    label: "Penempatan Nasional",
    shortLabel: "Nasional",
    explanation:
      "Formasi instansi pusat dengan penempatan tersebar di seluruh wilayah Indonesia atau ditentukan setelah lulus.",
    badgeClass:
      "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/70",
  },
  unresolved: {
    label: "Lokasi Belum Terpetakan",
    shortLabel: "Belum Terpetakan",
    explanation:
      "Alamat unit kerja belum dapat dikenali secara otomatis dan membutuhkan pemetaan manual.",
    badgeClass:
      "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-900 dark:text-slate-400 dark:border-slate-800",
  },
};

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return "Belum pernah disinkronkan";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
