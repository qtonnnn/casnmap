"use client";

import React from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Globe,
  MapPinOff,
  Sparkles,
} from "lucide-react";
import type {
  FormationSummary,
  PaginatedFormationsResponse,
  SortOption,
} from "@/types/formation";
import { cn } from "@/lib/format";
import { FormationCard } from "./FormationCard";
import type { UserAnchor } from "./Navbar";

interface FormationListPanelProps {
  data: PaginatedFormationsResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  anchor: UserAnchor | null;
  radiusKm: number | null;
  includeNational: boolean;
  onToggleIncludeNational: () => void;
  sort: SortOption;
  onChangeSort: (sort: SortOption) => void;
  selectedFormasiId: string | null;
  onSelectFormation: (formation: FormationSummary) => void;
  onHoverFormation: (formasiId: string | null) => void;
  onPageChange: (page: number) => void;
  onExpandRadius: (km: number | null) => void;
  onResetFilters: () => void;
}

export function FormationListPanel({
  data,
  loading,
  error,
  onRetry,
  anchor,
  radiusKm,
  includeNational,
  onToggleIncludeNational,
  sort,
  onChangeSort,
  selectedFormasiId,
  onSelectFormation,
  onHoverFormation,
  onPageChange,
  onExpandRadius,
  onResetFilters,
}: FormationListPanelProps) {
  const hasRadius = Boolean(anchor && radiusKm != null);
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalSlots = data?.totalSlots ?? 0;
  const nationalCount = data?.nationalCount ?? 0;

  return (
    <aside className="flex h-full flex-col border-r border-slate-200/90 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950">
      {/* Header summary & sort */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-white px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/90">
        <div className="min-w-0">
          <div className="flex items-baseline gap-1.5">
            <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">
              {total.toLocaleString("id-ID")}
            </span>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              formasi ·{" "}
              <strong className="tabular-nums text-slate-700 dark:text-slate-200">
                {totalSlots.toLocaleString("id-ID")}
              </strong>{" "}
              kuota
            </span>
          </div>
          {hasRadius && anchor && (
            <p className="truncate text-[11px] text-blue-600 dark:text-blue-400">
              Dalam radius {radiusKm} km dari {anchor.label}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-950">
          <ArrowUpDown className="h-3 w-3 text-slate-400" />
          <select
            aria-label="Urutkan formasi"
            value={sort}
            onChange={(e) => onChangeSort(e.target.value as SortOption)}
            className="cursor-pointer bg-transparent text-xs font-semibold text-slate-700 focus:outline-none dark:text-slate-200"
          >
            {anchor && <option value="nearest">Terdekat</option>}
            <option value="lowest_competition">Peluang Tertinggi</option>
            <option value="highest_salary">Gaji Tertinggi</option>
            <option value="most_slots">Kuota Terbanyak</option>
          </select>
        </div>
      </div>

      {/* National Formation Toggle Banner (only shown when local spatial radius active & nationalCount > 0) */}
      {hasRadius && nationalCount > 0 && (
        <div className="border-b border-indigo-200/70 bg-indigo-50/90 px-3.5 py-2.5 dark:border-indigo-900/60 dark:bg-indigo-950/50">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-start gap-2">
              <Globe className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <p className="text-xs leading-snug text-indigo-950 dark:text-indigo-100">
                Ada{" "}
                <strong className="tabular-nums">
                  {nationalCount} formasi Penempatan Nasional
                </strong>{" "}
                yang cocok dengan filter Anda.
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleIncludeNational}
              className={cn(
                "shrink-0 cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors",
                includeNational
                  ? "bg-indigo-600 text-white hover:bg-indigo-700"
                  : "bg-white text-indigo-700 ring-1 ring-indigo-300 hover:bg-indigo-100 dark:bg-indigo-900/70 dark:text-indigo-200 dark:ring-indigo-700"
              )}
            >
              {includeNational ? "Sembunyikan" : "Sertakan"}
            </button>
          </div>
        </div>
      )}

      {/* Cards list (extra bottom padding on mobile so floating "Lihat Peta" button never covers items) */}
      <div className="flex-1 space-y-2.5 overflow-y-auto p-3 pb-20 lg:pb-3">
        {loading && items.length === 0 ? (
          Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="animate-pulse rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="mb-2.5 flex justify-between">
                <div className="h-4 w-16 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-4 w-24 rounded-full bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="mb-1.5 h-4 w-4/5 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="mb-3 h-3 w-2/3 rounded bg-slate-100 dark:bg-slate-800/70" />
              <div className="flex justify-between border-t border-slate-100 pt-2.5 dark:border-slate-800">
                <div className="h-3.5 w-28 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3.5 w-16 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
            </div>
          ))
        ) : error ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-rose-300 bg-rose-50/60 px-5 py-10 text-center dark:border-rose-900/60 dark:bg-rose-950/30">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-rose-100 text-rose-500 dark:bg-rose-900/50 dark:text-rose-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Gagal memuat formasi
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {error}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-4 inline-flex min-h-11 cursor-pointer items-center rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 active:bg-blue-800"
            >
              Coba Lagi
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center dark:border-slate-700 dark:bg-slate-900/60">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-400 dark:bg-slate-800">
              <MapPinOff className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Belum ada formasi di area ini
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Coba perbesar radius pencarian, geser pin ke kota terdekat, atau
              longgarkan filter pendidikan/persaingan.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {hasRadius && (radiusKm ?? 0) < 100 && (
                <button
                  type="button"
                  onClick={() => onExpandRadius(100)}
                  className="cursor-pointer rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Perbesar Radius ke 100 km
                </button>
              )}
              {hasRadius && (
                <button
                  type="button"
                  onClick={() => onExpandRadius(null)}
                  className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Lihat Semua Wilayah
                </button>
              )}
              <button
                type="button"
                onClick={onResetFilters}
                className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Reset Filter
              </button>
            </div>
          </div>
        ) : (
          <>
            {sort === "lowest_competition" && !loading && (
              <div className="flex items-center gap-1.5 rounded-xl bg-emerald-50/90 px-3 py-1.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Diurutkan dari rasio pelamar terendah (peluang tertinggi).
                </span>
              </div>
            )}

            {items.map((item) => (
              <FormationCard
                key={item.formasi_id}
                formation={item}
                selected={selectedFormasiId === item.formasi_id}
                onSelect={onSelectFormation}
                onHover={onHoverFormation}
              />
            ))}
          </>
        )}
      </div>

      {/* Pagination */}
      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-slate-200 bg-white px-3.5 py-2 pb-16 text-xs lg:pb-2 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            disabled={data.page <= 1}
            onClick={() => onPageChange(data.page - 1)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>Sebelumnya</span>
          </button>
          <span className="font-medium tabular-nums text-slate-500 dark:text-slate-400">
            Hal {data.page} / {data.totalPages}
          </span>
          <button
            type="button"
            disabled={data.page >= data.totalPages}
            onClick={() => onPageChange(data.page + 1)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <span>Berikutnya</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </aside>
  );
}
