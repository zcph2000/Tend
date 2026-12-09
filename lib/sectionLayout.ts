// Sektionsinddeling på kortet: ren geometri, ingen kort-bibliotek.
// Marken skæres i lige store striber på tværs af markens længste retning.
// Bede, ældre sektioner og områder brugeren har markeret som uegnede trækkes fra først,
// så der aldrig lægges en sektion oven på dem.

export type Ring = [number, number][];                       // [lng, lat], lukket
export type LSection = { id: string; name: string; pieces: Ring[]; areaM2: number };

type P = [number, number];                                    // meter
type Frame = { lng0: number; lat0: number; mx: number; my: number };

const frameOf = (ring: Ring): Frame => {
  const lng0 = ring.reduce((s, p) => s + p[0], 0) / ring.length;
  const lat0 = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  return { lng0, lat0, mx: 111320 * Math.cos((lat0 * Math.PI) / 180), my: 111320 };
};
const toM = (r: Ring, f: Frame): P[] => r.map(([lng, lat]) => [(lng - f.lng0) * f.mx, (lat - f.lat0) * f.my]);
const toLL = (pts: P[], f: Frame): Ring => {
  const out: Ring = pts.map(([x, y]) => [x / f.mx + f.lng0, y / f.my + f.lat0]);
  if (out.length && (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1])) out.push([...out[0]] as [number, number]);
  return out;
};
const open = (pts: P[]): P[] => (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1] ? pts.slice(0, -1) : pts);

const signedArea = (p: P[]) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };
const area = (p: P[]) => Math.abs(signedArea(p));
const ccw = (p: P[]): P[] => (signedArea(p) < 0 ? [...p].reverse() : p);

/** Behold den del af polygonen, hvor n·p <= c (Sutherland–Hodgman mod ét halvplan) */
function clipHalf(poly: P[], nx: number, ny: number, c: number): P[] {
  const out: P[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = nx * a[0] + ny * a[1] - c, db = nx * b[0] + ny * b[1] - c;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return out;
}

/** Træk en konveks (ccw) polygon fra en polygon: giver op til n stykker */
function subtractConvex(subject: P[], conv: P[]): P[][] {
  const pieces: P[][] = [];
  let rest = subject;
  for (let i = 0; i < conv.length && rest.length >= 3; i++) {
    const a = conv[i], b = conv[(i + 1) % conv.length];
    // ccw: indersiden ligger til venstre for a→b. Normal der peger udad: (dy, -dx)
    const nx = b[1] - a[1], ny = -(b[0] - a[0]);
    const c = nx * a[0] + ny * a[1];
    const outside = clipHalf(rest, -nx, -ny, -c);            // n·p >= c: uden for kanten
    if (outside.length >= 3 && area(outside) > 0.01) pieces.push(outside);
    rest = clipHalf(rest, nx, ny, c);                         // fortsæt med det, der er inden for kanten
  }
  return pieces;                                              // resten er inde i conv og fjernes
}

/** Ear-clipping: del en (også konkav) polygon i trekanter, så hver kan trækkes fra som konveks */
function triangulate(poly0: P[]): P[][] {
  const poly = ccw(open(poly0));
  if (poly.length < 3) return [];
  const idx = poly.map((_, i) => i);
  const tris: P[][] = [];
  const cross = (a: P, b: P, c: P) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (p: P, a: P, b: P, c: P) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < 5000) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const ia = idx[(k + idx.length - 1) % idx.length], ib = idx[k], ic = idx[(k + 1) % idx.length];
      const a = poly[ia], b = poly[ib], c = poly[ic];
      if (cross(a, b, c) <= 1e-9) continue;
      if (idx.some(j => j !== ia && j !== ib && j !== ic && inTri(poly[j], a, b, c))) continue;
      tris.push([a, b, c]); idx.splice(k, 1); cut = true; break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) tris.push([poly[idx[0]], poly[idx[1]], poly[idx[2]]]);
  return tris;
}

