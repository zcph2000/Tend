"use client";

import { useEffect, useRef, useState } from "react";
import {
  addPlantLayers, circleRing, countFor, DEFAULT_SPACING, fieldIdFor, geometryFromPoints, lineLengthM, pointsFromGeometry,
  PLACEMENT_LABEL, ringAreaM2, type LngLat, type PlacedPlant, type Placement, type PlantGeometry,
} from "@/lib/orchardGeometry";

export type FieldOutline = { id: string; name: string; ring: LngLat[] | null };
export type PlacementValue = {
  placement: Placement | null; geometry: PlantGeometry | null; spacing: number; rowSpacing: number; crown: number;
  fieldId: string | null; quantity: number | null;
};

type Props = {
  token: string; center: LngLat; fields: FieldOutline[]; others: PlacedPlant[]; plantType: string;
  initial?: { placement: Placement | null; geometry: PlantGeometry | null; spacing: number | null; rowSpacing: number | null; crown: number | null };
  onChange: (v: PlacementValue) => void;
};

const fmt = (n: number) => n.toLocaleString("da-DK", { maximumFractionDigits: 1 });

export default function PlacementEditor({ token, center, fields, others, plantType, initial, onChange }: Props) {
  const box = useRef<HTMLDivElement>(null);
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const mapRef = useRef<any>(null);
  /* eslint-enable @typescript-eslint/no-explicit-any */
  const def = DEFAULT_SPACING[plantType] ?? DEFAULT_SPACING.andet;
  const [placement, setPlacement] = useState<Placement | null>(initial?.placement ?? null);
  const [pts, setPts] = useState<LngLat[]>(() => pointsFromGeometry(initial?.geometry ?? null));
  const [spacing, setSpacing] = useState<number>(initial?.spacing ?? def.spacing);
  const [rowSpacing, setRowSpacing] = useState<number>(initial?.rowSpacing ?? def.row);
  const [crown, setCrown] = useState<number>(initial?.crown ?? def.crown);
  const [edited, setEdited] = useState(!!initial?.spacing);
  const [ready, setReady] = useState(false);
  const placementRef = useRef(placement);
  placementRef.current = placement;
  const cb = useRef(onChange);
  cb.current = onChange;

  // Nye standardafstande, når typen skifter og brugeren ikke selv har rettet dem
  useEffect(() => {
    if (edited) return;
    setSpacing(def.spacing); setRowSpacing(def.row); setCrown(def.crown);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plantType]);

  const show = placement !== null || !!initial?.geometry;
  const geometry = placement ? geometryFromPoints(placement, pts) : null;
  const quantity = countFor(geometry, spacing, rowSpacing);

  // Giv forælderen den samlede værdi
  useEffect(() => {
    cb.current({ placement, geometry, spacing, rowSpacing, crown, quantity, fieldId: geometry ? fieldIdFor(geometry, fields) : null });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placement, JSON.stringify(geometry), spacing, rowSpacing, crown]);

  // Opret kortet (først når der skal bruges et)
  useEffect(() => {
    if (!show) return;
    let map: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    let cancelled = false;
    (async () => {
      const mapboxgl = (await import("mapbox-gl")).default;
      if (cancelled || !box.current) return;
      mapboxgl.accessToken = token;
      const start = initial?.geometry ? (pointsFromGeometry(initial.geometry)[0] ?? center) : center;
      map = new mapboxgl.Map({ container: box.current, style: "mapbox://styles/mapbox/satellite-streets-v12", center: start, zoom: 18 });
      map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
      map.on("load", () => {
        const empty = { type: "FeatureCollection", features: [] };
        map.addSource("fields", { type: "geojson", data: { type: "FeatureCollection", features: fields.filter(f => f.ring).map(f => ({ type: "Feature", properties: { name: f.name }, geometry: { type: "Polygon", coordinates: [f.ring] } })) } });
        map.addLayer({ id: "fields-line", type: "line", source: "fields", paint: { "line-color": "#ffffff", "line-width": 2, "line-dasharray": [3, 2] } });
        addPlantLayers(map, others);
        map.setPaintProperty("plants-pts", "circle-opacity", 0.6);
        map.addSource("draw", { type: "geojson", data: empty });
        map.addLayer({ id: "draw-crown", type: "fill", source: "draw", filter: ["==", "kind", "crown"], paint: { "fill-color": "#fbbf24", "fill-opacity": 0.25 } });
        map.addLayer({ id: "draw-fill", type: "fill", source: "draw", filter: ["==", "kind", "area"], paint: { "fill-color": "#fbbf24", "fill-opacity": 0.3 } });
        map.addLayer({ id: "draw-line", type: "line", source: "draw", filter: ["in", "kind", "line", "area"], paint: { "line-color": "#fbbf24", "line-width": 3 } });
        map.addLayer({ id: "draw-pts", type: "circle", source: "draw", filter: ["==", "kind", "pt"], paint: { "circle-radius": 6, "circle-color": "#fff", "circle-stroke-width": 2.5, "circle-stroke-color": "#d97706" } });
        mapRef.current = map; setReady(true);
      });
      map.on("click", (e: { lngLat: { lng: number; lat: number } }) => {
        const p = placementRef.current;
        if (!p) return;
        const pt: LngLat = [e.lngLat.lng, e.lngLat.lat];
        setPts(prev => (p === "punkt" ? [pt] : [...prev, pt]));
      });
    })();
    return () => { cancelled = true; if (map) map.remove(); mapRef.current = null; setReady(false); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, show]);

  // Tegn det aktuelle
  useEffect(() => {
    if (!ready || !mapRef.current) return;
    const features: unknown[] = pts.map(p => ({ type: "Feature", properties: { kind: "pt" }, geometry: { type: "Point", coordinates: p } }));
    if (placement === "række" && pts.length >= 2) features.push({ type: "Feature", properties: { kind: "line" }, geometry: { type: "LineString", coordinates: pts } });
    if (placement === "område" && pts.length >= 2) features.push({ type: "Feature", properties: { kind: pts.length >= 3 ? "area" : "line" }, geometry: pts.length >= 3 ? { type: "Polygon", coordinates: [[...pts, pts[0]]] } : { type: "LineString", coordinates: pts } });
    if (placement === "punkt" && pts[0] && crown > 0) features.push({ type: "Feature", properties: { kind: "crown" }, geometry: { type: "Polygon", coordinates: [circleRing(pts[0], crown / 2)] } });
    mapRef.current.getSource("draw")?.setData({ type: "FeatureCollection", features });
  }, [ready, pts, placement, crown]);

  function choose(p: Placement | null) {
    if (p === placement) return;
    setPlacement(p); setPts([]);
  }
  const num = (v: string, set: (n: number) => void) => { setEdited(true); const n = Number(v.replace(",", ".")); if (n > 0) set(n); };
  const pill = (on: boolean) => ({ background: on ? "rgba(251,191,36,0.2)" : "var(--surface-raised)", color: on ? "#fbbf24" : "var(--text-muted)" });
  const hint = placement === "punkt" ? "Tryk på kortet, hvor planten står. Tryk et andet sted for at flytte den."
    : placement === "række" ? "Tryk på kortet for hvert punkt langs rækken eller hækken, fra den ene ende til den anden."
    : placement === "område" ? "Tryk på kortet for hvert hjørne af området. Mindst tre punkter."
    : "Vælg en måde at placere planten på kortet, eller lad den stå uden placering.";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {(["punkt", "række", "område"] as Placement[]).map(p => (
          <button key={p} type="button" onClick={() => choose(p)} className="flex-1 min-w-[28%] py-2 rounded-lg text-xs" style={pill(placement === p)}>{PLACEMENT_LABEL[p]}</button>
        ))}
        <button type="button" onClick={() => choose(null)} className="flex-1 min-w-[28%] py-2 rounded-lg text-xs" style={pill(placement === null)}>Ikke på kortet</button>
      </div>
      <p className="text-[11px] text-earth-400">{hint}</p>
      {show && (
        <div className="relative">
          <div ref={box} className="w-full rounded-xl overflow-hidden" style={{ height: 340, background: "#111" }} />
          {!ready && <p className="absolute inset-0 flex items-center justify-center text-[11px] text-earth-500">Kortet indlæses...</p>}
        </div>
      )}
      {placement && (
        <>
          <div className="flex gap-1.5">
            <button type="button" disabled={pts.length === 0} onClick={() => setPts(p => p.slice(0, -1))} className="flex-1 py-2 rounded-lg text-xs disabled:opacity-40" style={pill(false)}>Fortryd punkt</button>
            <button type="button" disabled={pts.length === 0} onClick={() => setPts([])} className="flex-1 py-2 rounded-lg text-xs disabled:opacity-40" style={pill(false)}>Ryd</button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {placement === "punkt" && (
              <div className="col-span-2">
                <label className="label text-[10px]">Bredde af krone eller busk (m)</label>
                <input type="number" step="0.5" min="0" inputMode="decimal" className="input w-full text-sm mt-1" value={crown} onChange={e => num(e.target.value, setCrown)} />
              </div>
            )}
            {placement !== "punkt" && (
              <div>
                <label className="label text-[10px]">{placement === "række" ? "Afstand mellem planter (m)" : "Afstand i rækken (m)"}</label>
                <input type="number" step="0.1" min="0.1" inputMode="decimal" className="input w-full text-sm mt-1" value={spacing} onChange={e => num(e.target.value, setSpacing)} />
              </div>
            )}
            {placement === "område" && (
              <div>
                <label className="label text-[10px]">Afstand mellem rækker (m)</label>
                <input type="number" step="0.1" min="0.1" inputMode="decimal" className="input w-full text-sm mt-1" value={rowSpacing} onChange={e => num(e.target.value, setRowSpacing)} />
              </div>
            )}
          </div>
          {geometry && (
            <p className="text-[11px] text-earth-300">
              {geometry.type === "LineString" && `Længde ca. ${fmt(lineLengthM(geometry.coordinates))} m. `}
              {geometry.type === "Polygon" && `Areal ca. ${fmt(ringAreaM2(geometry.coordinates[0]))} m². `}
              {quantity !== null && `Ca. ${quantity} ${quantity === 1 ? "plante" : "planter"}. `}
              {fields.length > 0 && (() => { const id = fieldIdFor(geometry, fields); return id ? `Ligger på ${fields.find(f => f.id === id)?.name}.` : "Ligger uden for de tegnede marker."; })()}
            </p>
          )}
        </>
      )}
    </div>
  );
}
