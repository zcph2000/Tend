// Tid for plantninger i et bed: hvornår står noget i bedet, og hvad står der hvornår.
// Ren logik (datostrenge "YYYY-MM-DD"), så den kan testes uden React.

export type TimedPlanting = {
  sowed_at?: string | null;
  transplanted_at?: string | null;
  expected_harvest_at?: string | null;
  expected_harvest_end_at?: string | null;
  harvested_at?: string | null;
  is_perennial?: boolean | null;
};

/** Antal dage høsten antages at vare, når sidste høstdag ikke er kendt */
const DEFAULT_HARVEST_DAYS = 21;

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Perioden en plantning optager bedet: fra udplantning (ellers såning) til sidste høst.
 * Mangler start eller slut, returneres null for den ende — så regnes plantningen som "altid til stede".
 */
export function plantingSpan(p: TimedPlanting): { start: string | null; end: string | null } {
  const start = (p.transplanted_at ?? p.sowed_at ?? null)?.slice(0, 10) ?? null;
  if (p.is_perennial) return { start, end: null }; // flerårig: står der, til den fjernes
  const harvestStart = p.expected_harvest_at?.slice(0, 10) ?? null;
  const end = p.expected_harvest_end_at?.slice(0, 10)
    ?? (harvestStart ? addDays(harvestStart, DEFAULT_HARVEST_DAYS) : null);
  return { start, end: end ?? (p.harvested_at?.slice(0, 10) ?? null) };
}

export function monthKey(date: string): string { return date.slice(0, 7); }

export function monthBounds(key: string): { from: string; to: string } {
  const [y, m] = key.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${key}-01`, to: `${key}-${String(last).padStart(2, "0")}` };
}

/** Står planten i bedet på et tidspunkt i måneden? Ukendt start/slut regnes som til stede. */
export function activeInMonth(span: { start: string | null; end: string | null }, key: string): boolean {
  const { from, to } = monthBounds(key);
  if (span.start && span.start > to) return false;
  if (span.end && span.end < from) return false;
  return true;
}

/** Alle måneder (YYYY-MM) fra første til sidste plantning — højst 24, så vælgeren forbliver overskuelig. */
export function monthsCovered(spans: { start: string | null; end: string | null }[]): string[] {
  const starts = spans.map(s => s.start).filter((x): x is string => !!x).sort();
  const ends = spans.map(s => s.end).filter((x): x is string => !!x).sort();
  if (starts.length === 0 && ends.length === 0) return [];
  const first = monthKey(starts[0] ?? ends[0]);
  const last = monthKey(ends[ends.length - 1] ?? starts[starts.length - 1]);
  const out: string[] = [];
  let [y, m] = first.split("-").map(Number);
  const [ly, lm] = last.split("-").map(Number);
  while ((y < ly || (y === ly && m <= lm)) && out.length < 24) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

/** Måneden vælgeren skal starte på: nuværende måned hvis noget står i bedet, ellers den første måned med noget. */
export function defaultMonth(spans: { start: string | null; end: string | null }[], todayKey: string): string | null {
  const months = monthsCovered(spans);
  if (months.length === 0) return null;
  if (months.includes(todayKey) && spans.some(s => activeInMonth(s, todayKey))) return todayKey;
  const future = months.find(m => m > todayKey && spans.some(s => activeInMonth(s, m)));
  if (future) return future;
  return [...months].reverse().find(m => spans.some(s => activeInMonth(s, m))) ?? months[0];
}

export type CropGroup<T> = {
  key: string;
  cropName: string;
  varietyName: string | null;
  items: T[];
  start: string | null;
  end: string | null;
};

/** Grupperer plantninger pr. afgrøde og sort (successioner samles), sorteret efter første start. */
export function groupByCrop<T extends TimedPlanting & { crop_name: string; variety?: string | null }>(
  plantings: T[]
): CropGroup<T>[] {
  const map = new Map<string, CropGroup<T>>();
  for (const p of plantings) {
    const key = `${p.crop_name}|${p.variety ?? ""}`;
    const g = map.get(key) ?? { key, cropName: p.crop_name, varietyName: p.variety ?? null, items: [], start: null, end: null };
    g.items.push(p);
    const { start, end } = plantingSpan(p);
    if (start && (!g.start || start < g.start)) g.start = start;
    if (end && (!g.end || end > g.end)) g.end = end;
    map.set(key, g);
  }
  const groups = [...map.values()];
  for (const g of groups) g.items.sort((a, b) => (plantingSpan(a).start ?? "9999").localeCompare(plantingSpan(b).start ?? "9999"));
  return groups.sort((a, b) => (a.start ?? "9999").localeCompare(b.start ?? "9999") || a.cropName.localeCompare(b.cropName, "da"));
}

const MONTHS_SHORT = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

export function monthLabel(key: string, withYear = false): string {
  const [y, m] = key.split("-").map(Number);
  return withYear ? `${MONTHS_SHORT[m - 1]} ${String(y).slice(2)}` : MONTHS_SHORT[m - 1];
}

export function shortDate(date: string | null): string {
  if (!date) return "";
  const [, m, d] = date.split("-").map(Number);
  return `${d}. ${MONTHS_SHORT[m - 1]}.`;
}
