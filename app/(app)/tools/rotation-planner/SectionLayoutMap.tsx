"use client";

import { useEffect, useRef, useState } from "react";
import { ringCentroid, sectionAreaM2, type LSection, type Ring } from "@/lib/sectionLayout";

type Props = {
  token: string;
  field: Ring;
  beds: Ring[];                 // bede på kortet (kan ikke bruges)
  zones: Ring[];                // områder brugeren har markeret som uegnede
  sections: LSection[];
  loadKey: number;              // tæl op for at få kortet til at tegne sektionerne forfra
  namePrefix: string;
  onSections: (s: LSection[]) => void;
  onAddZone: (r: Ring) => void;
};

const STYLES = [
  { id: "sec-fill-active", type: "fill", filter: ["all", ["==", "active", "true"], ["==", "$type", "Polygon"]], paint: { "fill-color": "#fbbf24", "fill-opacity": 0.45 } },
  { id: "sec-fill-inactive", type: "fill", filter: ["all", ["==", "active", "false"], ["==", "$type", "Polygon"]], paint: { "fill-color": "#a3e635", "fill-opacity": 0.28 } },
  { id: "sec-stroke-active", type: "line", filter: ["all", ["==", "active", "true"], ["==", "$type", "Polygon"]], paint: { "line-color": "#fbbf24", "line-width": 2.5 } },
  { id: "sec-stroke-inactive", type: "line", filter: ["all", ["==", "active", "false"], ["==", "$type", "Polygon"]], paint: { "line-color": "#d9f99d", "line-width": 1.5 } },
  { id: "sec-vertex", type: "circle", filter: ["all", ["==", "$type", "Point"], ["==", "meta", "vertex"]], paint: { "circle-radius": 6, "circle-color": "#fff", "circle-stroke-width": 2, "circle-stroke-color": "#d97706" } },
  { id: "sec-midpoint", type: "circle", filter: ["all", ["==", "$type", "Point"], ["==", "meta", "midpoint"]], paint: { "circle-radius": 4, "circle-color": "#d97706" } },
];

