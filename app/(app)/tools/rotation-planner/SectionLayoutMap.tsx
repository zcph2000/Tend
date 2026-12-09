"use client";

import { useEffect, useRef, useState } from "react";
import { ringCentroid, sectionAreaM2, type LPolygon, type LSection, type Ring } from "@/lib/sectionLayout";

type Props = {
  token: string;
  field: Ring;
  beds: Ring[];                 // bede på kortet (kan ikke bruges)
  zones: Ring[];                // områder brugeren har markeret som uegnede
  sections: LSection[];
  loadKey: number;              // tæl op for at få kortet til at tegne sektioner og områder forfra
  namePrefix: string;
  onSections: (s: LSection[]) => void;
  onZones: (z: Ring[]) => void;
};

const notZone = ["!=", "user_zone", "1"], isZone = ["==", "user_zone", "1"];
const STYLES = [
  { id: "sec-fill-active", type: "fill", filter: ["all", ["==", "active", "true"], ["==", "$type", "Polygon"], notZone], paint: { "fill-color": "#fbbf24", "fill-opacity": 0.45 } },
  { id: "sec-fill-inactive", type: "fill", filter: ["all", ["==", "active", "false"], ["==", "$type", "Polygon"], notZone], paint: { "fill-color": "#a3e635", "fill-opacity": 0.28 } },
  { id: "sec-stroke-active", type: "line", filter: ["all", ["==", "active", "true"], ["==", "$type", "Polygon"], notZone], paint: { "line-color": "#fbbf24", "line-width": 2.5 } },
  { id: "sec-stroke-inactive", type: "line", filter: ["all", ["==", "active", "false"], ["==", "$type", "Polygon"], notZone], paint: { "line-color": "#d9f99d", "line-width": 1.5 } },
  { id: "zone-fill-active", type: "fill", filter: ["all", ["==", "active", "true"], ["==", "$type", "Polygon"], isZone], paint: { "fill-color": "#f87171", "fill-opacity": 0.55 } },
  { id: "zone-fill-inactive", type: "fill", filter: ["all", ["==", "active", "false"], ["==", "$type", "Polygon"], isZone], paint: { "fill-color": "#ef4444", "fill-opacity": 0.4 } },
  { id: "zone-stroke", type: "line", filter: ["all", ["==", "$type", "Polygon"], isZone], paint: { "line-color": "#fecaca", "line-width": 2, "line-dasharray": [2, 2] } },
  { id: "sec-vertex", type: "circle", filter: ["all", ["==", "$type", "Point"], ["==", "meta", "vertex"]], paint: { "circle-radius": 7, "circle-color": "#fff", "circle-stroke-width": 2, "circle-stroke-color": "#d97706" } },
  { id: "sec-midpoint", type: "circle", filter: ["all", ["==", "$type", "Point"], ["==", "meta", "midpoint"]], paint: { "circle-radius": 5, "circle-color": "#d97706" } },
];

type Kind = "section" | "zone";
type Feat = { id: string; properties: { secId?: string; zone?: string }; geometry: { type: string; coordinates: number[][][] } };

