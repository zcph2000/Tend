import type { VarietyOption } from "@/lib/cropPlanning";
import type { PlanDemand } from "@/lib/timePlanner";
import { pickDefaultVariety, readinessOf } from "@/lib/bulkDemand";

/** En sort valgt til en afgrøde i behovslisten, med dens andel af afgrødens samlede kg. */
export type VarietyPick = {
  varietyId: string;
  /** Relativ vægt — normaliseres til procent ved brug */
  weight: number;
  overrides?: { yieldKgPerM2?: number; startWeeks?: number };
};

export type Level = "høj" | "mellem" | "lav";
export const LEVELS: Level[] = ["høj", "mellem", "lav"];
const LEVEL_ORDER: Record<Level, number> = { høj: 0, mellem: 1, lav: 2 };

/** En række i behovslisten: én afgrøde med et samlet kg-forløb, delt på en eller flere sorter. */
export type DemandRow = {
  id: string;
  label: string;
  speciesName: string | null;
  /** kg pr. uge for hele afgrøden (summen af alle sorter) */
  weeklyKg: Record<number, number>;
  priority: number;
  /** Høj/mellem/lav — afgør hvem der får plads først, hvis der ikke er plads til alt. Mangler = mellem. */
  level?: Level;
  picks: VarietyPick[];
};

/** Årets sorter af arten, ligeligt fordelt. Null hvis ingen af årets sorter hører til arten. */
export function yearPicks(speciesName: string | null, varieties: VarietyOption[], yearIds: ReadonlySet<string>): VarietyPick[] | null {
  if (!speciesName || yearIds.size === 0) return null;
  const mine = varieties.filter(v => yearIds.has(v.id) && v.crop_species?.name_da === speciesName);
  if (mine.length === 0) return null;
  return mine.map(v => ({ varietyId: v.id, weight: 100 / mine.length }));
}

/** Lægger årets sorter på rækker, der har en art med sorter på årets liste. */
export function applyYearVarieties(rows: DemandRow[], varieties: VarietyOption[], yearIds: ReadonlySet<string>): DemandRow[] {
  return rows.map(r => {
    const picks = yearPicks(r.speciesName, varieties, yearIds);
    return picks ? { ...r, picks } : r;
  });
}

/**
 * Sætter ét sorts kg-behov i en række, uden at røre de andre sorters kg: rækkens samlede kg og ugeforløb skaleres,
 * og andelene regnes om, så de andre sorter beholder deres kg. `spread` bruges kun, hvis rækken ikke havde noget kg før.
 */
export function setSortKg(row: DemandRow, idx: number, kg: number, spread: (totalKg: number) => Record<number, number>): DemandRow {
  const total = Object.values(row.weeklyKg).reduce((s, x) => s + x, 0);
  const old = total * sharesOf(row.picks)[idx];
  const newTotal = Math.max(0, total - old + Math.max(0, kg));
  const weeklyKg = total > 0 && newTotal > 0
    ? Object.fromEntries(Object.entries(row.weeklyKg).map(([w, x]) => [w, x * (newTotal / total)]))
    : newTotal > 0 ? spread(newTotal) : Object.fromEntries(Object.keys(row.weeklyKg).map(w => [w, 0]));
  const picks = row.picks.length === 1 ? row.picks : setShare(row.picks, idx, newTotal > 0 ? (Math.max(0, kg) / newTotal) * 100 : 0);
  return { ...row, weeklyKg, picks };
}

export function sharesOf(picks: VarietyPick[]): number[] {
  const total = picks.reduce((s, p) => s + Math.max(0, p.weight), 0);
  if (total <= 0) return picks.map(() => 1 / Math.max(1, picks.length));
  return picks.map(p => Math.max(0, p.weight) / total);
}

/** Sætter én sorts andel (0-100 %) og skalerer de øvrige proportionalt, så summen forbliver 100 %. */
export function setShare(picks: VarietyPick[], index: number, pct: number): VarietyPick[] {
  if (picks.length === 1) return picks.map(p => ({ ...p, weight: 100 }));
  const target = Math.min(100, Math.max(0, pct));
  const others = picks.filter((_, i) => i !== index);
  const otherSum = others.reduce((s, p) => s + p.weight, 0);
  return picks.map((p, i) => {
    if (i === index) return { ...p, weight: target };
    return { ...p, weight: otherSum > 0 ? (p.weight / otherSum) * (100 - target) : (100 - target) / others.length };
  });
}