export default function SectionLayoutMap({ token, field, beds, zones, sections, loadKey, namePrefix, onSections, onAddZone }: Props) {
  const box = useRef<HTMLDivElement>(null);
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const mapRef = useRef<any>(null);
  const drawRef = useRef<any>(null);
  /* eslint-enable @typescript-eslint/no-explicit-any */
  const modeRef = useRef<"select" | "zone" | "new">("select");
  const cb = useRef({ onSections, onAddZone, sections, namePrefix });
  cb.current = { onSections, onAddZone, sections, namePrefix };
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<"select" | "zone" | "new">("select");
  const [selected, setSelected] = useState<string | null>(null);

  const setM = (m: "select" | "zone" | "new") => { modeRef.current = m; setMode(m); };

  function emit() {
    const draw = drawRef.current;
    if (!draw) return;
    const groups = new Map<string, LSection>();
    const known = new Map(cb.current.sections.map(s => [s.id, s]));
    let n = 0;
    for (const f of draw.getAll().features as { id: string; properties: { secId?: string; name?: string }; geometry: { type: string; coordinates: number[][][] } }[]) {
      if (f.geometry.type !== "Polygon") continue;
      const ring = f.geometry.coordinates[0] as Ring;
      let id = f.properties?.secId;
      if (!id) { id = `N${Date.now().toString(36)}${n++}`; }
      const g = groups.get(id);
      if (g) g.pieces.push(ring);
      else groups.set(id, { id, name: known.get(id)?.name ?? "", pieces: [ring], areaM2: 0 });
    }
    const list = [...groups.values()].map((s, i) => ({ ...s, name: s.name || `${cb.current.namePrefix} ${i + 1}`, areaM2: sectionAreaM2(s.pieces) }));
    cb.current.onSections(list);
  }

  // Opret kortet
  useEffect(() => {
    let map: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    let cancelled = false;
    (async () => {
      const mapboxgl = (await import("mapbox-gl")).default;
      const MapboxDraw = (await import("@mapbox/mapbox-gl-draw")).default;
      if (cancelled || !box.current) return;
      mapboxgl.accessToken = token;
      const c = ringCentroid(field);
      map = new mapboxgl.Map({ container: box.current, style: "mapbox://styles/mapbox/satellite-streets-v12", center: c, zoom: 17 });
      const draw = new MapboxDraw({ displayControlsDefault: false, controls: {}, defaultMode: "simple_select", styles: STYLES as never });
      map.addControl(draw);
      map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), "top-right");
      map.on("load", () => {
        const lngs = field.map(p => p[0]), lats = field.map(p => p[1]);
        map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 30, animate: false, maxZoom: 20 });
        const empty = { type: "FeatureCollection", features: [] };
        map.addSource("field", { type: "geojson", data: { type: "Feature", geometry: { type: "Polygon", coordinates: [field] }, properties: {} } });
        map.addLayer({ id: "field-line", type: "line", source: "field", paint: { "line-color": "#ffffff", "line-width": 2, "line-dasharray": [3, 2] } });
        map.addSource("beds", { type: "geojson", data: empty });
        map.addLayer({ id: "beds-fill", type: "fill", source: "beds", paint: { "fill-color": "#94a3b8", "fill-opacity": 0.55 } });
        map.addLayer({ id: "beds-line", type: "line", source: "beds", paint: { "line-color": "#cbd5e1", "line-width": 1 } });
        map.addSource("zones", { type: "geojson", data: empty });
        map.addLayer({ id: "zones-fill", type: "fill", source: "zones", paint: { "fill-color": "#ef4444", "fill-opacity": 0.4 } });
        map.addLayer({ id: "zones-line", type: "line", source: "zones", paint: { "line-color": "#fecaca", "line-width": 1.5, "line-dasharray": [2, 2] } });
        map.addSource("labels", { type: "geojson", data: empty });
        map.addLayer({ id: "labels", type: "symbol", source: "labels", layout: { "text-field": ["get", "label"], "text-size": 12, "text-allow-overlap": false }, paint: { "text-color": "#fff", "text-halo-color": "#000", "text-halo-width": 1.5 } });
        mapRef.current = map; drawRef.current = draw;
        setReady(true);
      });
      map.on("draw.create", (e: { features: { id: string; geometry: { coordinates: number[][][] } }[] }) => {
        if (modeRef.current === "zone") {
          const f = e.features[0];
          draw.delete(f.id);
          cb.current.onAddZone(f.geometry.coordinates[0] as Ring);
          setM("select");
          return;
        }
        setM("select");
        emit();
      });
      map.on("draw.update", emit);
      map.on("draw.delete", () => { setSelected(null); emit(); });
      map.on("draw.selectionchange", (e: { features: { id: string }[] }) => setSelected(e.features[0]?.id ?? null));
    })();
    return () => { cancelled = true; if (map) map.remove(); mapRef.current = null; drawRef.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Bede og uegnede områder
  useEffect(() => {
    if (!ready) return;
    const m = mapRef.current;
    const fc = (rings: Ring[]) => ({ type: "FeatureCollection", features: rings.map(r => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [r] } })) });
    m.getSource("beds")?.setData(fc(beds));
    m.getSource("zones")?.setData(fc(zones));
  }, [ready, beds, zones]);

  // Tegn sektionerne forfra, når forældren beder om det
  useEffect(() => {
    if (!ready) return;
    const draw = drawRef.current;
    draw.deleteAll();
    for (const s of cb.current.sections) {
      s.pieces.forEach((r, i) => draw.add({ type: "Feature", id: `${s.id}~${i}`, properties: { secId: s.id }, geometry: { type: "Polygon", coordinates: [r] } }));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, loadKey]);

  // Numre på sektionerne
  useEffect(() => {
    if (!ready) return;
    mapRef.current.getSource("labels")?.setData({
      type: "FeatureCollection",
      features: sections.map((s, i) => {
        const big = [...s.pieces].sort((a, b) => b.length - a.length)[0];
        return { type: "Feature", properties: { label: String(i + 1) }, geometry: { type: "Point", coordinates: ringCentroid(big) } };
      }),
    });
  }, [ready, sections]);

  function startZone() { drawRef.current?.changeMode("draw_polygon"); setM("zone"); }
  function startNew() { drawRef.current?.changeMode("draw_polygon"); setM("new"); }
  function editCorners() { if (selected) drawRef.current?.changeMode("direct_select", { featureId: selected }); }
  function removeSelected() { drawRef.current?.trash(); }

  const btn = "flex-1 min-w-[30%] py-2 rounded-lg text-xs";
  const on = { background: "rgba(251,191,36,0.2)", color: "#fbbf24" }, off = { background: "var(--surface-raised)", color: "var(--text-muted)" };
  return (
    <div className="space-y-2">
      <div ref={box} className="w-full rounded-xl overflow-hidden" style={{ height: 320, background: "#111" }} />
      {!ready && <p className="text-[11px] text-earth-500 text-center">Kortet indlæses...</p>}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={btn} style={mode === "new" ? on : off} onClick={startNew}>Tegn ny sektion</button>
        <button type="button" className={btn} style={selected ? on : { ...off, opacity: 0.5 }} disabled={!selected} onClick={editCorners}>Ret hjørner</button>
        <button type="button" className={btn} style={selected ? on : { ...off, opacity: 0.5 }} disabled={!selected} onClick={removeSelected}>Slet valgt</button>
        <button type="button" className={btn} style={mode === "zone" ? { background: "rgba(239,68,68,0.25)", color: "#fca5a5" } : off} onClick={startZone}>Markér uegnet område</button>
      </div>
      {mode === "new" && <p className="text-[11px] text-earth-400">Tryk punkter langs sektionens kant. Tryk på det første punkt igen for at afslutte.</p>}
      {mode === "zone" && <p className="text-[11px] text-earth-400">Tegn rundt om området (fx der hvor der står vand). Planen bruger det ikke.</p>}
    </div>
  );
}
