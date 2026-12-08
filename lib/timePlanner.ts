import { calcLayout } from "@/lib/bedPlantingLayout";
import { requiredZoneLengthM, type VarietyOption } from "@/lib/cropPlanning";
import {
  weekMonth,
  resolveProfile, SEASON_END_OUTDOOR, SEASON_END_TUNNEL, TUNNEL_SHIFT_WEEKS,
  type ResolvedProfile,
} from "@/lib/cropTiming";

// ─── Typer ───────────────────────────────────────────────────────────────────

export type PlanDemand = {
  id: string;
  /** Navnet i behovslisten, fx "Spidskål" — bruges som afgrødenavn på plantningen */
  label: string;
  variety: VarietyOption;
  /** kg pr. uge (ugenummer relativt til planlægningsåret) */
  weeklyKg: Record<number, number>;
  /** 1 = vigtigst. Højere prioritet får første valg af bedpladsen */
  priority: number;
  /** Brugerens egne rettelser af databasens/standardens tal */
  overrides?: { yieldKgPerM2?: number; startWeeks?: number };
};

/** En periode hvor en del af et bed allerede er optaget (fx af en eksisterende plantning) */
export type BusyBlock = { fromWeek: number; toWeek: number; startM: number; endM: number };

export type PlanBed = {
  id: string;
  name: string;
  lengthM: number;
  widthM: number;
  /** Polytunnel — kan dyrkes tidligere/senere og er nødvendig for varmekrævende afgrøder */
  warm: boolean;
  busy: BusyBlock[];
};

export type Batch = {
  id: string;
  demandId: string;
  bedId: string;
  bedName: string;
  offsetM: number;
  zoneLengthM: number;
  plants: number;
  /** Uge for såning (forspiring eller direkte) */
  sowWeek: number;
  /** Uge for udplantning (= sowWeek ved direkte såning) */
  plantWeek: number;
  harvestFromWeek: number;
  harvestToWeek: number;
  expectedKg: number;
  warmBed: boolean;
};

export type ShortfallReason =
  | "plads"        // ikke nok ledig bedplads
  | "tidlig"       // kan ikke høstes så tidligt
  | "sent"         // plantevinduet er lukket / sæsonen er slut
  | "passeret"     // skulle have været sået/plantet før i dag
  | "ingen-tunnel" // kræver polytunnel, men ingen findes
  | "ingen-data";  // mangler udbytte

export type Shortfall = {
  fromWeek: number;
  toWeek: number;
  kg: number;
  reason: ShortfallReason;
  /** Ekstra tal til forklaringen, fx tidligste mulige høstuge */
  detailWeek?: number;
};

export type CropPlan = {
  demandId: string;
  label: string;
  priority: number;
  profile: ResolvedProfile;
  demandKg: number;
  suppliedKg: number;
  surplusKg: number;
  coveragePct: number;
  batches: Batch[];
  shortfalls: Shortfall[];
  weekly: { week: number; demand: number; supply: number }[];
  areaM2: number;
  plants: number;
};

export type PlanResult = {
  crops: CropPlan[];
  totalDemandKg: number;
  totalSuppliedKg: number;
  areaAvailableM2: number;
  /** Højeste samtidige belægning af bedarealet (0–1) */
  peakUtilization: number;
  peakUtilizationWeek: number;
  /** Forklaringer på hvor pladsen blev brugt, når noget ikke kunne dækkes */
  tradeoffs: string[];
};

// ─── Hjælpere ────────────────────────────────────────────────────────────────

const EPS = 0.05;
/** Realistisk udbytte: tab af planter, sygdom, ujævn høst */
export const SAFETY = 0.85;
const MIN_ZONE_M = 0.3;
const CLEAR_WEEKS = 1; // ugen hvor bedet ryddes efter høst

type Ctx = "friland" | "tunnel";

function r1(n: number) { return Math.round(n * 10) / 10; }

