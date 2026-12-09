/** Geometri og regler til flerårige planter på kortet (træer, buske, rækker, områder). Ren kode. */
import { polygonAreaM2 } from "@/lib/sectionLayout";

export type LngLat = [number, number];
export type Placement = "punkt" | "række" | "område";
export type PlantGeometry =
  | { type: "Point"; coordinates: LngLat }
  | { type: "LineString"; coordinates: LngLat[] }
  | { type: "Polygon"; coordinates: LngLat[][] };

export const PLANT_TYPE_COLOR: Record<string, string> = {
  træ: "#4ade80", busk: "#f472b6", bærplante: "#fb7185", slyngplante: "#c084fc", staude: "#facc15", andet: "#94a3b8",
};
export const PLANT_TYPE_LABEL: Record<string, string> = {
  træ: "Træ", busk: "Busk", bærplante: "Bærplante", slyngplante: "Slyngplante", staude: "Flerårig urt/grønt", andet: "Andet",
};
export const PLACEMENT_LABEL: Record<Placement, string> = { punkt: "Enkeltplante", række: "Række / hæk", område: "Område" };

/** Typiske afstande (m) som udgangspunkt: i rækken, mellem rækker, krone/bredde. Alle kan rettes. */
export const DEFAULT_SPACING: Record<string, { spacing: number; row: number; crown: number }> = {
  træ: { spacing: 5, row: 5, crown: 4 },
  busk: { spacing: 1.5, row: 2, crown: 1.5 },
  bærplante: { spacing: 0.6, row: 1.2, crown: 0.6 },
  slyngplante: { spacing: 2, row: 2.5, crown: 2 },
  staude: { spacing: 0.5, row: 0.8, crown: 0.6 },
  andet: { spacing: 2, row: 2, crown: 2 },
};

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1]), dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const lineLengthM = (pts: LngLat[]): number => pts.slice(1).reduce((t, p, i) => t + distanceM(pts[i], p), 0);
export const ringAreaM2 = (ring: LngLat[]): number => {
  const closed = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring : [...ring, ring[0]];
  return Math.abs(polygonAreaM2([closed]));
};

