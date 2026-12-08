// Samlet frøindkøbsliste: hvor mange frø skal der købes for de plantninger der
// endnu ikke er sået, når man trækker det fra, man allerede har i frølageret.

export const SEED_BUFFER = 1.3; // +30% spiringsbuffer — samme regel som i planlægningsværktøjerne

export type PlannedPlanting = {
  id: string;
  variety_id: string | null;
  crop_name: string;
  variety: string | null;
  quantity_plants: number | null;
  sowed_at: string | null;
};

export type SeedStock = {
  variety_id: string | null;
  crop_name: string;
  variety: string | null;
  quantity_seeds: number | null;
  quantity_g: number | null;
};

export type ShoppingLine = {
  key: string;
  label: string;
  plantings: number;
  plants: number;
  seedsNeeded: number;
  stockSeeds: number;
  stockGrams: number;
  /** Lageret er kun opgjort i gram — vi kan ikke omregne til antal frø. */
  stockOnlyInGrams: boolean;
  toBuy: number;
  /** Plantninger i gruppen uden angivet antal planter — behovet er derfor undervurderet. */
  missingQuantity: number;
  buyBy: string | null;
};

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const textKey = (crop: string, variety: string | null) => `t:${norm(crop)}|${norm(variety)}`;
const groupKey = (p: { variety_id: string | null; crop_name: string; variety: string | null }) =>
  p.variety_id ? `v:${p.variety_id}` : textKey(p.crop_name, p.variety);

function minusDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d - days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

export function buildSeedShoppingList(plantings: PlannedPlanting[], stock: SeedStock[]): ShoppingLine[] {
  const groups = new Map<string, {
    label: string; plantings: number; plants: number; missingQuantity: number;
    earliestSow: string | null; textFallbackKey: string; varietyId: string | null;
  }>();

  for (const p of plantings) {
    const key = groupKey(p);
    const g = groups.get(key) ?? {
      label: `${p.crop_name}${p.variety ? ` · ${p.variety}` : ""}`,
      plantings: 0, plants: 0, missingQuantity: 0, earliestSow: null,
      textFallbackKey: textKey(p.crop_name, p.variety), varietyId: p.variety_id,
    };
    g.plantings += 1;
    if (p.quantity_plants && p.quantity_plants > 0) g.plants += p.quantity_plants;
    else g.missingQuantity += 1;
    if (p.sowed_at && (!g.earliestSow || p.sowed_at < g.earliestSow)) g.earliestSow = p.sowed_at;
    groups.set(key, g);
  }

  const lines: ShoppingLine[] = [];
  for (const [key, g] of groups) {
    const matching = stock.filter(s =>
      (g.varietyId && s.variety_id === g.varietyId) ||
      (!g.varietyId && textKey(s.crop_name, s.variety) === g.textFallbackKey)
    );
    const stockSeeds = matching.reduce((sum, s) => sum + (s.quantity_seeds ?? 0), 0);
    const stockGrams = matching.reduce((sum, s) => sum + (s.quantity_g ?? 0), 0);
    const seedsNeeded = Math.ceil(g.plants * SEED_BUFFER);
    const stockOnlyInGrams = stockSeeds === 0 && stockGrams > 0;

    lines.push({
      key, label: g.label, plantings: g.plantings, plants: g.plants,
      seedsNeeded, stockSeeds, stockGrams, stockOnlyInGrams,
      toBuy: Math.max(0, seedsNeeded - stockSeeds),
      missingQuantity: g.missingQuantity,
      buyBy: g.earliestSow ? minusDays(g.earliestSow, 14) : null,
    });
  }

  // Det der skal købes først, øverst; derefter alfabetisk.
  return lines.sort((a, b) => {
    if (a.buyBy && b.buyBy && a.buyBy !== b.buyBy) return a.buyBy < b.buyBy ? -1 : 1;
    if (!!a.buyBy !== !!b.buyBy) return a.buyBy ? -1 : 1;
    return a.label.localeCompare(b.label, "da");
  });
}
