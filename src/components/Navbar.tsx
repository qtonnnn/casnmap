"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Database,
  Heart,
  Loader2,
  MapPin,
  Moon,
  Navigation,
  RefreshCw,
  Search,
  Sun,
  X,
} from "lucide-react";
import type { GeocodePlaceSuggestion, SyncMetadata } from "@/types/formation";
import { cn, formatRelativeDate } from "@/lib/format";
import { CasnMapLogo } from "./CasnMapLogo";

export interface UserAnchor {
  lat: number;
  lng: number;
  label: string;
}

interface NavbarProps {
  anchor: UserAnchor | null;
  radiusKm: number | null;
  onSelectAnchor: (anchor: UserAnchor, defaultRadiusKm?: number) => void;
  onChangeRadius: (radiusKm: number | null) => void;
  onClearAnchor: () => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  totalFormations: number;
  syncMeta: SyncMetadata | null;
  syncingLive: boolean;
  syncError: string | null;
  onTriggerLiveSync: () => void;
  onOpenSupportModal: () => void;
}

const RADIUS_OPTIONS: Array<{ value: number | null; label: string; shortLabel: string }> = [
  { value: 5, label: "5 km", shortLabel: "5 km" },
  { value: 10, label: "10 km", shortLabel: "10 km" },
  { value: 25, label: "25 km", shortLabel: "25 km" },
  { value: 50, label: "50 km", shortLabel: "50 km" },
  { value: 100, label: "100 km", shortLabel: "100 km" },
  { value: null, label: "Semua Wilayah", shortLabel: "Semua" },
];

