"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { List, Map as MapIcon } from "lucide-react";
import type {
  FilterFacetsResponse,
  FormationDetail,
  FormationGeoJsonResponse,
  FormationSummary,
  PaginatedFormationsResponse,
  SearchFilters,
  SortOption,
} from "@/types/formation";
import { cn } from "@/lib/format";
import { fetchJson } from "@/lib/http";
import { Navbar, type UserAnchor } from "./Navbar";
import { FilterBar } from "./FilterBar";
import { FormationListPanel } from "./FormationListPanel";
import { MapCanvas } from "./MapCanvas";
import {
  FormationDetailDrawer,
  type ClusterDrawerContext,
  type ClusterDrawerItem,
} from "./FormationDetailDrawer";
import { SupportQrisModal } from "./SupportQrisModal";

interface CasnMapAppProps {
  initialFacets: FilterFacetsResponse;
}

function zoomForRadius(radiusKm: number | null): number {
  if (radiusKm == null) return 4.4;
  if (radiusKm <= 5) return 12.2;
  if (radiusKm <= 10) return 11.2;
  if (radiusKm <= 25) return 10.0;
  if (radiusKm <= 50) return 9.0;
  return 8.0;
}

function buildApiQueryString(
  filters: SearchFilters,
  anchor: UserAnchor | null,
  radiusKm: number | null,
  includeNational: boolean,
  sort: SortOption,
  includePagination: boolean
): string {
  const params = new URLSearchParams();
  if (filters.eventId && filters.eventId !== "all") {
    params.set("eventId", filters.eventId);
  }
  if (filters.q) params.set("q", filters.q);
  if (filters.jenjang) params.set("jenjang", filters.jenjang);
  if (filters.pendidikan) params.set("pendidikan", filters.pendidikan);
  if (filters.jenisPengadaan) params.set("jenisPengadaan", filters.jenisPengadaan);
  if (filters.jenisFormasi) params.set("jenisFormasi", filters.jenisFormasi);
  if (filters.instansiKategori) params.set("instansiKategori", filters.instansiKategori);
  if (filters.insNm) params.set("insNm", filters.insNm);
  if (filters.gajiMin) params.set("gajiMin", String(filters.gajiMin));
  if (filters.persaingan) params.set("persaingan", filters.persaingan);
  if (filters.disableOnly) params.set("disableOnly", "true");

  if (anchor) {
    params.set("lat", String(anchor.lat));
    params.set("lng", String(anchor.lng));
  }
  if (anchor && radiusKm != null) {
    params.set("radiusKm", String(radiusKm));
    if (includeNational) params.set("includeNational", "true");
  } else if (filters.bbox && filters.bbox.length === 4) {
    params.set("bbox", filters.bbox.join(","));
  }

  if (includePagination) {
    params.set("sort", sort);
    params.set("page", String(filters.page ?? 1));
    params.set("limit", "30");
  }
  return params.toString();
}