export function pointInRing(p: LngLat, ring: LngLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Et punkt, der repræsenterer geometrien (til at finde marken og til etiketter) */
export function representativePoint(g: PlantGeometry): LngLat {
  if (g.type === "Point") return g.coordinates;
  const pts = g.type === "LineString" ? g.coordinates : g.coordinates[0];
  const r = g.type === "Polygon" && pts.length > 1 ? pts.slice(0, -1) : pts;
  return [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
}

/** Antal planter ud fra form og afstande */
export function countFor(g: PlantGeometry | null, spacing: number, rowSpacing: number): number | null {
  if (!g) return null;
  if (g.type === "Point") return 1;
  if (g.type === "LineString") return spacing > 0 ? Math.floor(lineLengthM(g.coordinates) / spacing + 1e-3) + 1 : null;
  return spacing > 0 && rowSpacing > 0 ? Math.max(1, Math.floor(ringAreaM2(g.coordinates[0]) / (spacing * rowSpacing) + 1e-3)) : null;
}

export function geometryFromPoints(placement: Placement, pts: LngLat[]): PlantGeometry | null {
  if (placement === "punkt") return pts.length > 0 ? { type: "Point", coordinates: pts[pts.length - 1] } : null;
  if (placement === "række") return pts.length >= 2 ? { type: "LineString", coordinates: pts } : null;
  return pts.length >= 3 ? { type: "Polygon", coordinates: [[...pts, pts[0]]] } : null;
}
export function pointsFromGeometry(g: PlantGeometry | null): LngLat[] {
  if (!g) return [];
  if (g.type === "Point") return [g.coordinates];
  if (g.type === "LineString") return g.coordinates;
  return g.coordinates[0].slice(0, -1);
}

/** Cirkel (som ring) med en radius i meter, til at vise kronen i skala */
export function circleRing(c: LngLat, radiusM: number, n = 28): LngLat[] {
  const dLat = (radiusM / R) * (180 / Math.PI), dLng = dLat / Math.cos(rad(c[1]));
  const out: LngLat[] = [];
  for (let i = 0; i <= n; i++) { const a = (i / n) * 2 * Math.PI; out.push([c[0] + dLng * Math.cos(a), c[1] + dLat * Math.sin(a)]); }
  return out;
}

/** Hvilken mark ligger geometrien på? (efter et repræsentativt punkt) */
export function fieldIdFor(g: PlantGeometry, fields: { id: string; ring: LngLat[] | null }[]): string | null {
  const p = representativePoint(g);
  return fields.find(f => f.ring && pointInRing(p, f.ring))?.id ?? null;
}

export type PlacedPlant = {
  id: string; name: string; plant_type: string | null; quantity: number | null;
  placement: Placement | null; geojson: PlantGeometry | null; crown_m: number | null;
};

/** GeoJSON til kortet: figurerne, kroner i skala og etiketter */
export function plantFeatures(plants: PlacedPlant[]) {
  const shapes: unknown[] = [], crowns: unknown[] = [], labels: unknown[] = [];
  for (const p of plants) {
    if (!p.geojson) continue;
    const color = PLANT_TYPE_COLOR[p.plant_type ?? "andet"] ?? PLANT_TYPE_COLOR.andet;
    const props = { id: p.id, name: p.name, color, qty: p.quantity ?? 1 };
    shapes.push({ type: "Feature", properties: props, geometry: p.geojson });
    if (p.geojson.type === "Point" && p.crown_m && p.crown_m > 0) crowns.push({ type: "Feature", properties: props, geometry: { type: "Polygon", coordinates: [circleRing(p.geojson.coordinates, p.crown_m / 2)] } });
    labels.push({ type: "Feature", properties: { ...props, label: (p.quantity ?? 1) > 1 ? `${p.name} (${p.quantity})` : p.name }, geometry: { type: "Point", coordinates: representativePoint(p.geojson) } });
  }
  const fc = (features: unknown[]) => ({ type: "FeatureCollection", features });
  return { shapes: fc(shapes), crowns: fc(crowns), labels: fc(labels) };
}

/** Tilføj lagene for planter på et mapbox-kort. Kaldes når kortet er indlæst; returnerer en funktion der opdaterer data. */
export function addPlantLayers(map: any, plants: PlacedPlant[], onClick?: (id: string) => void) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const f = plantFeatures(plants);
  map.addSource("plants", { type: "geojson", data: f.shapes });
  map.addSource("plant-crowns", { type: "geojson", data: f.crowns });
  map.addSource("plant-labels", { type: "geojson", data: f.labels });
  map.addLayer({ id: "plant-crowns-fill", type: "fill", source: "plant-crowns", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.28 } });
  map.addLayer({ id: "plants-fill", type: "fill", source: "plants", filter: ["==", "$type", "Polygon"], paint: { "fill-color": ["get", "color"], "fill-opacity": 0.35 } });
  map.addLayer({ id: "plants-line", type: "line", source: "plants", filter: ["!=", "$type", "Point"], paint: { "line-color": ["get", "color"], "line-width": 3 } });
  map.addLayer({ id: "plants-pts", type: "circle", source: "plants", filter: ["==", "$type", "Point"], paint: { "circle-radius": 6, "circle-color": ["get", "color"], "circle-stroke-width": 1.5, "circle-stroke-color": "#111" } });
  map.addLayer({ id: "plants-labels", type: "symbol", source: "plant-labels", minzoom: 17, layout: { "text-field": ["get", "label"], "text-size": 11, "text-offset": [0, 1.1], "text-anchor": "top" }, paint: { "text-color": "#fff", "text-halo-color": "#000", "text-halo-width": 1.5 } });
  if (onClick) {
    for (const l of ["plants-fill", "plants-line", "plants-pts", "plant-crowns-fill"]) {
      map.on("click", l, (e: { features?: { properties?: { id?: string } }[] }) => { const id = e.features?.[0]?.properties?.id; if (id) onClick(id); });
      map.on("mouseenter", l, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", l, () => { map.getCanvas().style.cursor = ""; });
    }
  }
  return (next: PlacedPlant[]) => {
    const g = plantFeatures(next);
    map.getSource("plants")?.setData(g.shapes); map.getSource("plant-crowns")?.setData(g.crowns); map.getSource("plant-labels")?.setData(g.labels);
  };
}