export function Navbar({
  anchor,
  radiusKm,
  onSelectAnchor,
  onChangeRadius,
  onClearAnchor,
  theme,
  onToggleTheme,
  totalFormations,
  syncMeta,
  syncingLive,
  syncError,
  onTriggerLiveSync,
  onOpenSupportModal,
}: NavbarProps) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<GeocodePlaceSuggestion[]>([]);
  const [openDropdown, setOpenDropdown] = useState(false);
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [showDataPopover, setShowDataPopover] = useState(false);

  const searchBoxRef = useRef<HTMLDivElement>(null);
  const dataPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setOpenDropdown(false);
      }
      if (
        dataPopoverRef.current &&
        !dataPopoverRef.current.contains(e.target as Node)
      ) {
        setShowDataPopover(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearchingPlace(true);
      try {
        const res = await fetch(
          `/api/geocode?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const data = (await res.json()) as { results: GeocodePlaceSuggestion[] };
          setSuggestions(data.results ?? []);
          setOpenDropdown(true);
        }
      } catch {
        // ignore abort
      } finally {
        setSearchingPlace(false);
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const handleLocateMe = () => {
    setGpsError(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsError(
        "Browser Anda tidak mendukung GPS. Silakan cari nama kota atau klik langsung di peta."
      );
      return;
    }

    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setQuery("");
        onSelectAnchor(
          { lat, lng, label: "Lokasi GPS Saya" },
          radiusKm ?? 25
        );
      },
      (err) => {
        setLocatingGps(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError(
            "Izin lokasi ditolak. Cari nama kota atau klik 'Atur Pin di Peta'."
          );
        } else {
          setGpsError(
            "Gagal mendeteksi lokasi GPS. Cari nama kota Anda di kolom pencarian."
          );
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const isLiveSscasn = syncMeta?.source_type === "sscasn_api";

  return (
    <header className="relative z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/95">
      <div className="flex flex-col gap-2 px-3 py-2 sm:px-4 lg:flex-row lg:items-center lg:gap-2.5 lg:py-2.5">
        {/* Top Row on Mobile: Brand + Right Utilities */}
        <div className="flex items-center justify-between gap-2 lg:contents">
          {/* Brand */}
          <div className="flex items-center gap-2 pr-1 lg:order-1">
            <CasnMapLogo className="h-8 w-8 shadow-sm shadow-blue-900/20 sm:h-9 sm:w-9" />
            <div className="leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-[15px] font-bold tracking-tight text-slate-900 sm:text-base dark:text-white">
                  CASN<span className="text-blue-600 dark:text-blue-400">Map</span>
                </span>
                <span className="whitespace-nowrap rounded-md bg-blue-50 px-1.5 py-0.5 text-[9px] font-semibold text-blue-700 ring-1 ring-blue-600/15 sm:text-[10px] dark:bg-blue-950/70 dark:text-blue-300 dark:ring-blue-500/30">
                  2026
                </span>
              </div>
              <p className="hidden text-[11px] text-slate-500 xl:block dark:text-slate-400">
                Peta Formasi Resmi BKN
              </p>
            </div>
          </div>

          {/* Right Utilities: QRIS Dukung + Data Status + Theme */}
          <div className="flex items-center gap-1.5 lg:order-3">
            {/* QRIS Support Button */}
            <button
              type="button"
              onClick={onOpenSupportModal}
              aria-label="Dukung CASNMap via QRIS"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/90 px-2.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 sm:h-9 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/60"
            >
              <Heart className="h-3.5 w-3.5 fill-rose-500/25 text-rose-600 dark:text-rose-400" />
              <span>Dukung</span>
            </button>

            {/* Live Data Status & Sync Popover */}
            <div ref={dataPopoverRef} className="relative">
              <button
                type="button"
                onClick={() => setShowDataPopover((s) => !s)}
                aria-label="Status sumber data live SSCASN"
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:h-9 sm:px-2.5 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full",
                    syncingLive
                      ? "animate-ping bg-blue-500"
                      : isLiveSscasn
                        ? "bg-emerald-500"
                        : "bg-amber-500"
                  )}
                />
                <Database className="h-3.5 w-3.5 text-slate-400" />
                <span className="hidden tabular-nums font-semibold sm:inline">
                  {syncingLive
                    ? "Sinkron..."
                    : `${totalFormations.toLocaleString("id-ID")} formasi`}
                </span>
              </button>

              {showDataPopover && (
                <div className="absolute -right-10 top-full z-50 mt-2 w-[min(92vw,320px)] rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xl sm:right-0 sm:w-80 dark:border-slate-700 dark:bg-slate-900">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Sumber Data Real-Time
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        isLiveSscasn
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                          : "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                      )}
                    >
                      {isLiveSscasn
                        ? "Live API SSCASN BKN"
                        : syncMeta?.source_type === "import_file"
                          ? "Impor File Dump"
                          : "Fallback Seed"}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {syncMeta?.notes ??
                      "Tersambung ke API publik api-rekrutmen.bkn.go.id dengan auto-refresh otomatis setiap 15 menit."}
                  </p>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-800/70">
                    <div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        Terakhir Sinkron
                      </div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {formatRelativeDate(syncMeta?.finished_at)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        Titik Unit / Area
                      </div>
                      <div className="font-medium tabular-nums text-slate-800 dark:text-slate-200">
                        {(syncMeta?.geocoded_exact ?? 0).toLocaleString("id-ID")} /{" "}
                        {(syncMeta?.geocoded_fallback ?? 0).toLocaleString("id-ID")}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={syncingLive}
                    onClick={() => onTriggerLiveSync()}
                    className="mt-3 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <RefreshCw
                      className={cn("h-3.5 w-3.5", syncingLive && "animate-spin")}
                    />
                    <span>
                      {syncingLive
                        ? "Menarik data live BKN..."
                        : "Sinkronkan Live SSCASN Sekarang"}
                    </span>
                  </button>
                  {syncError && (
                    <p
                      role="alert"
                      className="mt-2 rounded-lg bg-rose-50 px-2.5 py-2 text-[11px] leading-snug text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                    >
                      {syncError}
                    </p>
                  )}
                  <p className="mt-2 text-[10px] text-slate-400 dark:text-slate-500">
                    Otomatis disegarkan ulang setiap 15 menit mengikuti cache portal resmi SSCASN BKN.
                  </p>
                </div>
              )}
            </div>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={
                theme === "dark" ? "Aktifkan mode terang" : "Aktifkan mode gelap"
              }
              title={theme === "dark" ? "Mode Terang" : "Mode Gelap"}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 sm:h-9 sm:w-9 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {/* Row 2 on Mobile / Center on Desktop: Location Search + GPS + Radius */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2 lg:order-2">
          <div ref={searchBoxRef} className="relative min-w-0 flex-1 lg:max-w-md">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-4 w-4 text-slate-400 sm:left-3" />
              <input
                type="text"
                value={query}
                onFocus={() => suggestions.length > 0 && setOpenDropdown(true)}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  anchor
                    ? `Pusat: ${anchor.label}`
                    : "Cari kota / kab (Bandung, Surabaya...)"
                }
                aria-label="Cari lokasi kota atau kabupaten"
                className="h-8.5 w-full rounded-xl border border-slate-200 bg-slate-50/80 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 sm:h-9 sm:pl-9 sm:pr-8 sm:text-sm dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:bg-slate-900"
              />
              {searchingPlace ? (
                <Loader2 className="absolute right-2 h-3.5 w-3.5 animate-spin text-blue-500 sm:right-2.5 sm:h-4 sm:w-4" />
              ) : query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setSuggestions([]);
                  }}
                  aria-label="Bersihkan pencarian lokasi"
                  className="absolute right-1.5 rounded-md p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 sm:right-2 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : anchor ? (
                <button
                  type="button"
                  onClick={onClearAnchor}
                  title="Hapus pin lokasi"
                  aria-label="Hapus pin lokasi"
                  className="absolute right-1.5 rounded-md p-0.5 text-blue-600 hover:bg-blue-100 sm:right-2 dark:text-blue-400 dark:hover:bg-blue-950"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            {openDropdown && suggestions.length > 0 && (
              <ul className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                {suggestions.map((place, idx) => (
                  <li key={`${place.label}-${idx}`}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectAnchor(
                          { lat: place.lat, lng: place.lng, label: place.label },
                          radiusKm ?? 25
                        );
                        setQuery("");
                        setOpenDropdown(false);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-blue-50 dark:hover:bg-slate-800"
                    >
                      <MapPin className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                          {place.label}
                        </div>
                        <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {place.subtitle}
                        </div>
                      </div>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        {place.type === "kabkota"
                          ? "Kab/Kota"
                          : place.type === "provinsi"
                            ? "Provinsi"
                            : "OSM"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* GPS Button */}
          <button
            type="button"
            onClick={handleLocateMe}
            disabled={locatingGps}
            aria-label="Cari formasi dekat lokasi GPS saya"
            className={cn(
              "inline-flex h-8.5 shrink-0 cursor-pointer items-center gap-1 rounded-xl px-2.5 text-xs font-semibold transition-all sm:h-9 sm:gap-1.5 sm:px-3",
              anchor?.label === "Lokasi GPS Saya"
                ? "bg-blue-600 text-white shadow-sm shadow-blue-600/25 hover:bg-blue-700"
                : "bg-blue-50 text-blue-700 ring-1 ring-blue-600/20 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-500/30 dark:hover:bg-blue-900/60"
            )}
          >
            {locatingGps ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Navigation className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">Dekat Saya</span>
            <span className="sm:hidden">GPS</span>
          </button>

          {/* Radius Selector */}
          <div className="flex shrink-0 items-center rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700/80 dark:bg-slate-900">
            <span className="hidden pl-2 text-[11px] font-medium text-slate-500 xl:inline dark:text-slate-400">
              Radius:
            </span>
            <select
              aria-label="Radius pencarian"
              value={radiusKm == null ? "all" : String(radiusKm)}
              onChange={(e) => {
                const v = e.target.value;
                onChangeRadius(v === "all" ? null : Number(v));
              }}
              className="h-7.5 cursor-pointer rounded-lg bg-transparent px-1.5 text-xs font-semibold text-slate-800 focus:outline-none sm:h-8 sm:px-2 dark:text-slate-100"
            >
              {RADIUS_OPTIONS.map((opt) => (
                <option
                  key={opt.label}
                  value={opt.value == null ? "all" : String(opt.value)}
                  className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                >
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Subtle GPS warning toast bar if permission denied */}
      {gpsError && (
        <div className="flex items-center justify-between gap-2 border-t border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800 sm:px-4 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-200">
          <span>{gpsError}</span>
          <button
            type="button"
            onClick={() => setGpsError(null)}
            className="rounded p-0.5 hover:bg-amber-200/50 dark:hover:bg-amber-900"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </header>
  );
}
