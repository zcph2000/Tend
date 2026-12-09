/**
 * Træer, buske og rækker på marken som forhindringer for rotationsplanen: de trækkes fra markens brugbare areal
 * (som bede), og unge planter, som dyrene kan æde, flages. Ren kode.
 */
import polygonClipping from "polygon-clipping";
import { circleRing, pointInRing, representativePoint, type LngLat, type PlantGeometry } from "@/lib/orchardGeometry";

export type PlantRow = {
  id: string; name: string; plant_type: string | null; quantity: number | null; planted_year: number | null; status: string | null;
  geojson: PlantGeometry | null; spacing_m: number | null; crown_m: number | null; field_id: string | null;
};
export type FieldPlant = { id: string; name: string; plantType: string; quantity: number; young: boolean; ring: LngLat[] };

const R = 6371008.8;

/** Ung = plantet inden for de seneste tre år, eller uden årstal og endnu ikke i produktion. Dyr æder bark og skud på unge planter. */
export function isYoung(p: { planted_year: number | null; status: string | null }, nowYear: number): boolean {
  if (p.planted_year) return nowYear - p.planted_year <= 3;
  return p.status === "planlagt" || p.status === "etableret";
}

/** Zone, planten optager (som lukket ring): kronen for et punkt, et bånd langs en række, selve området for en flade */
export function obstacleRing(p: Pick<PlantRow, "geojson" | "spacing_m" | "crown_m">): LngLat[] | null {
  const g = p.geojson;
  if (!g) return null;
  if (g.type === "Point") return circleRing(g.coordinates, Math.max(0.5, (p.crown_m ?? 1.5) / 2), 16);
  if (g.type === "Polygon") return g.coordinates[0]?.length >= 4 ? g.coordinates[0] : null;
  return lineBand(g.coordinates, Math.min(2, Math.max(0.75, (p.spacing_m ?? 1.5) / 2)));
}

/** Bånd med en halv bredde (m) langs en linje: foreningen af ét rektangel pr. stykke */
export function lineBand(pts: LngLat[], halfM: number): LngLat[] | null {
  if (pts.length < 2) return null;
  const lat0 = pts[0][1], cos = Math.cos((lat0 * Math.PI) / 180);
  const toM = (p: LngLat): [number, number] => [((p[0] - pts[0][0]) * Math.PI / 180) * R * cos, ((p[1] - lat0) * Math.PI / 180) * R];
  const toLL = (m: [number, number]): LngLat => [pts[0][0] + (m[0] / (R * cos)) * 180 / Math.PI, lat0 + (m[1] / R) * 180 / Math.PI];
  const rects: [number, number][][][] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = toM(pts[i - 1]), b = toM(pts[i]);
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    if (len < 0.01) continue;
    const nx = (-dy / len) * halfM, ny = (dx / len) * halfM, ex = (dx / len) * halfM, ey = (dy / len) * halfM; // forlæng en smule i enderne
    rects.push([[[a[0] - ex + nx, a[1] - ey + ny], [b[0] + ex + nx, b[1] + ey + ny], [b[0] + ex - nx, b[1] + ey - ny], [a[0] - ex - nx, a[1] - ey - ny], [a[0] - ex + nx, a[1] - ey + ny]]]);
  }
  if (rects.length === 0) return null;
  try {
    const u = polygonClipping.union(rects[0] as never, ...(rects.slice(1) as never[])) as unknown as [number, number][][][];
    const area = (r: [number, number][]) => Math.abs(r.reduce((s, p, i) => s + (r[(i + 1) % r.length][0] - p[0]) * (r[(i + 1) % r.length][1] + p[1]), 0)) / 2;
    const best = u.map(poly => poly[0]).sort((x, y) => area(y) - area(x))[0];
    return best ? best.map(toLL) : null;
  } catch { return null; }
}

/** Planter placeret på en af markerne med omrids: hver får sin zone, og antal/unge kan tælles pr. mark */
export function plantsByField(plants: PlantRow[], fields: { id: string; ring: LngLat[] | null }[], nowYear: number): Record<string, FieldPlant[]> {
  const out: Record<string, FieldPlant[]> = {};
  for (const p of plants) {
    if (!p.geojson) continue;
    const ring = obstacleRing(p);
    if (!ring) continue;
    const rp = representativePoint(p.geojson);
    const f = fields.find(x => x.id === p.field_id && x.ring) ?? fields.find(x => x.ring && pointInRing(rp, x.ring));
    if (!f) continue;
    (out[f.id] ??= []).push({ id: p.id, name: p.name, plantType: p.plant_type ?? "andet", quantity: Math.max(1, Number(p.quantity ?? 1) || 1), young: isYoung(p, nowYear), ring });
  }
  return out;
}
