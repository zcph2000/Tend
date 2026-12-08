import type { VarietyOption } from "@/lib/cropPlanning";
import { matchCrop, pickDefaultVariety, stem } from "@/lib/bulkDemand";

// ─── 1. Læs et ugeskema indsat fra Excel ─────────────────────────────────────

export type Unit = "kg" | "stk" | "bundt" | "bakke" | "pose";
export type PurchaseRow = { crop: string; unit: Unit; weeks: Record<number, number> };

const WEEK_HEADER_RE = /^(?:\d{4}\s*-?\s*)?(?:w|uge)?\s*(\d{1,2})$/i;

function parseUnit(cell: string): { unit: Unit; factor: number } | null {
  const c = cell.trim().toLowerCase().replace(/\.$/, "");
  if (["kg", "kilo"].includes(c)) return { unit: "kg", factor: 1 };
  if (["g", "gram"].includes(c)) return { unit: "kg", factor: 0.001 };
  if (["stk", "stykker", "styk"].includes(c)) return { unit: "stk", factor: 1 };
  if (["bundt", "bdt", "bt", "bundter"].includes(c)) return { unit: "bundt", factor: 1 };
  if (["bakke", "bk", "bakker"].includes(c)) return { unit: "bakke", factor: 1 };
  if (["pose", "ps", "poser"].includes(c)) return { unit: "pose", factor: 1 };
  return null;
}

