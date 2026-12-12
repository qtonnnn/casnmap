"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import {
  Crosshair,
  Flame,
  Info,
  Layers,
  Loader2,
  Search,
  X,
} from "lucide-react";
import type {
  FormationGeoFeatureProperties,
  FormationGeoJsonResponse,
} from "@/types/formation";
import { createCircleGeoJson } from "@/lib/geo/distance";
import {
  COMPETITION_META,
  cn,
  escapeHtml,
  formatRatio,
  formatSalaryRange,
} from "@/lib/format";
import type { UserAnchor } from "./Navbar";
import type { ClusterDrawerItem } from "./FormationDetailDrawer";

const LIGHT_STYLE_URL =
  "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json";
const DARK_STYLE_URL =
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

const FALLBACK_OSM_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "&copy; OpenStreetMap contributors",
    },
  },
  layers: [
    {
      id: "osm-tiles",
      type: "raster",
      source: "osm",
    },
  ],
};

const EMPTY_FC: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

function toClusterDrawerItem(
  p: FormationGeoFeatureProperties
): ClusterDrawerItem {
  return {
    formasi_id: String(p.formasi_id),
    jabatan_nm: String(p.jabatan_nm),
    ins_nm: String(p.ins_nm),
    jenis_pengadaan: String(p.jenis_pengadaan),
    jenis_formasi_nm: String(p.jenis_formasi_nm),
    jumlah_formasi: Number(p.jumlah_formasi),
    rasio_persaingan:
      p.rasio_persaingan == null ? null : Number(p.rasio_persaingan),
    tingkat_persaingan: p.tingkat_persaingan,
    gaji_min: p.gaji_min == null ? null : Number(p.gaji_min),
    gaji_max: p.gaji_max == null ? null : Number(p.gaji_max),
    geo_label: p.geo_label ?? null,
  };
}

interface MapCanvasProps {
  geojson: FormationGeoJsonResponse | null;
  theme: "light" | "dark";
  anchor: UserAnchor | null;
  radiusKm: number | null;
  selectedFormasiId: string | null;
  hoveredFormasiId: string | null;
  flyToTarget: { lat: number; lng: number; zoom?: number; seq: number } | null;
  onOpenClusterItems: (
    items: ClusterDrawerItem[],
    totalInCluster: number,
    centerLat: number,
    centerLng: number
  ) => void;
  onOpenAreaCluster: (
    bbox: [number, number, number, number],
    totalInCluster: number,
    centerLat: number,
    centerLng: number
  ) => void;
  onOpenSiteCluster: (
    lat: number,
    lng: number,
    siteCount: number
  ) => void;
  onDropAnchor: (anchor: UserAnchor) => void;
  onSearchInBounds: (bbox: [number, number, number, number]) => void;
}