export function CasnMapApp({ initialFacets }: CasnMapAppProps) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [facets, setFacets] = useState<FilterFacetsResponse>(initialFacets);
  const [filters, setFilters] = useState<SearchFilters>({
    eventId: initialFacets.defaultEventId ?? undefined,
    page: 1,
  });
  const [anchor, setAnchor] = useState<UserAnchor | null>(null);
  const [radiusKm, setRadiusKm] = useState<number | null>(null);
  const [includeNational, setIncludeNational] = useState(false);
  const [sort, setSort] = useState<SortOption>("most_slots");

  const [listData, setListData] = useState<PaginatedFormationsResponse | null>(null);
  const [geojson, setGeojson] = useState<FormationGeoJsonResponse | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [listRetryTick, setListRetryTick] = useState(0);
  const [syncingLive, setSyncingLive] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncRefreshTick, setSyncRefreshTick] = useState(0);

  const [selectedFormasiId, setSelectedFormasiId] = useState<string | null>(null);
  const [hoveredFormasiId, setHoveredFormasiId] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<FormationDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [clusterContext, setClusterContext] =
    useState<ClusterDrawerContext | null>(null);

  const detailAbortRef = useRef<AbortController | null>(null);
  const clusterAbortRef = useRef<AbortController | null>(null);

  const [mobileTab, setMobileTab] = useState<"map" | "list">("map");
  const [flyToTarget, setFlyToTarget] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    seq: number;
  } | null>(null);
  const flySeqRef = useRef(0);

  // Restore theme & URL params on initial mount
  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem("casnmap-theme");
      if (savedTheme === "dark") {
        setTheme("dark");
        document.documentElement.classList.add("dark");
      } else {
        document.documentElement.classList.remove("dark");
      }

      const sp = new URLSearchParams(window.location.search);
      const lat = sp.get("lat");
      const lng = sp.get("lng");
      const rad = sp.get("radius");
      const label = sp.get("lokasi");

      if (
        lat &&
        lng &&
        Number.isFinite(Number(lat)) &&
        Number.isFinite(Number(lng))
      ) {
        const parsedAnchor: UserAnchor = {
          lat: Number(lat),
          lng: Number(lng),
          label: label || "Lokasi Terpilih",
        };
        const parsedRadius =
          rad && Number.isFinite(Number(rad)) ? Number(rad) : 25;
        setAnchor(parsedAnchor);
        setRadiusKm(parsedRadius);
        setSort("nearest");
        flySeqRef.current += 1;
        setFlyToTarget({
          lat: parsedAnchor.lat,
          lng: parsedAnchor.lng,
          zoom: zoomForRadius(parsedRadius),
          seq: flySeqRef.current,
        });
      }

      const nextFilters: SearchFilters = {
        eventId: sp.get("event") ?? initialFacets.defaultEventId ?? undefined,
        page: 1,
      };
      if (sp.get("q")) nextFilters.q = sp.get("q")!;
      if (sp.get("jenjang")) nextFilters.jenjang = sp.get("jenjang")!;
      if (sp.get("pendidikan")) nextFilters.pendidikan = sp.get("pendidikan")!;
      if (sp.get("jp")) nextFilters.jenisPengadaan = sp.get("jp")!;
      if (sp.get("jf")) nextFilters.jenisFormasi = sp.get("jf")!;
      if (sp.get("persaingan")) {
        nextFilters.persaingan = sp.get(
          "persaingan"
        ) as SearchFilters["persaingan"];
      }
      setFilters(nextFilters);
    } catch {
      // ignore storage/URL errors
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleTheme = () => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      try {
        localStorage.setItem("casnmap-theme", next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Sync key filter state to URL query string
  useEffect(() => {
    try {
      const sp = new URLSearchParams();
      if (
        filters.eventId &&
        filters.eventId !== initialFacets.defaultEventId
      ) {
        sp.set("event", filters.eventId);
      }
      if (anchor) {
        sp.set("lat", String(anchor.lat));
        sp.set("lng", String(anchor.lng));
        sp.set("lokasi", anchor.label);
      }
      if (anchor && radiusKm != null) sp.set("radius", String(radiusKm));
      if (filters.q) sp.set("q", filters.q);
      if (filters.jenjang) sp.set("jenjang", filters.jenjang);
      if (filters.pendidikan) sp.set("pendidikan", filters.pendidikan);
      if (filters.jenisPengadaan) sp.set("jp", filters.jenisPengadaan);
      if (filters.jenisFormasi) sp.set("jf", filters.jenisFormasi);
      if (filters.persaingan) sp.set("persaingan", filters.persaingan);

      const qs = sp.toString();
      const targetUrl = qs ? `?${qs}` : window.location.pathname;
      window.history.replaceState(null, "", targetUrl);
    } catch {
      // ignore history errors
    }
  }, [anchor, radiusKm, filters, initialFacets.defaultEventId]);

  // Refresh facets whenever active event changes or live sync finishes
  useEffect(() => {
    const controller = new AbortController();
    const qs = filters.eventId
      ? `?eventId=${encodeURIComponent(filters.eventId)}`
      : "";
    fetch(`/api/filters${qs}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setFacets(data as FilterFacetsResponse);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [filters.eventId, syncRefreshTick]);

  // Fetch paginated list + lightweight map GeoJSON
  useEffect(() => {
    const controller = new AbortController();
    setLoadingList(true);
    setListError(null);

    const listQs = buildApiQueryString(
      filters,
      anchor,
      radiusKm,
      includeNational,
      sort,
      true
    );
    const geoQs = buildApiQueryString(
      filters,
      anchor,
      radiusKm,
      false,
      sort,
      false
    );

    Promise.all([
      fetchJson<PaginatedFormationsResponse>(`/api/formations?${listQs}`, {
        signal: controller.signal,
      }),
      fetchJson<FormationGeoJsonResponse>(`/api/formations/geojson?${geoQs}`, {
        signal: controller.signal,
      }),
    ])
      .then(([listJson, geoJsonData]) => {
        setListData(listJson);
        setGeojson(geoJsonData);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.error("Gagal memuat formasi:", err);
          setListData(null);
          setGeojson(null);
          setListError("Server gagal memproses permintaan.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingList(false);
        }
      });

    return () => controller.abort();
  }, [
    filters,
    anchor,
    radiusKm,
    includeNational,
    sort,
    syncRefreshTick,
    listRetryTick,
  ]);

  const handleTriggerLiveSync = async () => {
    if (syncingLive) return;
    setSyncingLive(true);
    setSyncError(null);
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as {
          error?: unknown;
        } | null;
        setSyncError(
          typeof payload?.error === "string"
            ? payload.error
            : "Sinkronisasi gagal. Coba lagi beberapa saat lagi."
        );
        return;
      }
      setSyncRefreshTick((t) => t + 1);
    } catch (err) {
      console.error("Gagal menyinkronkan data SSCASN live:", err);
      setSyncError(
        "Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi."
      );
    } finally {
      setSyncingLive(false);
    }
  };

  /**
   * Always fetches detail by immutable BKN UUID (`formasi_id`), cancelling any previous
   * request and immediately clearing stale `detailData` so wrong details can never appear.
   */
  const openFormationDetail = useCallback(
    async (
      formasiId: string,
      options: { shouldFly?: boolean; keepClusterContext?: boolean } = {}
    ) => {
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;

      if (!options.keepClusterContext) {
        clusterAbortRef.current?.abort();
        setClusterContext(null);
      }

      setSelectedFormasiId(formasiId);
      setDetailData(null);
      setDetailError(null);
      setDrawerOpen(true);
      setLoadingDetail(true);

      try {
        const qs = anchor
          ? `?lat=${encodeURIComponent(anchor.lat)}&lng=${encodeURIComponent(anchor.lng)}`
          : "";
        const res = await fetch(
          `/api/formations/${encodeURIComponent(formasiId)}${qs}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          setDetailError(
            "Formasi ini tidak ditemukan atau baru saja berubah saat pembaruan data."
          );
          return;
        }
        const data = (await res.json()) as FormationDetail;
        if (controller.signal.aborted) return;

        setDetailData(data);
        if (options.shouldFly && data.lat != null && data.lng != null) {
          flySeqRef.current += 1;
          setFlyToTarget({
            lat: data.lat,
            lng: data.lng,
            zoom: data.geo_precision === "exact_unit" ? 13.5 : 11.5,
            seq: flySeqRef.current,
          });
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          console.error("Gagal memuat detail formasi:", err);
          setDetailError("Gagal memuat detail formasi. Coba klik ulang.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingDetail(false);
        }
      }
    },
    [anchor]
  );

  // Direct map cluster / pin click:
  // - Single pin (1 formation): open Detail Drawer immediately
  // - Multi-formation bubble (2+): open full-height Cluster List View FIRST (no detail blocking it);
  //   detail opens cleanly once the user clicks an item in the list!
  const handleOpenClusterItems = useCallback(
    (
      items: ClusterDrawerItem[],
      totalInCluster: number,
      centerLat: number,
      centerLng: number
    ) => {
      if (items.length === 0) return;
      clusterAbortRef.current?.abort();
      detailAbortRef.current?.abort();

      if (items.length === 1) {
        setClusterContext(null);
        openFormationDetail(items[0].formasi_id, {
          shouldFly: false,
          keepClusterContext: false,
        });
        return;
      }

      setSelectedFormasiId(null);
      setDetailData(null);
      setDetailError(null);
      setLoadingDetail(false);
      setClusterContext({ items, totalInCluster, centerLat, centerLng });
      setDrawerOpen(true);
    },
    [openFormationDetail]
  );

  const fetchClusterAreaIntoDrawer = useCallback(
    async (
      spatialParams: URLSearchParams,
      totalInCluster: number,
      centerLat: number,
      centerLng: number
    ) => {
      clusterAbortRef.current?.abort();
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      clusterAbortRef.current = controller;

      setSelectedFormasiId(null);
      setDetailData(null);
      setDetailError(null);
      setLoadingDetail(false);
      setDrawerOpen(true);
      setClusterContext({
        items: [],
        totalInCluster,
        centerLat,
        centerLng,
        loadingItems: true,
      });

      // Preserve all active attribute filters when loading formations inside the clicked bubble
      if (filters.eventId && filters.eventId !== "all") {
        spatialParams.set("eventId", filters.eventId);
      }
      if (filters.q) spatialParams.set("q", filters.q);
      if (filters.jenjang) spatialParams.set("jenjang", filters.jenjang);
      if (filters.pendidikan) spatialParams.set("pendidikan", filters.pendidikan);
      if (filters.jenisPengadaan) {
        spatialParams.set("jenisPengadaan", filters.jenisPengadaan);
      }
      if (filters.jenisFormasi) {
        spatialParams.set("jenisFormasi", filters.jenisFormasi);
      }
      if (filters.instansiKategori) {
        spatialParams.set("instansiKategori", filters.instansiKategori);
      }
      if (filters.insNm) spatialParams.set("insNm", filters.insNm);
      if (filters.gajiMin) spatialParams.set("gajiMin", String(filters.gajiMin));
      if (filters.persaingan) spatialParams.set("persaingan", filters.persaingan);
      if (filters.disableOnly) spatialParams.set("disableOnly", "true");
      spatialParams.set("sort", "most_slots");
      spatialParams.set("limit", "50");

      try {
        const res = await fetch(`/api/formations?${spatialParams.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("Gagal mengambil daftar formasi di area ini.");
        const json = (await res.json()) as PaginatedFormationsResponse;
        if (controller.signal.aborted) return;

        const mapped: ClusterDrawerItem[] = json.items.map((item) => ({
          formasi_id: item.formasi_id,
          jabatan_nm: item.jabatan_nm,
          ins_nm: item.ins_nm,
          jenis_pengadaan: item.jenis_pengadaan,
          jenis_formasi_nm: item.jenis_formasi_nm,
          jumlah_formasi: item.jumlah_formasi,
          rasio_persaingan: item.rasio_persaingan,
          tingkat_persaingan: item.tingkat_persaingan,
          gaji_min: item.gaji_min,
          gaji_max: item.gaji_max,
          geo_label: item.geo_label,
        }));

        if (mapped.length === 0) {
          setClusterContext(null);
          setDetailError("Tidak ada formasi ditemukan pada titik ini.");
          return;
        }

        if (mapped.length === 1) {
          setClusterContext(null);
          openFormationDetail(mapped[0].formasi_id, {
            shouldFly: false,
            keepClusterContext: false,
          });
          return;
        }

        setClusterContext({
          items: mapped,
          totalInCluster: Math.max(totalInCluster, json.total),
          centerLat,
          centerLng,
          loadingItems: false,
        });
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          setClusterContext({
            items: [],
            totalInCluster,
            centerLat,
            centerLng,
            loadingItems: false,
          });
          setDetailError("Gagal memuat daftar formasi di titik ini.");
        }
      }
    },
    [filters, openFormationDetail]
  );

  const handleOpenAreaCluster = useCallback(
    (
      bbox: [number, number, number, number],
      totalInCluster: number,
      centerLat: number,
      centerLng: number
    ) => {
      const sp = new URLSearchParams();
      sp.set("bbox", bbox.join(","));
      fetchClusterAreaIntoDrawer(sp, totalInCluster, centerLat, centerLng);
    },
    [fetchClusterAreaIntoDrawer]
  );

  const handleOpenSiteCluster = useCallback(
    (lat: number, lng: number, siteCount: number) => {
      const sp = new URLSearchParams();
      sp.set("lat", String(lat));
      sp.set("lng", String(lng));
      sp.set("radiusKm", "1");
      fetchClusterAreaIntoDrawer(sp, siteCount, lat, lng);
    },
    [fetchClusterAreaIntoDrawer]
  );

  const handleSelectAnchor = (nextAnchor: UserAnchor, defaultRadius = 25) => {
    setAnchor(nextAnchor);
    setRadiusKm(defaultRadius);
    setFilters((prev) => ({ ...prev, bbox: undefined, page: 1 }));
    setSort("nearest");
    flySeqRef.current += 1;
    setFlyToTarget({
      lat: nextAnchor.lat,
      lng: nextAnchor.lng,
      zoom: zoomForRadius(defaultRadius),
      seq: flySeqRef.current,
    });
  };

  const handleDropAnchor = (nextAnchor: UserAnchor) => {
    const appliedRadius = radiusKm ?? 25;
    setAnchor(nextAnchor);
    setRadiusKm(appliedRadius);
    setFilters((prev) => ({ ...prev, bbox: undefined, page: 1 }));
    setSort("nearest");
  };

  const handleChangeRadius = (nextRadius: number | null) => {
    setRadiusKm(nextRadius);
    setFilters((prev) => ({ ...prev, bbox: undefined, page: 1 }));

    if (nextRadius == null) {
      setIncludeNational(false);
      if (sort === "nearest" && !anchor) {
        setSort("most_slots");
      }
      return;
    }

    if (anchor) {
      flySeqRef.current += 1;
      setFlyToTarget({
        lat: anchor.lat,
        lng: anchor.lng,
        zoom: zoomForRadius(nextRadius),
        seq: flySeqRef.current,
      });
    } else {
      const defaultAnchor: UserAnchor = {
        lat: -6.1862,
        lng: 106.8341,
        label: "Jakarta Pusat (Default)",
      };
      setAnchor(defaultAnchor);
      setSort("nearest");
      flySeqRef.current += 1;
      setFlyToTarget({
        lat: defaultAnchor.lat,
        lng: defaultAnchor.lng,
        zoom: zoomForRadius(nextRadius),
        seq: flySeqRef.current,
      });
    }
  };

  const handleClearAnchor = () => {
    setAnchor(null);
    setRadiusKm(null);
    setIncludeNational(false);
    setFilters((prev) => ({ ...prev, bbox: undefined, page: 1 }));
    if (sort === "nearest") setSort("most_slots");
    flySeqRef.current += 1;
    setFlyToTarget({
      lat: -2.5489,
      lng: 113.9213,
      zoom: 4.3,
      seq: flySeqRef.current,
    });
  };

  const handleSelectEvent = (eventId: string) => {
    setFilters({
      eventId,
      page: 1,
    });
    setDrawerOpen(false);
    setSelectedFormasiId(null);
    setClusterContext(null);
  };

  const handleUpdateFilters = (patch: Partial<SearchFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  };

  const handleResetFilters = () => {
    setFilters((prev) => ({ eventId: prev.eventId, page: 1 }));
  };

  const handleSelectCard = (formation: FormationSummary) => {
    openFormationDetail(formation.formasi_id, {
      shouldFly: true,
      keepClusterContext: false,
    });
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      <Navbar
        anchor={anchor}
        radiusKm={radiusKm}
        onSelectAnchor={handleSelectAnchor}
        onChangeRadius={handleChangeRadius}
        onClearAnchor={handleClearAnchor}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        totalFormations={facets.totalFormations}
        syncMeta={listData?.syncMeta ?? facets.syncMeta}
        syncingLive={syncingLive}
        syncError={syncError}
        onTriggerLiveSync={handleTriggerLiveSync}
        onOpenSupportModal={() => setSupportModalOpen(true)}
      />

      <FilterBar
        filters={filters}
        facets={facets}
        onUpdateFilters={handleUpdateFilters}
        onSelectEvent={handleSelectEvent}
        onResetFilters={handleResetFilters}
      />

      {/* Split-View Main Area */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          className={cn(
            "h-full w-full shrink-0 lg:block lg:w-[410px] xl:w-[440px]",
            mobileTab === "list" ? "block" : "hidden"
          )}
        >
          <FormationListPanel
            data={listData}
            loading={loadingList}
            error={listError}
            onRetry={() => setListRetryTick((t) => t + 1)}
            anchor={anchor}
            radiusKm={radiusKm}
            includeNational={includeNational}
            onToggleIncludeNational={() => setIncludeNational((s) => !s)}
            sort={sort}
            onChangeSort={(s) => {
              setSort(s);
              setFilters((prev) => ({ ...prev, page: 1 }));
            }}
            selectedFormasiId={selectedFormasiId}
            onSelectFormation={handleSelectCard}
            onHoverFormation={setHoveredFormasiId}
            onPageChange={(page) => setFilters((prev) => ({ ...prev, page }))}
            onExpandRadius={handleChangeRadius}
            onResetFilters={handleResetFilters}
          />
        </div>

        <div
          className={cn(
            "relative h-full min-w-0 flex-1 lg:block",
            mobileTab === "map" ? "block" : "hidden"
          )}
        >
          <MapCanvas
            geojson={geojson}
            theme={theme}
            anchor={anchor}
            radiusKm={radiusKm}
            selectedFormasiId={selectedFormasiId}
            hoveredFormasiId={hoveredFormasiId}
            flyToTarget={flyToTarget}
            onOpenClusterItems={handleOpenClusterItems}
            onOpenAreaCluster={handleOpenAreaCluster}
            onOpenSiteCluster={handleOpenSiteCluster}
            onDropAnchor={handleDropAnchor}
            onSearchInBounds={(bbox) => {
              setFilters((prev) => ({ ...prev, bbox, page: 1 }));
            }}
          />
        </div>

        {/* Mobile Floating View Switcher */}
        <div className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 lg:hidden">
          <button
            type="button"
            onClick={() =>
              setMobileTab((prev) => (prev === "map" ? "list" : "map"))
            }
            className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-slate-900 px-4 py-2.5 text-xs font-bold text-white shadow-xl ring-1 ring-white/15 transition-transform active:scale-95 dark:bg-blue-600"
          >
            {mobileTab === "map" ? (
              <>
                <List className="h-4 w-4" />
                <span>
                  Lihat Daftar ({listData?.total.toLocaleString("id-ID") ?? 0})
                </span>
              </>
            ) : (
              <>
                <MapIcon className="h-4 w-4" />
                <span>Lihat Peta</span>
              </>
            )}
          </button>
        </div>
      </main>

      <FormationDetailDrawer
        detail={detailData}
        loading={loadingDetail}
        error={detailError}
        open={drawerOpen}
        selectedFormasiId={selectedFormasiId}
        clusterContext={clusterContext}
        onClose={() => {
          detailAbortRef.current?.abort();
          clusterAbortRef.current?.abort();
          setDrawerOpen(false);
          setSelectedFormasiId(null);
          setClusterContext(null);
        }}
        onBackToClusterList={() => {
          detailAbortRef.current?.abort();
          setSelectedFormasiId(null);
          setDetailData(null);
          setDetailError(null);
          setLoadingDetail(false);
        }}
        onSelectFormasiId={(fid) =>
          openFormationDetail(fid, {
            shouldFly: false,
            keepClusterContext: Boolean(clusterContext),
          })
        }
        onZoomToCoords={(lat, lng) => {
          flySeqRef.current += 1;
          setFlyToTarget({ lat, lng, zoom: 12.5, seq: flySeqRef.current });
        }}
      />
      <SupportQrisModal
        open={supportModalOpen}
        onClose={() => setSupportModalOpen(false)}
      />
    </div>
  );
}
