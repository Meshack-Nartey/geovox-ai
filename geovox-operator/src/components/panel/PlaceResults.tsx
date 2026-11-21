"use client";

import { apiUrl } from "@/lib/hub-url";
import { LoaderCircle, MapPin } from "lucide-react";
import { useEffect, useState } from "react";
import { useGeoVox } from "@/lib/store";
import type { LngLat } from "@/lib/types";

export interface PlaceHit {
  id: string;
  name: string;
  address: string;
  kind: string;
  point: LngLat;
  bbox: [number, number, number, number];
}

/** OpenStreetMap place search (Nominatim, biased to the current view). */
export function usePlaceSearch(query: string) {
  const { state } = useGeoVox();
  const [hits, setHits] = useState<PlaceHit[]>([]);
  const [loading, setLoading] = useState(false);
  const q = query.trim();
  const bbox = state.view.bbox.map((v) => v.toFixed(2)).join(",");

  useEffect(() => {
    if (q.length < 3) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      setLoading(true);
      fetch(apiUrl(`/api/osm/search?q=${encodeURIComponent(q)}&bbox=${bbox}`), { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : []))
        .then((h: PlaceHit[]) => setHits(Array.isArray(h) ? h : []))
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 550);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, bbox]);

  return { hits: q.length < 3 ? [] : hits, loading: q.length >= 3 && loading };
}

export function PlaceResults({ query }: { query: string }) {
  const { dispatch } = useGeoVox();
  const { hits, loading } = usePlaceSearch(query);
  if (query.trim().length < 3) return null;

  return (
    <div className="border-b border-[#e8eaed] pb-1">
      <div className="flex items-center gap-2 px-6 pb-1 pt-3 text-[12px] font-medium uppercase tracking-wide text-[#70757a]">
        Places · OpenStreetMap {loading && <LoaderCircle size={12} className="animate-spin" />}
      </div>
      {!loading && !hits.length && <div className="px-6 py-2 text-[13px] text-[#9aa0a6]">No places found</div>}
      {hits.slice(0, 5).map((h) => (
        <button
          key={h.id}
          onClick={() => {
            dispatch({ type: "place", p: { name: h.name, address: h.address, point: h.point } });
            dispatch({ type: "fly", f: { center: h.point, zoom: 16, bbox: h.bbox } });
          }}
          className="flex w-full items-start gap-4 px-6 py-2.5 text-left hover:bg-[#f8f9fa]"
        >
          <MapPin size={18} className="mt-0.5 shrink-0 text-[#5f6368]" />
          <span className="min-w-0">
            <span className="block truncate text-[14px] text-[#202124]">{h.name}</span>
            <span className="block truncate text-[12px] text-[#70757a]">{h.address}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