export function evenShares(picks: VarietyPick[]): VarietyPick[] {
  return picks.map(p => ({ ...p, weight: 100 / picks.length }));
}

/** Sorter af samme art som rækken (eller kun den valgte, hvis arten er ukendt). */
export function candidatesFor(row: DemandRow, varieties: VarietyOption[]): VarietyOption[] {
  if (!row.speciesName) return varieties.filter(v => row.picks.some(p => p.varietyId === v.id));
  return varieties.filter(v => v.crop_species?.name_da === row.speciesName)
    .sort((a, b) => a.name.localeCompare(b.name, "da"));
}

/** De bedst dokumenterede sorter af arten, ligeligt fordelt — et udgangspunkt til at justere. */
export function suggestPicks(row: DemandRow, varieties: VarietyOption[], count = 4, yearIds?: ReadonlySet<string>): VarietyPick[] {
  const mine = yearIds ? yearPicks(row.speciesName, varieties, yearIds) : null;
  if (mine) return mine;
  const score = (v: VarietyOption) => {
    const r = readinessOf(v);
    return (r.yieldOk ? 4 : 0) + (r.datesOk ? 3 : 0) + (r.ownYield ? 1 : 0) + (v.days_to_harvest_transplant ? 1 : 0);
  };
  const top = candidatesFor(row, varieties)
    .filter(v => readinessOf(v).yieldOk)
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name, "da"))
    .slice(0, count);
  if (top.length === 0) return row.picks;
  return top.map(v => ({ varietyId: v.id, weight: 100 / top.length }));
}

/** Opretter en række med én sort (valgt automatisk, hvis ingen er angivet). */
export function newRow(
  args: {
    id: string; label: string; weeklyKg: Record<number, number>; priority: number; variety: VarietyOption;
    /** Årets sorter af arten (hvis der er nogen) i stedet for den ene automatiske sort */
    picks?: VarietyPick[] | null;
  }
): DemandRow {
  return {
    id: args.id, label: args.label, speciesName: args.variety.crop_species?.name_da ?? null,
    weeklyKg: args.weeklyKg, priority: args.priority, level: "mellem",
    picks: args.picks && args.picks.length > 0 ? args.picks : [{ varietyId: args.variety.id, weight: 100 }],
  };
}

export function defaultVarietyFor(speciesName: string | null, varieties: VarietyOption[]): VarietyOption | null {
  return pickDefaultVariety(speciesName ? varieties.filter(v => v.crop_species?.name_da === speciesName) : []);
}

/**
 * Udvider rækkerne til én PlanDemand pr. sort: kg-forløbet skaleres med sortens andel, så hver sort
 * planlægges med sin egen afstand, tid til høst, udbytte og høstmåneder. Sorter med 0 % udelades.
 */
export function expandDemand(rows: DemandRow[], varieties: VarietyOption[]): PlanDemand[] {
  const byId = new Map(varieties.map(v => [v.id, v]));
  const out: PlanDemand[] = [];
  // Høj prioritet først; indenfor samme niveau bevares rækkefølgen (stabil sortering)
  const ordered = rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => LEVEL_ORDER[a.r.level ?? "mellem"] - LEVEL_ORDER[b.r.level ?? "mellem"] || a.i - b.i)
    .map(x => x.r);
  for (const row of ordered) {
    const shares = sharesOf(row.picks);
    row.picks.forEach((p, i) => {
      const v = byId.get(p.varietyId);
      if (!v || shares[i] <= 0.0005) return;
      out.push({
        id: row.picks.length === 1 ? row.id : `${row.id}:${p.varietyId}`,
        label: row.label,
        variety: v,
        weeklyKg: Object.fromEntries(Object.entries(row.weeklyKg).map(([w, kg]) => [w, kg * shares[i]])),
        priority: 0,
        tier: LEVEL_ORDER[row.level ?? "mellem"],
        overrides: p.overrides,
        groupId: row.id,
      });
    });
  }
  // Prioriteten følger rækkefølgen, så sorterne af samme afgrøde ligger lige efter hinanden
  return out.map((d, i) => ({ ...d, priority: i + 1 }));
}