export function MapCanvas({
  geojson,
  theme,
  anchor,
  radiusKm,
  selectedFormasiId,
  hoveredFormasiId,
  flyToTarget,
  onOpenClusterItems,
  onOpenAreaCluster,
  onOpenSiteCluster,
  onDropAnchor,
  onSearchInBounds,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const anchorMarkerRef = useRef<maplibregl.Marker | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const styleReadyRef = useRef(false);
  const currentThemeRef = useRef(theme);
  const fallbackUsedRef = useRef(false);

  const [viewMode, setViewMode] = useState<"pins" | "heatmap">("pins");
  const [mapReady, setMapReady] = useState(false);
  const [pickPinMode, setPickPinMode] = useState(false);
  const [showLegend, setShowLegend] = useState(false);
  const [showSearchAreaBtn, setShowSearchAreaBtn] = useState(false);

  // Show legend expanded by default on desktop (>= 768px), collapsed on mobile to maximize map space
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth >= 768) {
      setShowLegend(true);
    }
  }, []);

  const geojsonRef = useRef(geojson);
  const anchorRef = useRef(anchor);
  const radiusKmRef = useRef(radiusKm);
  const viewModeRef = useRef(viewMode);
  const pickPinModeRef = useRef(pickPinMode);
  const selectedFormasiIdRef = useRef(selectedFormasiId);
  const hoveredFormasiIdRef = useRef(hoveredFormasiId);
  const onOpenClusterItemsRef = useRef(onOpenClusterItems);
  const onOpenAreaClusterRef = useRef(onOpenAreaCluster);
  const onOpenSiteClusterRef = useRef(onOpenSiteCluster);
  const onDropAnchorRef = useRef(onDropAnchor);

  geojsonRef.current = geojson;
  anchorRef.current = anchor;
  radiusKmRef.current = radiusKm;
  viewModeRef.current = viewMode;
  pickPinModeRef.current = pickPinMode;
  selectedFormasiIdRef.current = selectedFormasiId;
  hoveredFormasiIdRef.current = hoveredFormasiId;
  onOpenClusterItemsRef.current = onOpenClusterItems;
  onOpenAreaClusterRef.current = onOpenAreaCluster;
  onOpenSiteClusterRef.current = onOpenSiteCluster;
  onDropAnchorRef.current = onDropAnchor;

  const syncDataToMap = useCallback((map: maplibregl.Map) => {
    if (!styleReadyRef.current) return;

    const fc: GeoJSON.FeatureCollection = geojsonRef.current
      ? {
          type: "FeatureCollection",
          features: geojsonRef.current.features as GeoJSON.Feature[],
        }
      : EMPTY_FC;

    const clusterSrc = map.getSource("formations-cluster") as
      | maplibregl.GeoJSONSource
      | undefined;
    if (clusterSrc) clusterSrc.setData(fc);

    const heatSrc = map.getSource("formations-heat") as
      | maplibregl.GeoJSONSource
      | undefined;
    if (heatSrc) heatSrc.setData(fc);

    const radiusSrc = map.getSource("radius-circle") as
      | maplibregl.GeoJSONSource
      | undefined;
    if (radiusSrc) {
      if (anchorRef.current && radiusKmRef.current) {
        radiusSrc.setData(
          createCircleGeoJson(
            anchorRef.current.lat,
            anchorRef.current.lng,
            radiusKmRef.current
          )
        );
      } else {
        radiusSrc.setData(EMPTY_FC);
      }
    }

    const isHeat = viewModeRef.current === "heatmap";
    const setVis = (id: string, vis: "visible" | "none") => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, "visibility", vis);
      }
    };
    setVis("clusters", isHeat ? "none" : "visible");
    setVis("cluster-count", isHeat ? "none" : "visible");
    setVis("unclustered-point", isHeat ? "none" : "visible");
    setVis("unclustered-site-count", isHeat ? "none" : "visible");
    setVis("unclustered-highlight", isHeat ? "none" : "visible");
    setVis("formations-heatmap", isHeat ? "visible" : "none");

    const activeHighlightId =
      hoveredFormasiIdRef.current ?? selectedFormasiIdRef.current ?? "__none__";
    if (map.getLayer("unclustered-highlight")) {
      map.setFilter("unclustered-highlight", [
        "all",
        ["!", ["has", "point_count"]],
        ["==", ["get", "formasi_id"], activeHighlightId],
      ]);
    }
  }, []);

  const attachCustomLayers = useCallback(
    (map: maplibregl.Map) => {
      // 1. Radius overlay
      if (!map.getSource("radius-circle")) {
        map.addSource("radius-circle", {
          type: "geojson",
          data: EMPTY_FC,
        });
      }
      if (!map.getLayer("radius-fill")) {
        map.addLayer({
          id: "radius-fill",
          type: "fill",
          source: "radius-circle",
          paint: {
            "fill-color": "#2563eb",
            "fill-opacity": 0.08,
          },
        });
      }
      if (!map.getLayer("radius-outline")) {
        map.addLayer({
          id: "radius-outline",
          type: "line",
          source: "radius-circle",
          paint: {
            "line-color": "#2563eb",
            "line-width": 2,
            "line-dasharray": [4, 3],
            "line-opacity": 0.75,
          },
        });
      }

      // 2. Non-clustered Heatmap source
      if (!map.getSource("formations-heat")) {
        map.addSource("formations-heat", {
          type: "geojson",
          data: EMPTY_FC,
        });
      }
      if (!map.getLayer("formations-heatmap")) {
        map.addLayer({
          id: "formations-heatmap",
          type: "heatmap",
          source: "formations-heat",
          layout: {
            visibility: viewModeRef.current === "heatmap" ? "visible" : "none",
          },
          paint: {
            "heatmap-weight": [
              "interpolate",
              ["linear"],
              ["get", "jumlah_formasi"],
              1,
              0.2,
              25,
              0.65,
              150,
              1,
            ],
            "heatmap-intensity": [
              "interpolate",
              ["linear"],
              ["zoom"],
              4,
              0.8,
              11,
              2.2,
            ],
            "heatmap-color": [
              "interpolate",
              ["linear"],
              ["heatmap-density"],
              0,
              "rgba(37, 99, 235, 0)",
              0.2,
              "rgba(56, 189, 248, 0.55)",
              0.45,
              "rgba(16, 185, 129, 0.75)",
              0.7,
              "rgba(245, 158, 11, 0.85)",
              1,
              "rgba(225, 29, 72, 0.92)",
            ],
            "heatmap-radius": [
              "interpolate",
              ["linear"],
              ["zoom"],
              4,
              18,
              9,
              32,
              13,
              44,
            ],
            "heatmap-opacity": 0.85,
          },
        });
      }

      // 3. Clustered source accumulating true site_count totals
      if (!map.getSource("formations-cluster")) {
        map.addSource("formations-cluster", {
          type: "geojson",
          data: EMPTY_FC,
          cluster: true,
          clusterMaxZoom: 12,
          clusterRadius: 46,
          clusterProperties: {
            totalItems: ["+", ["coalesce", ["get", "site_count"], 1]],
          },
        });
      }

      if (!map.getLayer("clusters")) {
        map.addLayer({
          id: "clusters",
          type: "circle",
          source: "formations-cluster",
          filter: ["has", "point_count"],
          paint: {
            "circle-color": [
              "step",
              ["get", "totalItems"],
              "#2563eb",
              25,
              "#0284c7",
              150,
              "#059669",
              600,
              "#4f46e5",
            ],
            "circle-radius": [
              "step",
              ["get", "totalItems"],
              17,
              25,
              21,
              150,
              26,
              600,
              31,
            ],
            "circle-stroke-width": 3,
            "circle-stroke-color":
              currentThemeRef.current === "dark"
                ? "rgba(15, 23, 42, 0.9)"
                : "rgba(255, 255, 255, 0.95)",
          },
        });
      }

      if (!map.getLayer("cluster-count")) {
        map.addLayer({
          id: "cluster-count",
          type: "symbol",
          source: "formations-cluster",
          filter: ["has", "point_count"],
          layout: {
            "text-field": [
              "case",
              [">=", ["get", "totalItems"], 1000],
              [
                "concat",
                [
                  "to-string",
                  ["/", ["round", ["/", ["get", "totalItems"], 100]], 10],
                ],
                "k",
              ],
              ["to-string", ["get", "totalItems"]],
            ],
            "text-size": 11.5,
            "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          },
          paint: {
            "text-color": "#ffffff",
          },
        });
      }

      if (!map.getLayer("unclustered-highlight")) {
        map.addLayer({
          id: "unclustered-highlight",
          type: "circle",
          source: "formations-cluster",
          filter: [
            "all",
            ["!", ["has", "point_count"]],
            ["==", ["get", "formasi_id"], "__none__"],
          ],
          paint: {
            "circle-radius": 15,
            "circle-color": "#2563eb",
            "circle-opacity": 0.28,
            "circle-stroke-width": 2,
            "circle-stroke-color": "#2563eb",
          },
        });
      }

      if (!map.getLayer("unclustered-point")) {
        map.addLayer({
          id: "unclustered-point",
          type: "circle",
          source: "formations-cluster",
          filter: ["!", ["has", "point_count"]],
          paint: {
            "circle-color": [
              "match",
              ["get", "tingkat_persaingan"],
              "sepi",
              "#059669",
              "sedang",
              "#d97706",
              "ketat",
              "#ea580c",
              "sangat_ketat",
              "#e11d48",
              "#2563eb",
            ],
            "circle-radius": [
              "case",
              [">", ["coalesce", ["get", "site_count"], 1], 1],
              [
                "interpolate",
                ["linear"],
                ["coalesce", ["get", "site_count"], 1],
                2,
                11,
                50,
                15,
                250,
                19,
              ],
              [
                "interpolate",
                ["linear"],
                ["zoom"],
                5,
                5.5,
                10,
                7.5,
                14,
                9.5,
              ],
            ],
            "circle-stroke-width": 2.2,
            "circle-stroke-color":
              currentThemeRef.current === "dark" ? "#0f172a" : "#ffffff",
          },
        });
      }

      if (!map.getLayer("unclustered-site-count")) {
        map.addLayer({
          id: "unclustered-site-count",
          type: "symbol",
          source: "formations-cluster",
          filter: [
            "all",
            ["!", ["has", "point_count"]],
            [">", ["coalesce", ["get", "site_count"], 1], 1],
          ],
          layout: {
            "text-field": ["to-string", ["get", "site_count"]],
            "text-size": 10.5,
            "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          },
          paint: {
            "text-color": "#ffffff",
          },
        });
      }

      styleReadyRef.current = true;
      setMapReady(true);
      syncDataToMap(map);
    },
    [syncDataToMap]
  );

  // Initialize MapLibre GL once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: currentThemeRef.current === "dark" ? DARK_STYLE_URL : LIGHT_STYLE_URL,
      center: [113.9213, -2.5489],
      zoom: 4.3,
      minZoom: 3.5,
      maxZoom: 18,
      attributionControl: { compact: true },
    });

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: true }),
      "bottom-right"
    );

    map.on("style.load", () => {
      attachCustomLayers(map);
    });

    map.on("error", (e) => {
      if (!styleReadyRef.current && !fallbackUsedRef.current && e?.error) {
        fallbackUsedRef.current = true;
        map.setStyle(FALLBACK_OSM_STYLE);
      }
    });

    map.on("dragend", () => {
      if (!radiusKmRef.current) {
        setShowSearchAreaBtn(true);
      }
    });

    // Click cluster bubble (e.g. "2", "5", "12") -> IMMEDIATELY open Detail Drawer instead of zooming!
    map.on("click", "clusters", async (e) => {
      if (pickPinModeRef.current) return;
      const features = map.queryRenderedFeatures(e.point, {
        layers: ["clusters"],
      });
      if (!features.length) return;
      const props = features[0].properties ?? {};
      const clusterId = props.cluster_id;
      const totalItems = Number(props.totalItems ?? props.point_count ?? 1);
      const coords = (features[0].geometry as GeoJSON.Point).coordinates as [
        number,
        number,
      ];
      const src = map.getSource("formations-cluster") as maplibregl.GeoJSONSource;
      if (!src || clusterId == null) return;

      try {
        const leaves = await src.getClusterLeaves(
          Number(clusterId),
          Math.max(totalItems, 1),
          0
        );
        if (!leaves.length) return;

        const hasAggregatedLeaf = leaves.some(
          (leaf) => Number(leaf.properties?.site_count ?? 1) > 1
        );

        if (!hasAggregatedLeaf) {
          // Non-aggregated leaves: open Detail Drawer immediately with the exact formations in this bubble!
          const seen = new Set<string>();
          const items: ClusterDrawerItem[] = [];
          for (const leaf of leaves) {
            const p = leaf.properties as unknown as FormationGeoFeatureProperties;
            if (!p?.formasi_id || seen.has(String(p.formasi_id))) continue;
            seen.add(String(p.formasi_id));
            items.push(toClusterDrawerItem(p));
          }
          if (items.length > 0) {
            onOpenClusterItemsRef.current(items, totalItems, coords[1], coords[0]);
            return;
          }
        }

        // Aggregated leaves (when > 1,200 total rows nationwide): compute tight bbox of cluster leaves
        // and fetch the top formations in that area directly into the Detail Drawer!
        let minLng = coords[0];
        let maxLng = coords[0];
        let minLat = coords[1];
        let maxLat = coords[1];
        for (const leaf of leaves) {
          const [lng, lat] = (leaf.geometry as GeoJSON.Point).coordinates;
          if (lng < minLng) minLng = lng;
          if (lng > maxLng) maxLng = lng;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        }
        const pad = 0.02;
        onOpenAreaClusterRef.current(
          [minLng - pad, minLat - pad, maxLng + pad, maxLat + pad],
          totalItems,
          coords[1],
          coords[0]
        );
      } catch (err) {
        console.error("Gagal membaca isi cluster peta:", err);
      }
    });

    // Click individual or site-aggregated pin -> IMMEDIATELY open Detail Drawer!
    map.on("click", "unclustered-point", (e) => {
      if (pickPinModeRef.current) return;
      const features = map.queryRenderedFeatures(e.point, {
        layers: ["unclustered-point"],
      });
      if (!features.length) return;

      const first = features[0];
      const firstProps = first.properties as unknown as FormationGeoFeatureProperties;
      const coords = (first.geometry as GeoJSON.Point).coordinates as [
        number,
        number,
      ];
      const siteCount = Number(firstProps.site_count ?? 1);

      if (siteCount > 1) {
        onOpenSiteClusterRef.current(coords[1], coords[0], siteCount);
        return;
      }

      const seen = new Set<string>();
      const items: ClusterDrawerItem[] = [];
      for (const f of features) {
        const p = f.properties as unknown as FormationGeoFeatureProperties;
        if (!p?.formasi_id || seen.has(String(p.formasi_id))) continue;
        seen.add(String(p.formasi_id));
        items.push(toClusterDrawerItem(p));
      }
      if (items.length > 0) {
        onOpenClusterItemsRef.current(items, items.length, coords[1], coords[0]);
      }
    });

    // Hover tooltip on cluster bubbles
    map.on("mouseenter", "clusters", (e) => {
      if (!pickPinModeRef.current) {
        map.getCanvas().style.cursor = "pointer";
      }
      const f = e.features?.[0];
      if (!f || pickPinModeRef.current) return;
      const totalItems = Number(
        f.properties?.totalItems ?? f.properties?.point_count ?? 0
      );
      const coords = (f.geometry as GeoJSON.Point).coordinates as [
        number,
        number,
      ];
      if (popupRef.current) popupRef.current.remove();
      popupRef.current = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 18,
      })
        .setLngLat(coords)
        .setHTML(
          `<div style="background:${currentThemeRef.current === "dark" ? "#0f172a" : "#ffffff"};color:${currentThemeRef.current === "dark" ? "#f8fafc" : "#0f172a"};padding:7px 10px;font-family:var(--font-jakarta),sans-serif;font-size:11px;font-weight:600;">
            ${totalItems.toLocaleString("id-ID")} formasi · <span style="color:#2563eb;">Klik untuk lihat detail →</span>
          </div>`
        )
        .addTo(map);
    });

    map.on("mouseleave", "clusters", () => {
      map.getCanvas().style.cursor = pickPinModeRef.current ? "crosshair" : "";
      if (popupRef.current) {
        popupRef.current.remove();
        popupRef.current = null;
      }
    });

    // Hover tooltip on unclustered point
    map.on("mouseenter", "unclustered-point", (e) => {
      map.getCanvas().style.cursor = pickPinModeRef.current
        ? "crosshair"
        : "pointer";
      const f = e.features?.[0];
      if (!f || pickPinModeRef.current) return;
      const p = f.properties as unknown as FormationGeoFeatureProperties;
      const coords = (f.geometry as GeoJSON.Point).coordinates as [
        number,
        number,
      ];
      const comp =
        COMPETITION_META[p.tingkat_persaingan] ??
        COMPETITION_META.belum_tersedia;
      const siteCount = Number(p.site_count ?? 1);

      if (popupRef.current) popupRef.current.remove();
      const html =
        siteCount > 1
          ? `
        <div style="background:${currentThemeRef.current === "dark" ? "#0f172a" : "#ffffff"};color:${currentThemeRef.current === "dark" ? "#f8fafc" : "#0f172a"};padding:10px 12px;max-width:260px;font-family:var(--font-jakarta),sans-serif;">
          <div style="font-size:10px;font-weight:700;color:#2563eb;text-transform:uppercase;margin-bottom:3px;">${escapeHtml(p.kabkota_nm || p.provinsi_nm || "Lokasi Penempatan")}</div>
          <div style="font-size:12px;font-weight:700;line-height:1.3;">${siteCount.toLocaleString("id-ID")} formasi (${Number(p.jumlah_formasi).toLocaleString("id-ID")} kebutuhan)</div>
          <div style="font-size:11px;opacity:0.75;margin-top:2px;">${escapeHtml(p.geo_label || p.ins_nm)}</div>
          <div style="font-size:10px;font-weight:600;margin-top:6px;color:#2563eb;">Klik titik untuk lihat detail formasi →</div>
        </div>
      `
          : `
        <div style="background:${currentThemeRef.current === "dark" ? "#0f172a" : "#ffffff"};color:${currentThemeRef.current === "dark" ? "#f8fafc" : "#0f172a"};padding:10px 12px;max-width:255px;font-family:var(--font-jakarta),sans-serif;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
            <span style="font-size:10px;font-weight:700;color:#2563eb;text-transform:uppercase;">${escapeHtml(p.jenis_pengadaan)} · ${escapeHtml(p.jenis_formasi_nm)}</span>
            <span style="font-size:10px;font-weight:700;color:${comp.colorHex};">${comp.shortLabel}${p.rasio_persaingan != null ? ` · ${formatRatio(Number(p.rasio_persaingan))}` : ""}</span>
          </div>
          <div style="font-size:12px;font-weight:700;line-height:1.3;">${escapeHtml(p.jabatan_nm)}</div>
          <div style="font-size:11px;opacity:0.75;margin-top:2px;">${escapeHtml(p.ins_nm)}</div>
          <div style="font-size:11px;font-weight:600;margin-top:6px;color:#059669;">${formatSalaryRange(p.gaji_min == null ? null : Number(p.gaji_min), p.gaji_max == null ? null : Number(p.gaji_max))} · ${escapeHtml(p.jumlah_formasi)} kuota</div>
        </div>
      `;
      popupRef.current = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 12,
      })
        .setLngLat(coords)
        .setHTML(html)
        .addTo(map);
    });

    map.on("mouseleave", "unclustered-point", () => {
      map.getCanvas().style.cursor = pickPinModeRef.current ? "crosshair" : "";
      if (popupRef.current) {
        popupRef.current.remove();
        popupRef.current = null;
      }
    });

    map.on("click", (e) => {
      if (!pickPinModeRef.current) return;
      const lat = Number(e.lngLat.lat.toFixed(5));
      const lng = Number(e.lngLat.lng.toFixed(5));
      setPickPinMode(false);
      setShowSearchAreaBtn(false);
      onDropAnchorRef.current({
        lat,
        lng,
        label: `Titik Peta (${lat.toFixed(2)}, ${lng.toFixed(2)})`,
      });
    });

    mapRef.current = map;

    return () => {
      if (popupRef.current) popupRef.current.remove();
      if (anchorMarkerRef.current) anchorMarkerRef.current.remove();
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
  }, [attachCustomLayers]);

  // Switch basemap style cleanly on theme change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || currentThemeRef.current === theme) return;
    currentThemeRef.current = theme;
    styleReadyRef.current = false;
    fallbackUsedRef.current = false;
    map.setStyle(theme === "dark" ? DARK_STYLE_URL : LIGHT_STYLE_URL);
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    syncDataToMap(map);
  }, [
    geojson,
    anchor,
    radiusKm,
    viewMode,
    selectedFormasiId,
    hoveredFormasiId,
    syncDataToMap,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = pickPinMode ? "crosshair" : "";
  }, [pickPinMode]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!anchor) {
      if (anchorMarkerRef.current) {
        anchorMarkerRef.current.remove();
        anchorMarkerRef.current = null;
      }
      return;
    }

    if (!anchorMarkerRef.current) {
      const el = document.createElement("div");
      el.className =
        "relative flex items-center justify-center cursor-grab active:cursor-grabbing";
      el.style.width = "28px";
      el.style.height = "28px";
      el.innerHTML = `
        <span class="user-pin-pulse absolute inset-0 rounded-full bg-blue-500/40"></span>
        <span class="relative flex h-4 w-4 items-center justify-center rounded-full border-[2.5px] border-white bg-blue-600 shadow-lg"></span>
      `;
      el.title = "Geser pin ini untuk memindahkan pusat pencarian radius";

      const marker = new maplibregl.Marker({ element: el, draggable: true })
        .setLngLat([anchor.lng, anchor.lat])
        .addTo(map);

      marker.on("dragend", () => {
        const lngLat = marker.getLngLat();
        const lat = Number(lngLat.lat.toFixed(5));
        const lng = Number(lngLat.lng.toFixed(5));
        onDropAnchorRef.current({
          lat,
          lng,
          label: `Pin Geser (${lat.toFixed(2)}, ${lng.toFixed(2)})`,
        });
      });

      anchorMarkerRef.current = marker;
    } else {
      anchorMarkerRef.current.setLngLat([anchor.lng, anchor.lat]);
    }
  }, [anchor]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToTarget) return;
    setShowSearchAreaBtn(false);
    map.flyTo({
      center: [flyToTarget.lng, flyToTarget.lat],
      zoom: flyToTarget.zoom ?? 11.5,
      speed: 1.4,
      essential: true,
    });
  }, [flyToTarget]);

  const handleSearchThisArea = () => {
    const map = mapRef.current;
    if (!map) return;
    const b = map.getBounds();
    setShowSearchAreaBtn(false);
    onSearchInBounds([
      Number(b.getWest().toFixed(5)),
      Number(b.getSouth().toFixed(5)),
      Number(b.getEast().toFixed(5)),
      Number(b.getNorth().toFixed(5)),
    ]);
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-100 dark:bg-slate-900">
      <div ref={containerRef} className="h-full w-full" />

      {!mapReady && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-slate-100/70 backdrop-blur-[2px] dark:bg-slate-900/70">
          <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-md dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            <span>Memuat peta interaktif...</span>
          </div>
        </div>
      )}

      {/* Top-Left Controls */}
      <div className="pointer-events-none absolute left-2.5 top-2.5 z-20 flex flex-wrap items-center gap-1.5 sm:left-3 sm:top-3 sm:gap-2">
        <button
          type="button"
          onClick={() => setPickPinMode((s) => !s)}
          className={cn(
            "pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold shadow-md backdrop-blur-md transition-all sm:gap-1.5 sm:px-3 sm:py-2 sm:text-xs",
            pickPinMode
              ? "bg-blue-600 text-white ring-2 ring-blue-300"
              : "border border-slate-200/90 bg-white/95 text-slate-800 hover:bg-white dark:border-slate-700/90 dark:bg-slate-900/90 dark:text-slate-100"
          )}
        >
          <Crosshair className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {pickPinMode ? "Klik lokasi di peta..." : "Atur Pin di Peta"}
          </span>
          <span className="sm:hidden">
            {pickPinMode ? "Tap peta..." : "Atur Pin"}
          </span>
        </button>

        {showSearchAreaBtn && !radiusKm && (
          <button
            type="button"
            onClick={handleSearchThisArea}
            className="pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-xl border border-blue-200 bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-blue-700 shadow-md backdrop-blur-md transition-all hover:bg-blue-50 sm:gap-1.5 sm:px-3 sm:py-2 sm:text-xs dark:border-blue-800 dark:bg-slate-900/95 dark:text-blue-300"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Cari di Area Peta Ini</span>
            <span className="sm:hidden">Cari Area Ini</span>
          </button>
        )}
      </div>

      {/* Top-Right Control: Pins & Cluster vs Heatmap */}
      <div className="absolute right-2.5 top-2.5 z-20 flex items-center rounded-xl border border-slate-200/90 bg-white/95 p-0.5 shadow-md backdrop-blur-md sm:right-3 sm:top-3 sm:p-1 dark:border-slate-700/90 dark:bg-slate-900/90">
        <button
          type="button"
          onClick={() => setViewMode("pins")}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-all sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs",
            viewMode === "pins"
              ? "bg-blue-600 text-white shadow-xs"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          )}
        >
          <Layers className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Pin &amp; Cluster</span>
          <span className="sm:hidden">Pin</span>
        </button>
        <button
          type="button"
          onClick={() => setViewMode("heatmap")}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-all sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs",
            viewMode === "heatmap"
              ? "bg-gradient-to-r from-amber-500 to-rose-600 text-white shadow-xs"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          )}
        >
          <Flame className="h-3.5 w-3.5" />
          <span>Heatmap</span>
        </button>
      </div>

      {/* Bottom-Left Legend (positioned above mobile switcher on small screens) */}
      <div className="absolute bottom-16 left-2.5 z-20 lg:bottom-3 lg:left-3">
        {showLegend ? (
          <div className="w-56 rounded-2xl border border-slate-200/90 bg-white/92 p-3 text-[11px] shadow-lg backdrop-blur-md dark:border-slate-700/90 dark:bg-slate-900/92">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-100">
                {viewMode === "heatmap" ? "Kepadatan Kuota" : "Warna Persaingan"}
              </span>
              <button
                type="button"
                onClick={() => setShowLegend(false)}
                aria-label="Sembunyikan legenda"
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-3 w-3" />
              </button>
            </div>

            {viewMode === "heatmap" ? (
              <div>
                <div className="h-2.5 w-full rounded-full bg-gradient-to-r from-sky-400 via-emerald-500 via-amber-500 to-rose-600" />
                <div className="mt-1 flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
                  <span>Sedikit</span>
                  <span>Padat Kuota</span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[10px] text-slate-600 dark:text-slate-300">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                  <span>Sepi (&lt;1:5)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                  <span>Sedang</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-orange-600" />
                  <span>Ketat</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-600" />
                  <span>Sangat Ketat</span>
                </div>
                <div className="col-span-2 flex items-center gap-1.5 pt-0.5 text-slate-500 dark:text-slate-400">
                  <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                  <span>Pelamar belum dirilis BKN</span>
                </div>
              </div>
            )}

            <div className="mt-2 border-t border-slate-200/80 pt-1.5 text-[10px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
              {anchor
                ? "Tip: Seret pin biru untuk menggeser radius, atau klik angka untuk langsung lihat detail."
                : "Tip: Klik angka/pin di peta untuk langsung melihat detail formasi."}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowLegend(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-md backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200"
          >
            <Info className="h-3.5 w-3.5" />
            <span>Legenda</span>
          </button>
        )}
      </div>
    </div>
  );
}