export default function SectionLayoutMap({ token, field, beds, zones, sections, loadKey, namePrefix, onSections, onZones }: Props) {
  const box = useRef<HTMLDivElement>(null);
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const mapRef = useRef<any>(null);
  const drawRef = useRef<any>(null);
  /* eslint-enable @typescript-eslint/no-explicit-any */
  const kindRef = useRef<Kind | null>(null);
  const ptsRef = useRef<[number, number][]>([]);
  const cb = useRef({ onSections, onZones, sections, zones, namePrefix });
  cb.current = { onSections, onZones, sections, zones, namePrefix };
  const [ready, setReady] = useState(false);
  const [kind, setKind] = useState<Kind | null>(null);
  const [npts, setNpts] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);

  function showDrawing() {
    const m = mapRef.current;
    if (!m) return;
    const pts = ptsRef.current;
    const features: unknown[] = pts.map(p => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } }));
    if (pts.length >= 2) features.push({ type: "Feature", properties: {}, geometry: { type: pts.length >= 3 ? "Polygon" : "LineString", coordinates: pts.length >= 3 ? [[...pts, pts[0]]] : pts } });
    m.getSource("drawing")?.setData({ type: "FeatureCollection", features });
    setNpts(pts.length);
  }

  function emit() {
    const draw = drawRef.current;
    if (!draw) return;
    const groups = new Map<string, LSection>();
    const known = new Map(cb.current.sections.map(s => [s.id, s]));
    const zs: Ring[] = [];
    let n = 0;
    for (const f of draw.getAll().features as Feat[]) {
      if (f.geometry.type !== "Polygon") continue;
      if (f.properties?.zone === "1") { zs.push(f.geometry.coordinates[0] as Ring); continue; }
      const id = f.properties?.secId ?? `N${Date.now().toString(36)}${n++}`;
      const g = groups.get(id);
      const poly = f.geometry.coordinates as LPolygon;
      if (g) g.pieces.push(poly); else groups.set(id, { id, name: known.get(id)?.name ?? "", pieces: [poly], areaM2: 0 });
    }
    cb.current.onSections([...groups.values()].map((s, i) => ({ ...s, name: s.name || `${cb.current.namePrefix} ${i + 1}`, areaM2: sectionAreaM2(s.pieces) })));
    if (JSON.stringify(zs) !== JSON.stringify(cb.current.zones)) cb.current.onZones(zs);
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
      map = new mapboxgl.Map({ container: box.current, style: "mapbox://styles/mapbox/satellite-streets-v12", center: ringCentroid(field), zoom: 17 });
      // "static" findes ikke i Draw som standard: en tilstand, hvor intet kan vælges eller flyttes, mens man sætter punkter
      const StaticMode = { onSetup() { return {}; }, toDisplayFeatures(_s: unknown, geojson: unknown, display: (g: unknown) => void) { display(geojson); } };
      const draw = new MapboxDraw({ displayControlsDefault: false, controls: {}, defaultMode: "simple_select", styles: STYLES as never, modes: { ...MapboxDraw.modes, static: StaticMode } as never });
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
        map.addSource("labels", { type: "geojson", data: empty });
        map.addLayer({ id: "labels", type: "symbol", source: "labels", layout: { "text-field": ["get", "label"], "text-size": 12 }, paint: { "text-color": "#fff", "text-halo-color": "#000", "text-halo-width": 1.5 } });
        map.addSource("drawing", { type: "geojson", data: empty });
        map.addLayer({ id: "drawing-fill", type: "fill", source: "drawing", filter: ["==", "$type", "Polygon"], paint: { "fill-color": "#fbbf24", "fill-opacity": 0.3 } });
        map.addLayer({ id: "drawing-line", type: "line", source: "drawing", filter: ["!=", "$type", "Point"], paint: { "line-color": "#fbbf24", "line-width": 2.5 } });
        map.addLayer({ id: "drawing-pts", type: "circle", source: "drawing", filter: ["==", "$type", "Point"], paint: { "circle-radius": 6, "circle-color": "#fff", "circle-stroke-width": 2, "circle-stroke-color": "#d97706" } });
        mapRef.current = map; drawRef.current = draw;
        setReady(true);
      });
      // Egne punkter: kun et rent klik sætter et punkt, så kortet kan flyttes og zoomes frit imellem
      map.on("click", (e: { lngLat: { lng: number; lat: number } }) => {
        if (!kindRef.current) return;
        ptsRef.current = [...ptsRef.current, [e.lngLat.lng, e.lngLat.lat]];
        showDrawing();
      });
      map.on("draw.update", emit);
      map.on("draw.delete", () => { setSelected(null); emit(); });
      map.on("draw.selectionchange", (e: { features: { id: string }[] }) => setSelected(e.features[0]?.id ?? null));
    })();
    return () => { cancelled = true; if (map) map.remove(); mapRef.current = null; drawRef.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Bede
  useEffect(() => {
    if (!ready) return;
    mapRef.current.getSource("beds")?.setData({ type: "FeatureCollection", features: beds.map(r => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [r] } })) });
  }, [ready, beds]);

  // Tegn sektioner og uegnede områder forfra, når forældren beder om det
  useEffect(() => {
    if (!ready) return;
    const draw = drawRef.current;
    draw.deleteAll();
    for (const s of cb.current.sections) {
      s.pieces.forEach((poly, i) => draw.add({ type: "Feature", id: `${s.id}~${i}`, properties: { secId: s.id }, geometry: { type: "Polygon", coordinates: poly } }));
    }
    cb.current.zones.forEach((r, i) => draw.add({ type: "Feature", id: `Z${i}`, properties: { zone: "1" }, geometry: { type: "Polygon", coordinates: [r] } }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, loadKey]);

  // Numre på sektionerne
  useEffect(() => {
    if (!ready) return;
    mapRef.current.getSource("labels")?.setData({
      type: "FeatureCollection",
      features: sections.map((s, i) => {
        const big = [...s.pieces].sort((a, b) => b[0].length - a[0].length)[0][0];
        return { type: "Feature", properties: { label: String(i + 1) }, geometry: { type: "Point", coordinates: ringCentroid(big) } };
      }),
    });
  }, [ready, sections]);

  function start(k: Kind) {
    kindRef.current = k; ptsRef.current = []; setKind(k); showDrawing();
    try { drawRef.current?.changeMode("static"); } catch { /* tegningen virker også uden */ }   // så et klik ikke vælger noget andet
  }
  function stop() {
    kindRef.current = null; ptsRef.current = []; setKind(null); showDrawing();
    try { drawRef.current?.changeMode("simple_select"); } catch { /* ignorér */ }
  }
  function finish() {
    const pts = ptsRef.current, k = kindRef.current;
    if (!k || pts.length < 3) return;
    const ring = [...pts, pts[0]];
    const stamp = Date.now().toString(36);
    if (k === "zone") drawRef.current.add({ type: "Feature", id: `Z${stamp}`, properties: { zone: "1" }, geometry: { type: "Polygon", coordinates: [ring] } });
    else drawRef.current.add({ type: "Feature", id: `N${stamp}~0`, properties: { secId: `N${stamp}` }, geometry: { type: "Polygon", coordinates: [ring] } });
    stop();
    emit();
  }
  function undo() { ptsRef.current = ptsRef.current.slice(0, -1); showDrawing(); }
  function editCorners() { if (selected) drawRef.current?.changeMode("direct_select", { featureId: selected }); }
  function removeSelected() { drawRef.current?.trash(); }

  const btn = "flex-1 min-w-[30%] py-2.5 rounded-lg text-xs";
  const on = { background: "rgba(251,191,36,0.2)", color: "#fbbf24" }, off = { background: "var(--surface-raised)", color: "var(--text-muted)" };
  const dim = { ...off, opacity: 0.5 };
  return (
    <div className="space-y-2">
      <div ref={box} className="w-full rounded-xl overflow-hidden" style={{ height: 360, background: "#111" }} />
      {!ready && <p className="text-[11px] text-earth-500 text-center">Kortet indlæses...</p>}
      {kind ? (
        <div className="space-y-2">
          <p className="text-[11px] text-earth-300">
            {kind === "zone" ? "Tegn rundt om området, hvor der fx står vand." : "Tegn sektionens kant."} Tryk på kortet for hvert hjørne. Du kan flytte og zoome kortet imellem. {npts} {npts === 1 ? "punkt" : "punkter"} sat.
          </p>
          <div className="flex gap-1.5">
            <button type="button" className={btn} style={npts >= 3 ? on : dim} disabled={npts < 3} onClick={finish}>Færdig</button>
            <button type="button" className={btn} style={npts > 0 ? off : dim} disabled={npts === 0} onClick={undo}>Fortryd punkt</button>
            <button type="button" className={btn} style={off} onClick={stop}>Annullér</button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={btn} style={off} onClick={() => start("section")}>Tegn ny sektion</button>
            <button type="button" className={btn} style={selected ? on : dim} disabled={!selected} onClick={editCorners}>Ret hjørner</button>
            <button type="button" className={btn} style={selected ? on : dim} disabled={!selected} onClick={removeSelected}>Slet valgt</button>
            <button type="button" className={btn} style={{ background: "rgba(239,68,68,0.15)", color: "#fca5a5" }} onClick={() => start("zone")}>Markér uegnet område</button>
          </div>
          <p className="text-[10px] text-earth-500">Tryk på en sektion eller et rødt område for at vælge det. Tryk så på Ret hjørner for at trække i hjørnerne.</p>
        </>
      )}
    </div>
  );
}