function freeIntervals(bed: PlanBed, fromWeek: number, toWeek: number): [number, number][] {
  const blocks = bed.busy
    .filter(b => b.fromWeek <= toWeek && b.toWeek >= fromWeek)
    .map(b => [b.startM, b.endM] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  const free: [number, number][] = [];
  let cursor = 0;
  for (const [s, e] of blocks) {
    if (s > cursor + 0.05) free.push([r1(cursor), r1(s)]);
    cursor = Math.max(cursor, e);
  }
  if (cursor < bed.lengthM - 0.05) free.push([r1(cursor), r1(bed.lengthM)]);
  return free;
}

function windowsFor(profile: ResolvedProfile, ctx: Ctx): [number, number][] {
  return profile.plantWindows.map(([a, b]) =>
    ctx === "tunnel" && !profile.warm ? [a - TUNNEL_SHIFT_WEEKS, b + TUNNEL_SHIFT_WEEKS] : [a, b]
  );
}

function seasonEnd(ctx: Ctx) {
  return ctx === "tunnel" ? SEASON_END_TUNNEL : SEASON_END_OUTDOOR;
}

/** Jævner et ugeforløb ud, så hver kalendermåneds behov fordeles ligeligt på månedens uger. */
export function smoothByMonth(weeklyKg: Record<number, number>, year: number): Record<number, number> {
  const monthOf = (w: number) => weekMonth(year, w) + (w > 52 ? 12 : w < 1 ? -12 : 0);
  const sums = new Map<number, number>();
  for (const [w, kg] of Object.entries(weeklyKg)) sums.set(monthOf(Number(w)), (sums.get(monthOf(Number(w))) ?? 0) + kg);
  const out: Record<number, number> = {};
  for (let w = -12; w <= 64; w++) {
    const m = monthOf(w);
    const sum = sums.get(m);
    if (!sum) continue;
    let n = 0;
    for (let x = -12; x <= 64; x++) if (monthOf(x) === m) n++;
    out[w] = sum / n;
  }
  return out;
}

// ─── Planlæggeren ────────────────────────────────────────────────────────────

/**
 * Tidsbaseret sæsonplan. For hver afgrøde (varmekrævende først, derefter efter prioritet)
 * gennemgås ugerne med behov i rækkefølge; manglende dækning i en uge udløser et nyt parti
 * (succession), som sås/plantes så høsten begynder i netop den uge, og som får plads i et
 * bed der er frit i hele partiets levetid. Når pladsen er brugt, eller plantevinduet ikke
 * passer, registreres hullet med årsag — der gættes aldrig.
 */
export function planSeason(
  demand: PlanDemand[],
  beds: PlanBed[],
  opts: { nowWeek: number; year: number }
): PlanResult {
  // Arbejdskopi af bedene, så kaldets egne data ikke ændres
  const work: PlanBed[] = beds.map(b => ({ ...b, busy: b.busy.map(x => ({ ...x })) }));
  const hasTunnel = work.some(b => b.warm);

  const ordered = [...demand].sort((a, b) => {
    const wa = resolveProfile(a.label, a.variety).warm ? 0 : 1;
    const wb = resolveProfile(b.label, b.variety).warm ? 0 : 1;
    return wa - wb || a.priority - b.priority;
  });

  const plans = new Map<string, CropPlan>();
  let batchSeq = 0;

  for (const row of ordered) {
    const v = row.variety;
    const profile = resolveProfile(row.label, v);
    if (row.overrides?.yieldKgPerM2 && row.overrides.yieldKgPerM2 > 0) { profile.yieldKgPerM2 = row.overrides.yieldKgPerM2; profile.sources.yield = "standard"; }
    if (row.overrides?.startWeeks && row.overrides.startWeeks > 0) profile.startWeeks = row.overrides.startWeeks;
    const rowSp = v.row_spacing_cm ?? 60;
    const plantSp = v.plant_spacing_cm ?? 30;
    const yieldPerPlantFull = profile.yieldKgPerM2 * (rowSp / 100) * (plantSp / 100);

    // Restauranten bestiller ujævnt fra uge til uge, men høsten kan ligge til bestillingen —
    // så behovet jævnes ud over ugerne i hver kalendermåned, og dækning måles pr. måned.
    const smooth = smoothByMonth(row.weeklyKg, opts.year);
    const demandWeeks = Object.keys(smooth).map(Number).filter(w => smooth[w] > 0).sort((a, b) => a - b);
    const unmet: Record<number, number> = {};
    for (const w of demandWeeks) unmet[w] = smooth[w];
    const supply: Record<number, number> = {};
    const batches: Batch[] = [];
    const weekReason: Record<number, { reason: ShortfallReason; detailWeek?: number }> = {};

    if (!yieldPerPlantFull || yieldPerPlantFull <= 0) {
      for (const w of demandWeeks) weekReason[w] = { reason: "ingen-data" };
    } else if (profile.warm && !hasTunnel) {
      for (const w of demandWeeks) weekReason[w] = { reason: "ingen-tunnel" };
    } else {
      const contexts: Ctx[] = profile.warm ? ["tunnel"] : (work.some(b => !b.warm) ? ["friland", "tunnel"] : ["tunnel"]);
      const attempted = new Set<number>();

      for (let guard = 0; guard < 80; guard++) {
        const h = demandWeeks.find(w => unmet[w] > EPS && !attempted.has(w));
        if (h === undefined) break;
        attempted.add(h);

        let failure: { reason: ShortfallReason; detailWeek?: number } | null = null;

        for (const ctx of contexts) {
          if (unmet[h] <= EPS) break;
          const bedsForCtx = work.filter(b => (ctx === "tunnel" ? b.warm : !b.warm) && b.lengthM > 0);
          if (bedsForCtx.length === 0) continue;

          // Hvilken uge skal der plantes for at høsten starter i uge h?
          const hi = h - profile.startWeeks;
          const lo = hi - (profile.spanWeeks - 1);
          const windows = windowsFor(profile, ctx);
          const minPlant = opts.nowWeek + profile.sowLeadWeeks;
          let plantWeek: number | null = null;
          let tooLate = false, passed = false;
          for (let p = hi; p >= lo; p--) {
            if (!windows.some(([a, b]) => p >= a && p <= b)) continue;
            if (p < minPlant) { passed = true; continue; }
            plantWeek = p; break;
          }
          if (plantWeek === null) {
            const earliestWindow = Math.min(...windows.map(([a]) => a));
            const latestWindow = Math.max(...windows.map(([, b]) => b));
            if (passed) failure = { reason: "passeret", detailWeek: Math.max(hi, minPlant) };
            else if (hi < earliestWindow) failure = { reason: "tidlig", detailWeek: earliestWindow + profile.startWeeks };
            else { tooLate = true; failure = { reason: "sent", detailWeek: latestWindow + profile.startWeeks }; }
            void tooLate;
            continue;
          }

          const harvestFrom = plantWeek + profile.startWeeks;
          const end = seasonEnd(ctx);
          const harvestTo = Math.min(plantWeek + profile.startWeeks + profile.spanWeeks - 1, end);
          if (harvestTo < harvestFrom) { failure = { reason: "sent", detailWeek: end }; continue; }
          const effSpan = harvestTo - harvestFrom + 1;
          const spanFactor = effSpan / profile.spanWeeks;

          // Målet: dæk behovet i hele partiets høstperiode, og mindst det der mangler i uge h
          let total = 0;
          for (let k = harvestFrom; k <= harvestTo; k++) total += Math.max(0, unmet[k] ?? 0);
          const weeklyTarget = total / effSpan;
          let targetKg = weeklyTarget * effSpan;
          const yieldPerPlant = yieldPerPlantFull * spanFactor;
          const occFrom = plantWeek;
          const occTo = harvestTo + CLEAR_WEEKS;

          let placedAny = false;
          for (const bed of bedsForCtx) {
            if (targetKg <= EPS * effSpan) break;
            const intervals = freeIntervals(bed, occFrom, occTo).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]));
            for (const [s, e] of intervals) {
              if (targetKg <= EPS * effSpan) break;
              const avail = e - s;
              if (avail < MIN_ZONE_M) continue;
              const need = requiredZoneLengthM(targetKg / SAFETY, yieldPerPlant, bed.widthM, rowSp, plantSp);
              if (need <= 0) continue;
              const useM = Math.floor(Math.min(need, avail) * 10) / 10;
              if (useM < MIN_ZONE_M) continue;
              const plants = calcLayout(bed.widthM, { zoneLengthM: useM, rowSpacingCm: rowSp, plantSpacingCm: plantSp }).total;
              if (plants <= 0) continue;
              const expectedKg = plants * yieldPerPlant * SAFETY;

              bed.busy.push({ fromWeek: occFrom, toWeek: occTo, startM: s, endM: r1(s + useM) });
              batches.push({
                id: `b${++batchSeq}`,
                demandId: row.id,
                bedId: bed.id, bedName: bed.name,
                offsetM: s, zoneLengthM: useM, plants,
                sowWeek: plantWeek - profile.sowLeadWeeks,
                plantWeek,
                harvestFromWeek: harvestFrom, harvestToWeek: harvestTo,
                expectedKg: r1(expectedKg),
                warmBed: bed.warm,
              });
              const perWeek = expectedKg / effSpan;
              for (let k = harvestFrom; k <= harvestTo; k++) {
                supply[k] = (supply[k] ?? 0) + perWeek;
                if (unmet[k] !== undefined) unmet[k] = Math.max(0, unmet[k] - perWeek);
              }
              targetKg -= expectedKg;
              placedAny = true;
            }
          }
          if (unmet[h] > EPS) failure = { reason: "plads" };
          else failure = null;
          void placedAny;
        }

        if (unmet[h] > EPS && failure) weekReason[h] = failure;
        else if (unmet[h] > EPS) weekReason[h] = { reason: "plads" };
      }
    }

    // Resultat for afgrøden — dækning måles pr. kalendermåned (se smoothByMonth)
    const weeksAll = [...new Set([...demandWeeks, ...Object.keys(supply).map(Number)])].sort((a, b) => a - b);
    const weekly = weeksAll.map(w => ({ week: w, demand: smooth[w] ?? 0, supply: supply[w] ?? 0 }));
    const monthOf = (w: number) => weekMonth(opts.year, w) + (w > 52 ? 12 : w < 1 ? -12 : 0);
    const months = new Map<number, { demand: number; supply: number; weeks: number[] }>();
    for (const x of weekly) {
      const m = months.get(monthOf(x.week)) ?? { demand: 0, supply: 0, weeks: [] };
      m.demand += x.demand; m.supply += x.supply; m.weeks.push(x.week);
      months.set(monthOf(x.week), m);
    }
    let demandKg = 0, suppliedKg = 0, surplusKg = 0;
    const shortfalls: Shortfall[] = [];
    for (const [, m] of [...months.entries()].sort((a, b) => a[0] - b[0])) {
      demandKg += m.demand;
      suppliedKg += Math.min(m.supply, m.demand);
      surplusKg += Math.max(0, m.supply - m.demand);
      const miss = m.demand - Math.min(m.supply, m.demand);
      if (miss <= 0.1 || m.demand <= 0) continue;
      // Årsag: den der oftest blev registreret på månedens uger (plads er standard)
      const counts = new Map<string, { reason: ShortfallReason; detailWeek?: number; n: number }>();
      for (const w of m.weeks) {
        const wr = weekReason[w];
        if (!wr) continue;
        const key = wr.reason;
        const cur = counts.get(key);
        counts.set(key, { reason: wr.reason, detailWeek: wr.detailWeek ?? cur?.detailWeek, n: (cur?.n ?? 0) + 1 });
      }
      const top = [...counts.values()].sort((a, b) => b.n - a.n)[0];
      const r = top ?? { reason: "plads" as ShortfallReason, detailWeek: undefined };
      const from = Math.min(...m.weeks), to = Math.max(...m.weeks);
      const last = shortfalls[shortfalls.length - 1];
      if (last && last.reason === r.reason && from - last.toWeek <= 1) {
        last.toWeek = to; last.kg += miss;
        if (r.detailWeek !== undefined) last.detailWeek = r.detailWeek;
      } else shortfalls.push({ fromWeek: from, toWeek: to, kg: miss, reason: r.reason, detailWeek: r.detailWeek });
    }
    for (const s of shortfalls) s.kg = r1(s.kg);

    plans.set(row.id, {
      demandId: row.id,
      label: row.label,
      priority: row.priority,
      profile,
      demandKg: r1(demandKg),
      suppliedKg: r1(suppliedKg),
      surplusKg: r1(surplusKg),
      coveragePct: demandKg > 0 ? Math.round((suppliedKg / demandKg) * 100) : 100,
      batches,
      shortfalls,
      weekly: weekly.map(x => ({ week: x.week, demand: r1(x.demand), supply: r1(x.supply) })),
      areaM2: r1(batches.reduce((s, b) => s + b.zoneLengthM * (work.find(x => x.id === b.bedId)?.widthM ?? 1.2), 0)),
      plants: batches.reduce((s, b) => s + b.plants, 0),
    });
  }

  const crops = demand.map(d => plans.get(d.id)!).filter(Boolean);
  const areaAvailableM2 = r1(work.reduce((s, b) => s + b.lengthM * b.widthM, 0));

  // Belægning pr. uge: hvor stor en del af bedarealet er i brug (kun planens egne partier)
  const widthOf = new Map(work.map(b => [b.id, b.widthM]));
  let peak = 0, peakWeek = 0;
  for (let w = -10; w <= 60; w++) {
    let used = 0;
    for (const c of crops) for (const b of c.batches) {
      if (b.plantWeek <= w && w <= b.harvestToWeek + CLEAR_WEEKS) used += b.zoneLengthM * (widthOf.get(b.bedId) ?? 1.2);
    }
    const u = areaAvailableM2 > 0 ? used / areaAvailableM2 : 0;
    if (u > peak) { peak = u; peakWeek = w; }
  }

  return {
    crops,
    totalDemandKg: r1(crops.reduce((s, c) => s + c.demandKg, 0)),
    totalSuppliedKg: r1(crops.reduce((s, c) => s + c.suppliedKg, 0)),
    areaAvailableM2,
    peakUtilization: peak,
    peakUtilizationWeek: peakWeek,
    tradeoffs: explainSpaceTradeoffs(crops, widthOf, areaAvailableM2),
  };
}

