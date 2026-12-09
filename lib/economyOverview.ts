/**
 * Økonomi-overblikket: samler høst og dyreprodukter i ét begreb (produktion),
 * og regner værdi af eget forbrug, salg, udgifter, tid og rangering ud.
 * Ren kode uden databasekald.
 */

/** Alle tal i økonomien regnes eks. moms. Danmark: 25 %. */
export const VAT_FACTOR = 1.25;
export function exVat(amount: number, vatIncluded: boolean | null | undefined): number {
  return vatIncluded === false ? amount : amount / VAT_FACTOR;
}

export type RawHarvest = {
  id: string; planting_id: string | null; harvest_date: string;
  quantity_kg: number | null; quantity_unit: string | null;
  price_per_kg: number | null; sold_to: string | null; customer_type: string | null;
  use_type: string | null; product_name: string | null; value_per_unit: number | null;
  vat_included: boolean | null;
};
export type RawAnimalLog = {
  id: string; log_date: string; product_type: string; flock_id: string | null;
  quantity: number; unit: string; sold_to_type: string | null; sold_to_name: string | null;
  price_per_unit: number | null; value_per_unit: number | null;
  vat_included: boolean | null;
};
export type RawExpense = {
  id: string; date: string; category: string; description: string | null;
  amount_dkk: number; flock_id: string | null; product_name: string | null;
  project_id?: string | null;
};
export type RawTask = { actual_minutes: number | null; flock_id: string | null; bed_planting_id: string | null };

export type ProductionEntry = {
  id: string;
  source: "harvest" | "animal";
  date: string;
  product: string;       // vises
  group: string;         // rangeringsnøgle (visningsnavn)
  quantity: number;
  unit: string;
  use: "eget" | "solgt";
  unitPrice: number | null;
  amount: number;        // kr: indkøbsværdi (eget) eller salgsbeløb (solgt)
  missingPrice: boolean; // eget forbrug uden indkøbspris
  customer: string | null;
};

const ANIMAL_LABEL: Record<string, string> = {
  æg: "Æg", slagtedyr: "Kød", mælk: "Mælk", uld: "Uld", honning: "Honning", andet: "Andet",
};

export const norm = (s: string) => s.trim().toLocaleLowerCase("da");

export function buildEntries(args: {
  harvest: RawHarvest[];
  animal: RawAnimalLog[];
  plantingCrop: Record<string, string>;   // planting_id -> afgrødenavn
  flockName: Record<string, string>;      // flock_id -> navn
}): ProductionEntry[] {
  const out: ProductionEntry[] = [];
  for (const h of args.harvest) {
    const product = h.product_name?.trim() || (h.planting_id ? args.plantingCrop[h.planting_id] : "") || "Høst";
    const qty = h.quantity_kg ?? 0;
    // Ældre registreringer uden valg: har de en pris, er de solgt
    const use: "eget" | "solgt" = h.use_type === "solgt" || (h.use_type == null && (h.price_per_kg ?? 0) > 0) ? "solgt" : "eget";
    const rawPrice = use === "solgt" ? h.price_per_kg : h.value_per_unit;
    const unitPrice = rawPrice != null ? exVat(rawPrice, h.vat_included) : null;
    out.push({
      id: h.id, source: "harvest", date: h.harvest_date, product, group: product,
      quantity: qty, unit: h.quantity_unit ?? "kg", use, unitPrice,
      amount: qty * (unitPrice ?? 0),
      missingPrice: use === "eget" && !(unitPrice && unitPrice > 0),
      customer: h.sold_to,
    });
  }
  for (const a of args.animal) {
    const product = ANIMAL_LABEL[a.product_type] ?? a.product_type;
    const use: "eget" | "solgt" = a.sold_to_type === "ikke_solgt" || a.sold_to_type == null ? "eget" : "solgt";
    const rawPrice = use === "solgt" ? a.price_per_unit : a.value_per_unit;
    const unitPrice = rawPrice != null ? exVat(rawPrice, a.vat_included) : null;
    out.push({
      id: a.id, source: "animal", date: a.log_date, product,
      group: a.flock_id ? args.flockName[a.flock_id] ?? product : product,
      quantity: a.quantity, unit: a.unit, use, unitPrice,
      amount: a.quantity * (unitPrice ?? 0),
      missingPrice: use === "eget" && !(unitPrice && unitPrice > 0),
      customer: a.sold_to_name,
    });
  }
  return out.sort((x, y) => (x.date < y.date ? 1 : -1));
}

