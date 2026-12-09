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

/** Behold den del af en ring, hvor koordinat `ax` (0 = x, 1 = y) er <= c (Sutherland–Hodgman mod ét halvplan; arealet bliver rigtigt) */
function clipAxis(ring: P[], ax: 0 | 1, c: number): P[] {
  const out: P[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const da = a[ax] - c, db = b[ax] - c;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
  }
  return out;
}
const areaBelow = (m: Poly[], ax: 0 | 1, c: number) => m.reduce((s, poly) => s + poly.reduce((a, r, i) => { const k = clipAxis(r, ax, c); return a + (i === 0 ? 1 : -1) * (k.length >= 3 ? ringArea(k) : 0); }, 0), 0);

function clipRect(ring: P[], x0: number, x1: number, y0: number, y1: number): P[] {
  const flip = (r: P[]) => r.map(([x, y]) => [-x, -y] as P);
  let r = clipAxis(ring, 0, x1);
  if (r.length < 3) return [];
  r = flip(clipAxis(flip(r), 0, -x0));
  if (r.length < 3) return [];
  r = clipAxis(r, 1, y1);
  if (r.length < 3) return [];
  r = flip(clipAxis(flip(r), 1, -y0));
  return r;
}
const areaInRect = (m: Poly[], x0: number, x1: number, y0: number, y1: number) =>
  m.reduce((s, poly) => s + poly.reduce((a, r, i) => { const k = clipRect(r, x0, x1, y0, y1); return a + (i === 0 ? 1 : -1) * (k.length >= 3 ? ringArea(k) : 0); }, 0), 0);

const asGeom = (ring: P[]) => [ring.map(p => [p[0], p[1]] as [number, number])] as [number, number][][];

// ── Bede: gør dem til få, rene blokke ───────────────────────────
const BED_MARGIN_M = 2;        // luft rundt om bedene
const CLUSTER_GAP_M = 6;       // bede tættere end dette slås sammen til én blok

const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function hull(points: P[]): P[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const lower: P[] = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  const upper: P[] = [];
  for (const p of [...pts].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
/** Skub en konveks ring `m` meter udad (spidse hjørner) */
function grow(ring: P[], m: number): P[] {
  const h = hull(ring), n = h.length;
  return h.map((p, i) => {
    const a = h[(i + n - 1) % n], b = h[(i + 1) % n];
    const n1: P = [(p[1] - a[1]), -(p[0] - a[0])], n2: P = [(b[1] - p[1]), -(b[0] - p[0])];
    const l1 = Math.hypot(...n1) || 1, l2 = Math.hypot(...n2) || 1;
    const u1: P = [n1[0] / l1, n1[1] / l1], u2: P = [n2[0] / l2, n2[1] / l2];
    const d = 1 + u1[0] * u2[0] + u1[1] * u2[1];
    return [p[0] + (m * (u1[0] + u2[0])) / Math.max(d, 0.2), p[1] + (m * (u1[1] + u2[1])) / Math.max(d, 0.2)] as P;
  });
}
function blocksFromBeds(beds: Ring[], f: Frame): P[][] {
  let blocks = beds.map(b => grow(toM(b, f).slice(0, -1), BED_MARGIN_M)).filter(b => b.length >= 3);
  // slå nære blokke sammen til deres konvekse omrids, så der ikke er smalle gange imellem
  let merged = true;
  while (merged && blocks.length > 1) {
    merged = false;
    outer: for (let i = 0; i < blocks.length; i++) {
      for (let j = i + 1; j < blocks.length; j++) {
        const gi = grow(blocks[i], CLUSTER_GAP_M / 2), gj = grow(blocks[j], CLUSTER_GAP_M / 2);
        let touch = false;
        try { touch = (polygonClipping.intersection(asGeom(gi) as never, asGeom(gj) as never) as unknown[]).length > 0; } catch { /* ignorer */ }
        if (!touch) continue;
        const h = hull([...blocks[i], ...blocks[j]]);
        if (ringArea(h) > 2.5 * (ringArea(blocks[i]) + ringArea(blocks[j]))) continue;   // ikke hvis det sluger meget fri jord
        blocks = blocks.filter((_, k) => k !== i && k !== j).concat([h]);
        merged = true; break outer;
      }
    }
  }
  return blocks;
}

/** Marken minus bede (som blokke) og uegnede områder, som en liste af polygoner (meter, drejet ramme) */
function regionOf(field: Ring, beds: Ring[], zones: Ring[], f: Frame): Poly[] {
  let region: Poly[] = [[toM(field, f)]];
  const subtract: P[][] = [...blocksFromBeds(beds, f), ...zones.map(z => toM(z, f))];
  for (const sub of subtract) {
    try { region = polygonClipping.difference(region as never, asGeom(sub) as never) as unknown as Poly[]; }
    catch { /* ugyldig figur (fx krydsende linjer) springes over */ }
  }
  return region.filter(p => polyArea(p) > 0.05);
}

/** Markens egen retning: den retning (mod 90°) som de fleste og længste kanter følger */
export function edgeAngle(field: Ring): number {
  const f = frameOf(field), pts = toM(field, f).slice(0, -1);
  let sx = 0, sy = 0, total = 0, longest = 0, longestAng = 0;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 0.01) return;
    const ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
    sx += len * Math.cos(4 * ang); sy += len * Math.sin(4 * ang); total += len;     // 4x: kanter 90° fra hinanden tæller som samme retning
    if (len > longest) { longest = len; longestAng = ang; }
  });
  // næsten ens i alle retninger (fx en rund mark): brug den længste kant
  const ang = total > 0 && Math.hypot(sx, sy) / total > 0.3 ? Math.atan2(sy, sx) / 4 : longestAng;
  return (((ang * 180) / Math.PI) % 90 + 90) % 90;
}