function parseCell(cell: string): number | null {
  const t = cell.trim().replace(/\s/g, "");
  if (!t) return null;
  const n = Number(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/**
 * Læser en tabel indsat fra Excel/Numbers: en overskriftsrække med uger (2026-W04, W4, uge 4 eller bare 4)
 * og derunder én række pr. afgrøde med navn, evt. enhed (kg/stk/bundt/bakke/pose) og mængder pr. uge.
 * Uden enhedskolonne regnes mængderne som kg.
 */
export function parseWeeklyTable(text: string): { rows: PurchaseRow[]; skipped: string[]; weekCount: number } {
  const lines = text.split(/\r?\n/).map(l => l.split(/\t|;/));
  let headerIdx = -1;
  let weekCols: { col: number; week: number }[] = [];
  for (let i = 0; i < lines.length && headerIdx < 0; i++) {
    const cols = lines[i].map((c, col) => ({ col, m: c.trim().match(WEEK_HEADER_RE) })).filter(x => x.m && Number(x.m[1]) >= 1 && Number(x.m[1]) <= 53);
    if (cols.length >= 3) { headerIdx = i; weekCols = cols.map(x => ({ col: x.col, week: Number(x.m![1]) })); }
  }
  if (headerIdx < 0) return { rows: [], skipped: [], weekCount: 0 };

  const firstWeekCol = Math.min(...weekCols.map(w => w.col));
  const merged = new Map<string, PurchaseRow>();
  const skipped: string[] = [];

  for (const cells of lines.slice(headerIdx + 1)) {
    const lead = cells.slice(0, firstWeekCol).map(c => c.trim()).filter(Boolean);
    const name = lead.find(c => parseCell(c) === null && !parseUnit(c));
    if (!name) { if (lead.join("")) skipped.push(lead.join(" ")); continue; }
    const unitCell = lead.find(c => c !== name && parseUnit(c));
    const u = unitCell ? parseUnit(unitCell)! : { unit: "kg" as Unit, factor: 1 };
    const weeks: Record<number, number> = {};
    for (const { col, week } of weekCols) {
      const n = parseCell(cells[col] ?? "");
      if (n && n > 0) weeks[week] = (weeks[week] ?? 0) + n * u.factor;
    }
    if (Object.keys(weeks).length === 0) continue;
    const key = `${name.toLowerCase()}|${u.unit}`;
    const cur = merged.get(key);
    if (cur) for (const [w, q] of Object.entries(weeks)) cur.weeks[Number(w)] = (cur.weeks[Number(w)] ?? 0) + q;
    else merged.set(key, { crop: name, unit: u.unit, weeks });
  }
  return { rows: [...merged.values()], skipped, weekCount: weekCols.length };
}

// ─── 2. Omregning til kg ─────────────────────────────────────────────────────

/** "Agurk, ej skoleagurk" → "Agurk": tillægsoplysninger efter komma hører ikke til afgrødens navn. */
export function cleanLabel(raw: string): string {
  return raw.split(",")[0].replace(/\s+/g, " ").trim();
}

/** Frugttræer og bærbuske hører til frugtplantagen, ikke bedene. */
const ORCHARD_SPECIES = new Set([
  "Æble", "Pære", "Blommetræ", "Kirsebærtræ", "Hassel", "Morbær", "Figen", "Havtorn", "Ildtorn",
  "Vindrue", "Solbær", "Ribs", "Stikkelsbær", "Blåbær", "Hindbær",
]);

export type UnitWeight = { kg: number; hint?: string };

/** Typiske vægte pr. enhed — et skøn, som altid kan rettes i importen. */
const TYPICAL: { name: string; unit: Unit; kg: number; hint?: string }[] = [
  { name: "radiser", unit: "bundt", kg: 0.25, hint: "200–300 g" },
  { name: "porrer", unit: "bundt", kg: 0.75, hint: "3 stk. à ca. 250 g" },
  { name: "rabarber", unit: "bundt", kg: 0.5 },
  { name: "jordbær", unit: "bakke", kg: 0.35 },
  { name: "salat", unit: "bakke", kg: 0.3, hint: "2 salathjerter à ca. 150 g" },
  { name: "gulerødder", unit: "pose", kg: 0.25 },
  { name: "agurk", unit: "stk", kg: 0.4 },
  { name: "skoleagurker", unit: "stk", kg: 0.1 },
  { name: "aubergine", unit: "stk", kg: 0.3 },
  { name: "peber", unit: "stk", kg: 0.15 },
  { name: "peberfrugt", unit: "stk", kg: 0.15 },
  { name: "grøn peber", unit: "stk", kg: 0.15 },
  { name: "æbler", unit: "stk", kg: 0.15 },
  { name: "fennikel", unit: "stk", kg: 0.3 },
  { name: "glaskål", unit: "stk", kg: 0.2 },
  { name: "knoldselleri", unit: "stk", kg: 0.8 },
  { name: "salat", unit: "stk", kg: 0.2 },
  { name: "spidskål", unit: "stk", kg: 0.7 },
  { name: "hvidkål", unit: "stk", kg: 1.2 },
  { name: "tomater", unit: "stk", kg: 0.1 },
  { name: "tagetes", unit: "stk", kg: 0.004, hint: "pr. enkeltblomst" },
  { name: "spiselige blomster", unit: "stk", kg: 0.004, hint: "pr. enkeltblomst" },
];

export function typicalWeight(label: string, unit: Unit): UnitWeight | undefined {
  return TYPICAL.find(t => t.unit === unit && stem(t.name) === stem(label));
}

export type Conversion = { key: string; label: string; unit: Exclude<Unit, "kg">; total: number };

/** Hvilke enheder i tabellen der skal have en vægt for at kunne regnes om til kg. */
export function conversionsFor(rows: PurchaseRow[]): Conversion[] {
  const out = new Map<string, Conversion>();
  for (const r of rows) {
    if (r.unit === "kg") continue;
    const label = cleanLabel(r.crop);
    const key = `${label}|${r.unit}`;
    const total = Object.values(r.weeks).reduce((s, x) => s + x, 0);
    out.set(key, { key, label, unit: r.unit, total: (out.get(key)?.total ?? 0) + total });
  }
  return [...out.values()].sort((a, b) => a.label.localeCompare(b.label, "da"));
}

export type DemandProfileRow = {
  label: string;
  variety: VarietyOption | null;
  weeklyKg: Record<number, number>;
  totalKg: number;
};

/**
 * Laver et indsat ugeskema om til ugentligt kg-behov pr. afgrøde. `unitKg` (nøgle "Afgrøde|enhed")
 * giver vægten pr. stk./bundt/bakke/pose; `factor` skalerer hele behovet.
 */
export function buildWeeklyDemand(
  purchases: PurchaseRow[],
  varieties: VarietyOption[],
  unitKg: Record<string, number>,
  factor = 1
): { rows: DemandProfileRow[]; heldBack: string[]; unresolved: string[] } {
  const byLabel = new Map<string, Record<number, number>>();
  for (const r of purchases) {
    const label = cleanLabel(r.crop);
    const perUnit = r.unit === "kg" ? 1 : (unitKg[`${label}|${r.unit}`] ?? 0);
    const weeks = byLabel.get(label) ?? {};
    for (const [w, q] of Object.entries(r.weeks)) weeks[Number(w)] = (weeks[Number(w)] ?? 0) + q * perUnit * factor;
    byLabel.set(label, weeks);
  }

  const rows: DemandProfileRow[] = [];
  const heldBack: string[] = [], unresolved: string[] = [];
  for (const [label, weeklyKg] of byLabel) {
    const m = matchCrop(label, varieties);
    if (!m) { unresolved.push(label); continue; }
    if (ORCHARD_SPECIES.has(m.speciesName)) { heldBack.push(label); continue; }
    const candidates = varieties.filter(v => v.crop_species?.name_da === m.speciesName);
    const variety = m.varietyId ? varieties.find(v => v.id === m.varietyId) ?? null : pickDefaultVariety(candidates);
    for (const w of Object.keys(weeklyKg)) weeklyKg[Number(w)] = Math.round(weeklyKg[Number(w)] * 1000) / 1000;
    const totalKg = Math.round(Object.values(weeklyKg).reduce((s, x) => s + x, 0) * 10) / 10;
    if (totalKg > 0) rows.push({ label, variety, weeklyKg, totalKg });
  }
  rows.sort((a, b) => b.totalKg - a.totalKg);
  return { rows, heldBack, unresolved };
}