export type RankRow = {
  label: string; ownValue: number; sales: number; costs: number; minutes: number;
  net: number; perHour: number | null;
};

export function buildOverview(args: {
  entries: ProductionEntry[];
  expenses: RawExpense[];
  tasks: RawTask[];
  plantingCrop: Record<string, string>;
  flockName: Record<string, string>;
}) {
  const ownValue = args.entries.filter(e => e.use === "eget").reduce((s, e) => s + e.amount, 0);
  const sales = args.entries.filter(e => e.use === "solgt").reduce((s, e) => s + e.amount, 0);
  // Udgifter knyttet til et opstartsbudget er engangsinvesteringer og holdes uden for drift
  const driftExpenses = args.expenses.filter(e => !e.project_id);
  const startupCosts = args.expenses.filter(e => e.project_id && e.amount_dkk < 0).reduce((s, e) => s + Math.abs(e.amount_dkk), 0);
  const costs = driftExpenses.filter(e => e.amount_dkk < 0).reduce((s, e) => s + Math.abs(e.amount_dkk), 0);
  const subsidies = driftExpenses.filter(e => e.amount_dkk > 0).reduce((s, e) => s + e.amount_dkk, 0);
  const minutes = args.tasks.reduce((s, t) => s + (t.actual_minutes ?? 0), 0);
  const missingPrice = args.entries.filter(e => e.missingPrice).length;

  // Rangering pr. produkt/flok
  const rows = new Map<string, RankRow>();
  const keyOf = new Map<string, string>(); // normaliseret nøgle -> visningsnavn
  function row(label: string) {
    const k = norm(label);
    const display = keyOf.get(k) ?? (keyOf.set(k, label), label);
    let r = rows.get(k);
    if (!r) { r = { label: display, ownValue: 0, sales: 0, costs: 0, minutes: 0, net: 0, perHour: null }; rows.set(k, r); }
    return r;
  }
  for (const e of args.entries) {
    const r = row(e.group);
    if (e.use === "eget") r.ownValue += e.amount; else r.sales += e.amount;
  }
  let sharedCosts = 0;
  for (const x of driftExpenses) {
    if (x.amount_dkk >= 0) continue;
    const label = x.flock_id ? args.flockName[x.flock_id] : x.product_name?.trim();
    if (!label) { sharedCosts += Math.abs(x.amount_dkk); continue; }
    row(label).costs += Math.abs(x.amount_dkk);
  }
  for (const t of args.tasks) {
    const label = t.flock_id ? args.flockName[t.flock_id] : t.bed_planting_id ? args.plantingCrop[t.bed_planting_id] : null;
    if (label && t.actual_minutes) row(label).minutes += t.actual_minutes;
  }
  const ranking = [...rows.values()].map(r => {
    const net = r.ownValue + r.sales - r.costs;
    return { ...r, net, perHour: r.minutes > 0 ? net / (r.minutes / 60) : null };
  }).filter(r => r.ownValue > 0 || r.sales > 0 || r.costs > 0 || r.minutes > 0)
    .sort((a, b) => {
      if (a.perHour !== null && b.perHour !== null) return b.perHour - a.perHour;
      if (a.perHour !== null) return -1;
      if (b.perHour !== null) return 1;
      return b.net - a.net;
    });

  return {
    ownValue, sales, costs, startupCosts, subsidies, minutes, missingPrice, sharedCosts,
    gain: ownValue + sales + subsidies - costs,
    ranking,
  };
}