/** Retning (grader) som sektionerne følger: parallelt med markens kanter, og så den vej marken er længst */
export function bestAngle(field: Ring): number {
  const f = frameOf(field), pts = toM(field, f);
  const base = edgeAngle(field);
  const extent = (a: number) => { const r = (a * Math.PI) / 180, dx = Math.cos(r), dy = Math.sin(r); const us = pts.map(p => p[0] * dx + p[1] * dy); return Math.max(...us) - Math.min(...us); };
  return extent(base) >= extent(base + 90) ? base : (base + 90) % 180;
}

export type LayoutOptions = {
  field: Ring;
  beds: Ring[];               // bede på kortet
  zones: Ring[];              // uegnede områder
  count: number;              // ønsket antal sektioner (cirka)
  angleDeg: number;           // retningen sektionerne følger efter hinanden
  useFraction?: number;       // 0–1: kun så stor en del af det brugbare areal skæres i sektioner
  namePrefix: string;
};

/**
 * Rækkefølge så sektionerne følger en sammenhængende rute uden spring: korteste vej gennem midtpunkterne
 * (grådigt fra hver mulig start, så forbedret med 2-opt). Bruges til numrene, så 1, 2, 3 ... er næste skridt i praksis,
 * også når bede eller uegnede områder bryder rækken.
 */
function chainOrder(pts: [number, number][]): number[] {
  const n = pts.length;
  if (n <= 2) return pts.map((_, i) => i);
  const d = (a: number, b: number) => Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]);
  const len = (path: number[]) => path.slice(1).reduce((t, v, i) => t + d(path[i], v), 0);
  let best: number[] = [], bestLen = Infinity;
  for (let s0 = 0; s0 < n; s0++) {
    const path = [s0], used = new Set(path);
    while (path.length < n) {
      let nx = -1, nd = Infinity;
      for (let k = 0; k < n; k++) if (!used.has(k)) { const dd = d(path[path.length - 1], k); if (dd < nd) { nd = dd; nx = k; } }
      path.push(nx); used.add(nx);
    }
    // 2-opt: vend et stykke af ruten, hvis det gør den kortere
    let improved = true, guard = 0;
    while (improved && guard++ < 50) {
      improved = false;
      for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) {
        const a = i > 0 ? d(path[i - 1], path[i]) : 0, b = j < n - 1 ? d(path[j], path[j + 1]) : 0;
        const a2 = i > 0 ? d(path[i - 1], path[j]) : 0, b2 = j < n - 1 ? d(path[i], path[j + 1]) : 0;
        if (a2 + b2 < a + b - 1e-6) { path.splice(i, j - i + 1, ...path.slice(i, j + 1).reverse()); improved = true; }
      }
    }
    const l = len(path);
    if (l < bestLen - 1e-6) { bestLen = l; best = path.slice(); }
  }
  return best;
}
const bboxCenter = (polys: Poly[]): [number, number] => {
  const xs = polys.flatMap(p => p[0].map(q => q[0])), ys = polys.flatMap(p => p[0].map(q => q[1]));
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};