// ─── Afvejninger: hvem optager pladsen hvor der mangler? ────────────────────

function explainSpaceTradeoffs(crops: CropPlan[], widthOf: Map<string, number>, areaTotal: number): string[] {
  const out: string[] = [];
  for (const c of crops) {
    const spaceGaps = c.shortfalls.filter(s => s.reason === "plads");
    if (spaceGaps.length === 0) continue;
    const from = Math.min(...spaceGaps.map(s => s.fromWeek));
    const to = Math.max(...spaceGaps.map(s => s.toWeek));
    const kg = r1(spaceGaps.reduce((s, x) => s + x.kg, 0));
    const usage: { label: string; m2: number }[] = [];
    for (const other of crops) {
      if (other.demandId === c.demandId) continue;
      let sum = 0, n = 0;
      for (let w = from; w <= to; w++) {
        let m2 = 0;
        for (const b of other.batches) {
          if (b.plantWeek <= w && w <= b.harvestToWeek + CLEAR_WEEKS) m2 += b.zoneLengthM * (widthOf.get(b.bedId) ?? 1.2);
        }
        sum += m2; n++;
      }
      const avg = n ? sum / n : 0;
      if (avg >= 0.5) usage.push({ label: other.label, m2: avg });
    }
    usage.sort((a, b) => b.m2 - a.m2);
    const top = usage.slice(0, 4).map(u => `${u.label} (${Math.round(u.m2)} m²)`).join(", ");
    out.push(
      `${c.label}: ${kg} kg kan ikke dækkes, fordi bedene er fyldt i uge ${from}–${to}` +
      (top ? `. Pladsen bruges af: ${top}.` : ".") +
      ` Vil du have mere ${c.label.toLowerCase()}, skal en af disse fylde mindre — eller du skal have mere dyrkningsareal (samlet ${Math.round(areaTotal)} m²).`
    );
  }
  return out;
}
