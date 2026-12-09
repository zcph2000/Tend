// Sektionsinddeling på kortet: ren geometri.
// Marken skæres i lige store parallelle striber på tværs af den valgte retning.
// Bede, ældre sektioner og uegnede områder trækkes fra først (rigtig polygon-subtraktion),
// så sektioner aldrig lægges oven på dem, og hver sektion bliver én ren figur (evt. med hul).
import polygonClipping from "polygon-clipping";

export type Ring = [number, number][];                       // [lng, lat], lukket
export type LPolygon = Ring[];                                // ydre ring + evt. huller
export type LSection = { id: string; name: string; pieces: LPolygon[]; areaM2: number };

type P = [number, number];                                    // meter i drejet ramme: x = langs stribernes række, y = på tværs
type Poly = P[][];                                            // ydre ring + huller
type Frame = { lng0: number; lat0: number; mx: number; my: number; cos: number; sin: number };

const frameOf = (ring: Ring, angleDeg = 0): Frame => {
  const lng0 = ring.reduce((s, p) => s + p[0], 0) / ring.length;
  const lat0 = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  const r = (angleDeg * Math.PI) / 180;
  return { lng0, lat0, mx: 111320 * Math.cos((lat0 * Math.PI) / 180), my: 111320, cos: Math.cos(r), sin: Math.sin(r) };
};
const toM = (r: Ring, f: Frame): P[] => r.map(([lng, lat]) => {
  const x = (lng - f.lng0) * f.mx, y = (lat - f.lat0) * f.my;
  return [x * f.cos + y * f.sin, -x * f.sin + y * f.cos] as P;
});
const toLL = (pts: P[], f: Frame): Ring => {
  const out: Ring = pts.map(([u, v]) => {
    const x = u * f.cos - v * f.sin, y = u * f.sin + v * f.cos;
    return [x / f.mx + f.lng0, y / f.my + f.lat0] as [number, number];
  });
  if (out.length && (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1])) out.push([out[0][0], out[0][1]]);
  return out;
};

const ringArea = (p: P[]) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return Math.abs(a) / 2; };
const polyArea = (poly: Poly) => poly.reduce((s, r, i) => s + (i === 0 ? 1 : -1) * ringArea(r), 0);
const multiArea = (m: Poly[]) => m.reduce((s, p) => s + polyArea(p), 0);

/** Behold den del af en ring, hvor x <= c (Sutherland–Hodgman mod ét halvplan; arealet bliver rigtigt) */
function clipX(ring: P[], c: number): P[] {
  const out: P[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const da = a[0] - c, db = b[0] - c;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
  }
  return out;
}
const areaBelow = (m: Poly[], c: number) => m.reduce((s, poly) => s + poly.reduce((a, r, i) => { const k = clipX(r, c); return a + (i === 0 ? 1 : -1) * (k.length >= 3 ? ringArea(k) : 0); }, 0), 0);

const asGeom = (ring: P[]) => [ring.map(p => [p[0], p[1]] as [number, number])] as [number, number][][];

/** Marken minus bede/uegnede områder, som en liste af polygoner (meter, drejet ramme) */
function regionOf(field: Ring, blocked: Ring[], f: Frame): Poly[] {
  let region: Poly[] = [[toM(field, f)]];
  for (const b of blocked) {
    try {
      const sub = asGeom(toM(b, f));
      region = polygonClipping.difference(region as never, sub as never) as unknown as Poly[];
    } catch { /* ugyldig figur (fx krydsende linjer) springes over */ }
  }
  return region.filter(p => polyArea(p) > 0.05);
}

/** Retning (grader) som sektionerne følger: striberne skæres på tværs af markens længste side */
export function bestAngle(field: Ring): number {
  const f = frameOf(field), pts = toM(field, f);
  let best = 0, bestLen = -1;
  for (let a = 0; a < 180; a += 5) {
    const r = (a * Math.PI) / 180, dx = Math.cos(r), dy = Math.sin(r);
    const us = pts.map(p => p[0] * dx + p[1] * dy);
    const len = Math.max(...us) - Math.min(...us);
    if (len > bestLen) { bestLen = len; best = a; }
  }
  return best;
}

export type LayoutOptions = {
  field: Ring;
  blocked: Ring[];            // bede, ældre sektioner, uegnede områder
  count: number;              // antal sektioner
  angleDeg: number;           // retningen sektionerne følger efter hinanden
  useFraction?: number;       // 0–1: kun så stor en del af det brugbare areal skæres i sektioner
  namePrefix: string;
};

/** Skær det brugbare areal i `count` lige store parallelle striber */
export function layoutSections(o: LayoutOptions): { sections: LSection[]; usableM2: number } {
  const f = frameOf(o.field, o.angleDeg);
  const region = regionOf(o.field, o.blocked, f);
  const usable = multiArea(region);
  const n = Math.max(1, Math.round(o.count));
  if (usable <= 0) return { sections: [], usableM2: 0 };
  const target = usable * Math.min(1, Math.max(0.01, o.useFraction ?? 1));
  const xs = region.flatMap(p => p[0].map(q => q[0])), ys = region.flatMap(p => p[0].map(q => q[1]));
  const lo = Math.min(...xs) - 1, hi = Math.max(...xs) + 1, y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 1;
  const solve = (want: number) => { let a = lo, b = hi; for (let it = 0; it < 40; it++) { const m = (a + b) / 2; if (areaBelow(region, m) < want) a = m; else b = m; } return (a + b) / 2; };
  const bounds = [lo];
  for (let k = 1; k <= n; k++) bounds.push(solve((target * k) / n));

  const sections: LSection[] = [];
  for (let k = 0; k < n; k++) {
    let strip: Poly[] = [];
    try {
      const rect = [[[bounds[k], y0], [bounds[k + 1], y0], [bounds[k + 1], y1], [bounds[k], y1], [bounds[k], y0]]];
      strip = polygonClipping.intersection(region as never, rect as never) as unknown as Poly[];
    } catch { strip = []; }
    strip = strip.filter(p => polyArea(p) > 0.3);
    if (strip.length === 0) continue;
    sections.push({ id: `L${k + 1}`, name: `${o.namePrefix} ${sections.length + 1}`, pieces: strip.map(p => p.map(r => toLL(r, f))), areaM2: multiArea(strip) });
  }
  return { sections, usableM2: usable };
}

const ringM2 = (ring: Ring): number => ringArea(toM(ring, frameOf(ring)).slice(0, -1));
export const polygonAreaM2 = (poly: LPolygon): number => poly.reduce((s, r, i) => s + (i === 0 ? 1 : -1) * ringM2(r), 0);
export const sectionAreaM2 = (pieces: LPolygon[]): number => pieces.reduce((s, p) => s + polygonAreaM2(p), 0);
export const ringCentroid = (ring: Ring): [number, number] => {
  const r = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
  return [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
};

/** Brugbart areal (m²) efter fradrag, uden at skære */
export function usableAreaM2(field: Ring, blocked: Ring[]): number {
  return multiArea(regionOf(field, blocked, frameOf(field)));
}

/** Sektionsstørrelse ud fra et mobilt nets længde: en indhegning på 2:1 (omkreds = nettets længde) */
export function areaFromNet(netM: number): number {
  const w = netM / 6;
  return 2 * w * w;
}