/** Smal rektangel i den drejede ramme, som polygon */
const rectPoly = (x0: number, x1: number, y0: number, y1: number) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
const bisect = (m: Poly[], ax: 0 | 1, lo: number, hi: number, want: number) => { let a = lo, b = hi; for (let it = 0; it < 40; it++) { const c = (a + b) / 2; if (areaBelow(m, ax, c) < want) a = c; else b = c; } return (a + b) / 2; };
const clipTo = (region: Poly[], rect: number[][][]): Poly[] => {
  try { return (polygonClipping.intersection(region as never, rect as never) as unknown as Poly[]).filter(p => polyArea(p) > 0.3); } catch { return []; }
};

/**
 * Del det brugbare areal i kompakte, lige store sektioner (ca. 2:1), i et net af rækker og søjler:
 * først `nb` lige store bånd langs retningen, derefter hvert bånd i `m` lige store stykker på tværs.
 * Er marken smallere end en sektions lange side, bliver det til almindelige striber (m = 1).
 * Rækkefølgen (numrene) er en sammenhængende rute gennem sektionerne.
 */
export function layoutSections(o: LayoutOptions): { sections: LSection[]; usableM2: number } {
  const f = frameOf(o.field, o.angleDeg);
  const region = regionOf(o.field, o.beds, o.zones, f);
  const usable = multiArea(region);
  if (usable <= 0) return { sections: [], usableM2: 0 };
  const target = usable * Math.min(1, Math.max(0.01, o.useFraction ?? 1));
  const n = Math.max(1, Math.round(o.count));
  const A = target / n;
  const xs = region.flatMap(p => p[0].map(q => q[0])), ys = region.flatMap(p => p[0].map(q => q[1]));
  const lo = Math.min(...xs) - 1, hi = Math.max(...xs) + 1, y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 1;
  const width = usable / Math.max(1, Math.max(...xs) - Math.min(...xs));         // gennemsnitlig bredde på tværs
  const m = Math.max(1, Math.min(n, Math.round(width / Math.sqrt(2 * A))));
  const nb = Math.max(1, Math.round(n / m));

  const xb = [lo]; for (let k = 1; k <= nb; k++) xb.push(bisect(region, 0, lo, hi, (target * k) / nb));
  const cells: Poly[][] = [];
  for (let k = 0; k < nb; k++) {
    const band = clipTo(region, rectPoly(xb[k], xb[k + 1], y0, y1));
    if (band.length === 0) continue;
    const ba = multiArea(band);
    const yb = [y0 - 1]; for (let j = 1; j <= m; j++) yb.push(bisect(band, 1, y0 - 1, y1 + 1, (ba * j) / m));
    yb[m] = y1 + 1;
    const rows = Array.from({ length: m }, (_, j) => j);
    if (k % 2 === 1) rows.reverse();                                             // slange
    for (const j of rows) {
      const cell = clipTo(band, rectPoly(xb[k] - 1, xb[k + 1] + 1, yb[j], yb[j + 1]));
      if (cell.length === 0) continue;
      cells.push(cell);
    }
  }
  const sections: LSection[] = chainOrder(cells.map(bboxCenter)).map((ci, idx) => ({ id: `L${idx + 1}`, name: `${o.namePrefix} ${idx + 1}`, pieces: cells[ci].map(p => p.map(r => toLL(r, f))), areaM2: multiArea(cells[ci]) }));
  return { sections, usableM2: usable };
}