/** Marken minus bede/uegnede områder, som en liste af stykker (meter) */
export function usableRegion(field: Ring, blocked: Ring[], f: Frame): P[][] {
  let pieces: P[][] = [ccw(open(toM(field, f)))];
  for (const ring of blocked) {
    for (const tri of triangulate(toM(ring, f))) pieces = pieces.flatMap(p => subtractConvex(p, tri));
  }
  return pieces.filter(p => p.length >= 3 && area(p) > 0.05);
}

const totalArea = (pieces: P[][]) => pieces.reduce((s, p) => s + area(p), 0);
const areaBelow = (pieces: P[][], dx: number, dy: number, u: number) => pieces.reduce((s, p) => { const c = clipHalf(p, dx, dy, u); return s + (c.length >= 3 ? area(c) : 0); }, 0);

/** Retning (grader) der skærer på tværs af markens længste side */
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
  angleDeg: number;           // retning stribernes rækkefølge følger
  useFraction?: number;       // 0–1: kun så stor en del af det brugbare areal skæres i sektioner
  namePrefix: string;
};

/** Skær det brugbare areal i `count` lige store striber */
export function layoutSections(o: LayoutOptions): { sections: LSection[]; usableM2: number } {
  const f = frameOf(o.field);
  const pieces = usableRegion(o.field, o.blocked, f);
  const usable = totalArea(pieces);
  const n = Math.max(1, Math.round(o.count));
  if (usable <= 0) return { sections: [], usableM2: 0 };
  const target = usable * Math.min(1, Math.max(0.01, o.useFraction ?? 1));
  const r = (o.angleDeg * Math.PI) / 180, dx = Math.cos(r), dy = Math.sin(r);
  const us = pieces.flat().map(p => p[0] * dx + p[1] * dy);
  const lo = Math.min(...us) - 1, hi = Math.max(...us) + 1;
  const bounds: number[] = [lo];
  for (let k = 1; k < n; k++) {
    const want = (target * k) / n;
    let a = lo, b = hi;
    for (let it = 0; it < 40; it++) { const m = (a + b) / 2; if (areaBelow(pieces, dx, dy, m) < want) a = m; else b = m; }
    bounds.push((a + b) / 2);
  }
  const last = (() => { let a = lo, b = hi; for (let it = 0; it < 40; it++) { const m = (a + b) / 2; if (areaBelow(pieces, dx, dy, m) < target) a = m; else b = m; } return (a + b) / 2; })();
  bounds.push(last);

  const sections: LSection[] = [];
  for (let k = 0; k < n; k++) {
    const stripPieces: P[][] = [];
    for (const p of pieces) {
      let c = clipHalf(p, dx, dy, bounds[k + 1]);
      if (c.length >= 3 && k > 0) c = clipHalf(c, -dx, -dy, -bounds[k]);
      if (c.length >= 3 && area(c) > 0.3) stripPieces.push(c);
    }
    if (stripPieces.length === 0) continue;
    sections.push({ id: `L${k + 1}`, name: `${o.namePrefix} ${sections.length + 1}`, pieces: stripPieces.map(p => toLL(p, f)), areaM2: totalArea(stripPieces) });
  }
  return { sections, usableM2: usable };
}

export const ringAreaM2 = (ring: Ring): number => { const f = frameOf(ring); return area(open(toM(ring, f))); };
export const sectionAreaM2 = (pieces: Ring[]): number => pieces.reduce((s, r) => s + ringAreaM2(r), 0);
export const ringCentroid = (ring: Ring): [number, number] => {
  const r = open(ring as unknown as P[]);
  return [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
};

/** Brugbart areal (m²) efter fradrag, uden at skære */
export function usableAreaM2(field: Ring, blocked: Ring[]): number {
  const f = frameOf(field);
  return totalArea(usableRegion(field, blocked, f));
}

/** Sektionsstørrelse ud fra et mobilt nets længde: en indhegning på 2:1 (omkreds = nettets længde) */
export function areaFromNet(netM: number): number {
  const w = netM / 6;
  return 2 * w * w;
}
