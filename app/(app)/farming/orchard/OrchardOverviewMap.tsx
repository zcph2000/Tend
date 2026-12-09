"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { addPlantLayers, representativePoint, type LngLat, type PlacedPlant } from "@/lib/orchardGeometry";
import type { FieldOutline } from "./PlacementEditor";

export default function OrchardOverviewMap({ token, center, fields, plants }: { token: string; center: LngLat; fields: FieldOutline[]; plants: PlacedPlant[] }) {
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();
  useEffect(() => {
    let map: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    let cancelled = false;
    (async () => {
      const mapboxgl = (await import("mapbox-gl")).default;
      if (cancelled || !box.current) return;
      mapboxgl.accessToken = token;
      map = new mapboxgl.Map({ container: box.current, style: "mapbox://styles/mapbox/satellite-streets-v12", center, zoom: 17 });
      map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
      map.on("load", () => {
        map.addSource("fields", { type: "geojson", data: { type: "FeatureCollection", features: fields.filter(f => f.ring).map(f => ({ type: "Feature", properties: { name: f.name }, geometry: { type: "Polygon", coordinates: [f.ring] } })) } });
        map.addLayer({ id: "fields-line", type: "line", source: "fields", paint: { "line-color": "#ffffff", "line-width": 1.5, "line-dasharray": [3, 2] } });
        addPlantLayers(map, plants, id => router.push(`/farming/orchard/${id}`));
        const pts: LngLat[] = plants.filter(p => p.geojson).flatMap(p => {
          const g = p.geojson!;
          return g.type === "Point" ? [g.coordinates] : g.type === "LineString" ? g.coordinates : g.coordinates[0].length ? g.coordinates[0] as LngLat[] : [representativePoint(g)];
        });
        if (pts.length > 0) {
          const lngs = pts.map(p => p[0]), lats = pts.map(p => p[1]);
          map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 40, animate: false, maxZoom: 19 });
        }
      });
    })();
    return () => { cancelled = true; if (map) map.remove(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  return <div ref={box} className="w-full rounded-xl overflow-hidden" style={{ height: 320, background: "#111" }} />;
}