/** Prøv nogle retninger og vælg den, hvor sektionerne får færrest hjørner og stykker */
export function autoAngle(o: Omit<LayoutOptions, "angleDeg">): number {
  const base = bestAngle(o.field);
  let best = base, bestScore = Infinity;
  for (const a of [base, (base + 90) % 180, (base + 45) % 180, (base + 135) % 180]) {
    const { sections } = layoutSections({ ...o, angleDeg: a });
    if (sections.length === 0) continue;
    const verts = sections.reduce((t, s) => t + s.pieces.reduce((u, p) => u + p.reduce((v, r) => v + r.length - 1, 0), 0), 0);
    const pieces = sections.reduce((t, s) => t + s.pieces.length + s.pieces.reduce((u, p) => u + p.length - 1, 0), 0);
    const score = verts + 25 * (pieces - sections.length) + (a === base ? 0 : a === (base + 90) % 180 ? 6 : 60);
    if (score < bestScore) { bestScore = score; best = a; }
  }
  return best;
}

const ringM2 = (ring: Ring): number => ringArea(toM(ring, frameOf(ring)).slice(0, -1));
export const polygonAreaM2 = (poly: LPolygon): number => poly.reduce((s, r, i) => s + (i === 0 ? 1 : -1) * ringM2(r), 0);
export const sectionAreaM2 = (pieces: LPolygon[]): number => pieces.reduce((s, p) => s + polygonAreaM2(p), 0);
export const ringCentroid = (ring: Ring): [number, number] => {
  const r = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
  return [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
};

/** Brugbart areal (m²) efter fradrag, uden at skære */
export function usableAreaM2(field: Ring, beds: Ring[], zones: Ring[]): number {
  return multiArea(regionOf(field, beds, zones, frameOf(field)));
}

/** Sektionsstørrelse ud fra et mobilt nets længde: en indhegning på 2:1 (omkreds = nettets længde) */
export function areaFromNet(netM: number): number {
  const w = netM / 6;
  return 2 * w * w;
}

/** De blokke, planen trækker fra for bedene (med luft rundt om, nære bede slået sammen), som ringe til kortet */
export function bedBlockRings(field: Ring, beds: Ring[]): Ring[] {
  const f = frameOf(field);
  return blocksFromBeds(beds, f).map(b => toLL(b, f));
}


export type NetOptions = {
  field: Ring;
  beds: Ring[];
  zones: Ring[];
  a: number;                  // indhegningens korte side (m)
  b: number;                  // indhegningens lange side (m)
  maxCells?: number;          // højst så mange (ellers alle der kan være)
  variant?: number;           // 0 = bedste placering, 1 = næstbedste osv.
  namePrefix: string;
};

/**
 * Mobilt hegn: læg så mange hele indhegninger (a × b m) som muligt ind på det brugbare areal.
 * Prøver flere retninger (ud fra markens kanter), begge vendinger og forskudte net, og vælger den placering
 * der rummer flest hele indhegninger. Kun indhegninger, der ligger helt (mindst 92 %) på brugbart areal, tæller.
 */
export function layoutNetCells(o: NetOptions): { sections: LSection[]; usableM2: number; tried: number } {
  const f0 = frameOf(o.field);
  const usable = multiArea(regionOf(o.field, o.beds, o.zones, f0));
  if (usable <= 0 || o.a <= 0 || o.b <= 0) return { sections: [], usableM2: usable, tried: 0 };
  const cellA = o.a * o.b;

  // retninger: markens længste retning og de længste kanter
  const pts = toM(o.field, f0).slice(0, -1);
  const edges = pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; return { len: Math.hypot(q[0] - p[0], q[1] - p[1]), ang: ((Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI + 180) % 180 }; }).sort((x, y) => y.len - x.len);
  const angles: number[] = [];
  const addAngle = (a: number) => { const r = Math.round(a) % 180; if (!angles.some(x => Math.abs(x - r) < 6 || Math.abs(x - r) > 174)) angles.push(r); };
  addAngle(bestAngle(o.field)); addAngle(bestAngle(o.field) + 90); for (const e of edges.slice(0, 3)) addAngle(e.ang);

  const dom = edgeAngle(o.field);
  const aligned = (a: number) => { const d = (((a - dom) % 90) + 90) % 90; return Math.min(d, 90 - d) <= 6; };   // følger markens kanter
  type Rect = { x0: number; x1: number; y0: number; y1: number };
  type Cand = { angle: number; swap: boolean; rects: Rect[]; score: number };
  const overlaps = (r: Rect, list: Rect[]) => list.some(q => r.x0 < q.x1 - 1e-6 && r.x1 > q.x0 + 1e-6 && r.y0 < q.y1 - 1e-6 && r.y1 > q.y0 + 1e-6);
  const best: Cand[] = [];
  for (const angle of angles) {
    const f = frameOf(o.field, angle);
    const region = regionOf(o.field, o.beds, o.zones, f);
    const xs = region.flatMap(p => p[0].map(q => q[0])), ys = region.flatMap(p => p[0].map(q => q[1]));
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    for (const swap of [false, true]) {
      const w = swap ? o.b : o.a, h = swap ? o.a : o.b;
      let top: Rect[] | null = null;
      for (const fx of [0, 1 / 3, 2 / 3]) for (const fy of [0, 1 / 3, 2 / 3]) {
        const ox = minX - fx * w, oy = minY - fy * h;
        const rects: Rect[] = [];
        for (let i = 0; ox + i * w < maxX; i++) for (let j = 0; oy + j * h < maxY; j++) {
          const r = { x0: ox + i * w, x1: ox + (i + 1) * w, y0: oy + j * h, y1: oy + (j + 1) * h };
          if (areaInRect(region, r.x0, r.x1, r.y0, r.y1) >= 0.92 * cellA) rects.push(r);
        }
        if (!top || rects.length > top.length) top = rects;
      }
      if (!top || top.length === 0) continue;
      // Fyld resten op: først med indhegninger vendt vinkelret på rækken, derefter på samme led, hvor som helst der er plads
      const rects = [...top];
      const STEP = 1.5;
      for (const [cw, ch] of [[h, w], [w, h]]) {
        for (let x = minX; x + cw <= maxX + 1e-6; x += STEP) for (let y = minY; y + ch <= maxY + 1e-6; y += STEP) {
          const r = { x0: x, x1: x + cw, y0: y, y1: y + ch };
          if (overlaps(r, rects)) continue;
          if (areaInRect(region, r.x0, r.x1, r.y0, r.y1) >= 0.92 * cellA) rects.push(r);
        }
      }
      best.push({ angle, swap, rects, score: rects.length + (aligned(angle) ? 1.5 : 0) });
    }
  }
  best.sort((x, y) => y.score - x.score);
  if (best.length === 0) return { sections: [], usableM2: usable, tried: 0 };
  // næste variant = næste placering med en anden retning/vending
  const v = Math.max(0, o.variant ?? 0) % Math.min(best.length, 6);
  const pick = best[v];

  const f = frameOf(o.field, pick.angle);
  const region = regionOf(o.field, o.beds, o.zones, f);
  // rækkefølge: en sammenhængende rute gennem indhegningerne (korteste vej, uden spring)
  const ordered = chainOrder(pick.rects.map(r => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2] as [number, number])).map(k => pick.rects[k]);
  const limited = o.maxCells ? ordered.slice(0, o.maxCells) : ordered;
  const sections: LSection[] = [];
  for (const r of limited) {
    const cell = clipTo(region, rectPoly(r.x0, r.x1, r.y0, r.y1));
    if (cell.length === 0) continue;
    sections.push({ id: `L${sections.length + 1}`, name: `${o.namePrefix} ${sections.length + 1}`, pieces: cell.map(p => p.map(r2 => toLL(r2, f))), areaM2: multiArea(cell) });
  }
  return { sections, usableM2: usable, tried: best.length };
}

/** Nettets form: a + b = halv omkreds. `share` er den korte sides andel (fx 0,4 → 10 × 15 m ved 50 m). */
export function netDims(netM: number, share: number): { a: number; b: number } {
  const half = netM / 2;
  return { a: Math.round(half * share * 10) / 10, b: Math.round(half * (1 - share) * 10) / 10 };
}
