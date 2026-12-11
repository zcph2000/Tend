import { calcLayout } from "@/lib/bedPlantingLayout";
import { requiredZoneLengthM, type VarietyOption } from "@/lib/cropPlanning";
import {
  weekMonth, dateToWeek,
  resolveProfile, SEASON_END_OUTDOOR, SEASON_END_TUNNEL, TUNNEL_SHIFT_WEEKS,
  defaultAllowSplit, defaultSowMode,
  type ResolvedProfile, type SowMode,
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
  /** Prioritetsniveau (0 = høj, 1 = mellem, 2 = lav). Afgrøder på samme niveau deler pladsen ligeligt, hvis den ikke rækker. */
  tier?: number;
  /** Id på behovsrækken (afgrøden), når den er delt på flere sorter — bruges til at samle sorterne i visningen */
  groupId?: string;
  /** Hvor mange såninger afgrøden får. Mangler = afgrødens standard (`defaultSowMode`). */
  sowMode?: SowMode;
  /** Må afgrøden dele et bed med andre afgrøder? Mangler = afgrødens standard (`defaultAllowSplit`). */
  allowSplit?: boolean;
};

/** En periode hvor en del af et bed allerede er optaget (fx af en eksisterende plantning) */
export type BusyBlock = {
  fromWeek: number; toWeek: number; startM: number; endM: number;
  /** Afgrøden (behovsrækken), der har lagt blokken — så dens egne sorter kan bruge resten af et bed, den holder af */
  owner?: string;
  /** Resten af et bed, som en afgrøde uden "må deles" holder af til sig selv (ingen plantning står der) */
  reserved?: boolean;
};

export type PlanBed = {
  id: string;
  name: string;
  lengthM: number;
  widthM: number;
  /** Polytunnel — kan dyrkes tidligere/senere og er nødvendig for varmekrævende afgrøder */
  warm: boolean;
  busy: BusyBlock[];
  /** Sektionens navn — bruges til at holde en afgrøde samlet i få nabobede */
  section?: string;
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
  /** Bedareal partiet optager (zonelængde × bedets bredde) */
  areaM2: number;
  /** Afgrøden holder hele bedet af til sig selv (må ikke deles) */
  wholeBed: boolean;
  /** Hele bedets areal */
  bedAreaM2: number;
};

export type ShortfallReason =
  | "plads"        // ikke nok ledig bedplads
  | "tidlig"       // kan ikke høstes så tidligt
  | "sent"         // plantevinduet er lukket / sæsonen er slut
  | "passeret"     // skulle have været sået/plantet før i dag
  | "fordeling"    // partierne passer ikke helt med månedens behov (høsten er jævn, behovet er det ikke)
  | "delt"         // pladsen er delt ligeligt med andre afgrøder på samme prioritetsniveau
  | "ingen-tunnel" // kræver polytunnel, men ingen findes
  | "manuel"       // brugeren har selv sat antallet af planter for en såning, så der lægges ikke flere til
  | "ingen-data";  // mangler udbytte

export type Shortfall = {
  fromWeek: number;
  toWeek: number;
  kg: number;
  reason: ShortfallReason;
  /** Ekstra tal til forklaringen, fx tidligste mulige høstuge */
  detailWeek?: number;
  /** Ved "plads": hvilke bede der var fyldt. Fri jord kan være for tidlig/sent, mens tunnellen er fyldt */
  spaceIn?: "friland" | "tunnel" | "begge";
};

export type CropPlan = {
  demandId: string;
  /** Afgrødens række i behovslisten (fælles for alle dens sorter) */
  groupId: string;
  /** Hvor mange såninger planen bruger (afgrødens standard, hvis brugeren ikke har valgt) */
  sowMode: SowMode;
  /** Om afgrøden må dele bed med andre */
  allowSplit: boolean;
  label: string;
  /** Sorten der er planlagt (en afgrøde kan være delt på flere sorter) */
  varietyName: string;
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
  /** Forventet kg pr. plante (efter sikkerhedsfaktor) — så urealistiske tal er til at få øje på */
  expectedKgPerPlant: number;
};

/** Hvor meget bedplads en afgrøde (alle dens sorter) optager på én gang, og hvornår det er mest */
export function peakFootprint(batches: Batch[]): { areaM2: number; beds: number; week: number } {
  let best = { areaM2: 0, beds: 0, week: 0 };
  for (let w = -10; w <= 60; w++) {
    // Pr. bed: et bed afgrøden holder af til sig selv tæller hele bedet, ellers kun de zoner den bruger
    const perBed = new Map<string, { zones: number; whole: number }>();
    for (const b of batches) {
      if (b.plantWeek <= w && w <= b.harvestToWeek + CLEAR_WEEKS) {
        const x = perBed.get(b.bedId) ?? { zones: 0, whole: 0 };
        x.zones += b.areaM2;
        if (b.wholeBed) x.whole = b.bedAreaM2;
        perBed.set(b.bedId, x);
      }
    }
    let area = 0;
    for (const x of perBed.values()) area += Math.max(x.zones, x.whole);
    if (area > best.areaM2) best = { areaM2: area, beds: perBed.size, week: w };
  }
  return { areaM2: Math.round(best.areaM2 * 10) / 10, beds: best.beds, week: best.week };
}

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
  /** Nøgler (`demandId:plantWeek`) fra opts.plantOverrides, som planen faktisk brugte — resten passer ikke længere */
  appliedOverrides: string[];
};

// ─── Hjælpere ────────────────────────────────────────────────────────────────

const EPS = 0.05;
/** Realistisk udbytte: tab af planter, sygdom, ujævn høst */
export const SAFETY = 0.85;
const MIN_ZONE_M = 0.3;
/** Mindst så stor en del af et partis høstuger skal en ekstra kg kunne bruges, før partiet gøres større */
const MIN_USE_SHARE = 0.4;
/** En afgrøde planlægges aldrig til at høste mere end dette gange behovet (i alt) */
const MAX_SURPLUS_FACTOR = 1.2;
const CLEAR_WEEKS = 1; // ugen hvor bedet ryddes efter høst

export type Ctx = "friland" | "tunnel";

function r1(n: number) { return Math.round(n * 10) / 10; }

export function freeIntervals(bed: PlanBed, fromWeek: number, toWeek: number, ignoreReservedFor?: string): [number, number][] {
  const blocks = bed.busy
    .filter(b => b.fromWeek <= toWeek && b.toWeek >= fromWeek && !(b.reserved && ignoreReservedFor !== undefined && b.owner === ignoreReservedFor))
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

export function windowsFor(profile: ResolvedProfile, ctx: Ctx): [number, number][] {
  return profile.plantWindows.map(([a, b]) =>
    ctx === "tunnel" && !profile.warm ? [a - TUNNEL_SHIFT_WEEKS, b + TUNNEL_SHIFT_WEEKS] : [a, b]
  );
}

export function seasonEnd(ctx: Ctx) {
  return ctx === "tunnel" ? SEASON_END_TUNNEL : SEASON_END_OUTDOOR;
}

/** Står der noget i bedet i perioden, som ikke tilhører denne afgrøde? */
function hasForeignBlock(bed: PlanBed, fromWeek: number, toWeek: number, owner: string): boolean {
  return bed.busy.some(b => b.fromWeek <= toWeek && b.toWeek >= fromWeek && b.owner !== owner);
}

/**
 * Bede til en afgrøde, der ikke må deles: kun bede uden andre afgrøder i perioden. Dem hvor afgrøden allerede står
 * (fx en anden sort) kommer først, så resten af bedet fyldes, derefter bede i de sektioner afgrøden allerede bruger,
 * derefter sektionen med flest ledige bede — så en afgrøde holdes samlet i få nabobede.
 */
function wholeBedOrder(beds: PlanBed[], fromWeek: number, toWeek: number, owner: string): PlanBed[] {
  const free = beds.filter(b => !hasForeignBlock(b, fromWeek, toWeek, owner));
  const overlaps = (b: BusyBlock) => b.fromWeek <= toWeek && b.toWeek >= fromWeek;
  const secOf = (b: PlanBed) => b.section ?? b.id;
  const mySections = new Set(beds.filter(b => b.busy.some(x => x.owner === owner && overlaps(x))).map(secOf));
  const freeInSection = new Map<string, number>();
  for (const b of free) freeInSection.set(secOf(b), (freeInSection.get(secOf(b)) ?? 0) + 1);
  const idx = new Map(beds.map((b, i) => [b.id, i]));
  return [...free].sort((a, b) => {
    const ownA = a.busy.some(x => x.owner === owner && overlaps(x)) ? 0 : 1;
    const ownB = b.busy.some(x => x.owner === owner && overlaps(x)) ? 0 : 1;
    if (ownA !== ownB) return ownA - ownB;
    const secA = mySections.has(secOf(a)) ? 0 : 1, secB = mySections.has(secOf(b)) ? 0 : 1;
    if (secA !== secB) return secA - secB;
    const cntA = freeInSection.get(secOf(a)) ?? 0, cntB = freeInSection.get(secOf(b)) ?? 0;
    if (cntA !== cntB) return cntB - cntA;
    if (secOf(a) !== secOf(b)) return secOf(a) < secOf(b) ? -1 : 1;
    return (idx.get(a.id) ?? 0) - (idx.get(b.id) ?? 0);
  });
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

/**
 * Behovet behandles som et sæsonmål, ikke en ugeplan: skemaet viser hvad restauranten køber hos en
 * grossist, hvor alt kan fås hele året. En afgrøde man selv dyrker høster jævnt over uger, så det samlede
 * kg fordeles jævnt over afgrødens naturlige høstperiode (efter første mulige høst, til sæsonens slutning,
 * begrænset af sortens høstmåneder). Det der ligger udenfor, køber restauranten som hidtil.
 */
export function seasonDemand(
  weeklyKg: Record<number, number>,
  profile: ResolvedProfile,
  variety: { harvest_from_month?: number | null; harvest_to_month?: number | null } | null,
  hasFriland: boolean,
  hasTunnel: boolean,
  opts: { nowWeek: number; year: number }
): Record<number, number> {
  const total = Object.values(weeklyKg).reduce((a, b) => a + b, 0);
  const wkKeys = Object.keys(weeklyKg).map(Number).filter(w => weeklyKg[w] > 0).sort((a, b) => a - b);
  if (total <= 0 || wkKeys.length === 0) return {};
  const ctxs: Ctx[] = profile.warm ? ["tunnel"] : [...(hasFriland ? ["friland" as Ctx] : []), ...(hasTunnel ? ["tunnel" as Ctx] : [])];
  if (ctxs.length === 0) ctxs.push("friland");
  let from = Infinity, to = -Infinity;
  for (const c of ctxs) {
    const ws = windowsFor(profile, c);
    if (ws.length === 0) continue;
    from = Math.min(from, Math.min(...ws.map(([a]) => a)) + profile.startWeeks);
    to = Math.max(to, seasonEnd(c));
  }
  if (variety?.harvest_from_month) {
    const fm = dateToWeek(opts.year, `${opts.year}-${String(variety.harvest_from_month).padStart(2, "0")}-01`);
    const tm = variety.harvest_to_month ?? variety.harvest_from_month;
    const endMonth = tm >= variety.harvest_from_month ? tm : 11;
    const lastDay = new Date(Date.UTC(opts.year, endMonth, 0)).getUTCDate();
    const tw = dateToWeek(opts.year, `${opts.year}-${String(endMonth).padStart(2, "0")}-${lastDay}`);
    if (Number.isFinite(from)) { from = Math.max(from, fm); to = Math.min(to, tw); }
  }
  // Intet kan høstes før der tidligst kan sås/plantes fra nu
  from = Math.max(from, opts.nowWeek + profile.sowLeadWeeks + profile.startWeeks);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) { from = wkKeys[0]; to = wkKeys[wkKeys.length - 1]; }
  const out: Record<number, number> = {};
  const n = to - from + 1;
  for (let w = from; w <= to; w++) out[w] = total / n;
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
  opts: {
    nowWeek: number; year: number;
    /** Andel (0–1) af behovet pr. række, som planen højst må dække — bruges til at dele pladsen */ caps?: Record<string, number>;
    /** Fast antal planter for en bestemt såning: nøgle `demandId:plantWeek`. Uden en nøgle bestemmer planen selv. */ plantOverrides?: Record<string, number>;
  }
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
  const usedOverrides = new Set<string>();
  let batchSeq = 0;

  for (const row of ordered) {
    const v = row.variety;
    const profile = resolveProfile(row.label, v);
    if (row.overrides?.yieldKgPerM2 && row.overrides.yieldKgPerM2 > 0) { profile.yieldKgPerM2 = row.overrides.yieldKgPerM2; profile.sources.yield = "standard"; }
    if (row.overrides?.startWeeks && row.overrides.startWeeks > 0) profile.startWeeks = row.overrides.startWeeks;
    const mode: SowMode = row.sowMode ?? defaultSowMode(profile);
    const allowSplit = row.allowSplit ?? defaultAllowSplit(profile, mode);
    const whole = !allowSplit;
    const group = row.groupId ?? row.id;
    const rowSp = v.row_spacing_cm ?? 60;
    const plantSp = v.plant_spacing_cm ?? 30;
    const yieldPerPlantFull = profile.yieldKgPerM2 * (rowSp / 100) * (plantSp / 100);

    // Restauranten bestiller ujævnt fra uge til uge, men høsten kan ligge til bestillingen —
    // så behovet jævnes ud over ugerne i hver kalendermåned, og dækning måles pr. måned.
    const smooth = seasonDemand(row.weeklyKg, profile, v, work.some(b => !b.warm), hasTunnel, opts);
    const demandWeeks = Object.keys(smooth).map(Number).filter(w => smooth[w] > 0).sort((a, b) => a - b);
    const unmet: Record<number, number> = {};
    for (const w of demandWeeks) unmet[w] = smooth[w];
    const totalDemandKg = demandWeeks.reduce((a, w) => a + smooth[w], 0);
    const capShare = Math.min(1, Math.max(0, opts.caps?.[row.id] ?? 1));
    const surplusFactor = MAX_SURPLUS_FACTOR * capShare;
    const supply: Record<number, number> = {};
    const batches: Batch[] = [];
    const weekReason: Record<number, { reason: ShortfallReason; detailWeek?: number; spaceIn?: Shortfall["spaceIn"] }> = {};

    if (!yieldPerPlantFull || yieldPerPlantFull <= 0) {
      for (const w of demandWeeks) weekReason[w] = { reason: "ingen-data" };
    } else if (profile.warm && !hasTunnel) {
      for (const w of demandWeeks) weekReason[w] = { reason: "ingen-tunnel" };
    } else {
      const contexts: Ctx[] = profile.warm ? ["tunnel"] : (work.some(b => !b.warm) ? ["friland", "tunnel"] : ["tunnel"]);
      const attempted = new Set<number>();

      /**
       * Få såninger: behovsugerne deles i 1–3 sammenhængende perioder, og hver periode får ÉT parti, der dimensioneres til
       * periodens samlede kg og høster over hele perioden — ikke til de travleste uger. Så giver gulerødder én såning i
       * stedet for tre, der overlapper. Salat og lignende bruger den løbende metode nedenfor.
       */
      const roundsPlan = () => {
        const nW = demandWeeks.length;
        // Én såning: ét parti, der høster over hele perioden (højst 30 uger). Få: 2–3 partier.
        const maxSpan = mode === "en" ? 30 : profile.spanWeeks * 3;
        const k = mode === "en" ? 1 : Math.max(1, Math.min(nW, Math.max(nW >= 14 ? 3 : 2, Math.ceil(nW / maxSpan))));
        for (let i = 0; i < k; i++) {
          const blk = demandWeeks.slice(Math.floor((i * nW) / k), Math.floor(((i + 1) * nW) / k));
          if (blk.length === 0) continue;
          const h = blk[0];
          const blkDemand = blk.reduce((a, w) => a + smooth[w], 0);
          const blkUnmet = blk.reduce((a, w) => a + Math.max(0, unmet[w] ?? 0), 0);
          const spanExt = Math.max(profile.spanWeeks, Math.min(blk.length, maxSpan));
          const wantKg = Math.min(blkUnmet, blkDemand * capShare);
          let targetKg = wantKg;
          let failure: { reason: ShortfallReason; detailWeek?: number } | null = null;
          const spaceCtxs: Ctx[] = [];

          for (const ctx of contexts) {
            if (targetKg <= EPS * blk.length) break;
            const bedsForCtx = work.filter(b => (ctx === "tunnel" ? b.warm : !b.warm) && b.lengthM > 0);
            if (bedsForCtx.length === 0) continue;

            const hi: number = h - profile.startWeeks;
            const lo: number = hi - (spanExt - 1);
            const windows = windowsFor(profile, ctx);
            const minPlant = opts.nowWeek + profile.sowLeadWeeks;
            let plantWeek: number | null = null, passed = false;
            const okWeek = (p: number) => windows.some(([a, b]) => p >= a && p <= b);
            for (let p = hi; p >= lo; p--) {
              if (!okWeek(p)) continue;
              if (p < minPlant) { passed = true; continue; }
              plantWeek = p; break;
            }
            // Åbner plantevinduet (eller i dag) først senere end ønsket, plantes i den første tilladte uge, så høsten starter lidt senere
            if (plantWeek === null) {
              for (let p = hi + 1; p <= hi + Math.max(1, blk.length) - 1; p++) {
                if (okWeek(p) && p >= minPlant) { plantWeek = p; break; }
              }
            }
            if (plantWeek === null) {
              const earliestWindow = Math.min(...windows.map(([a]) => a));
              const latestWindow = Math.max(...windows.map(([, b]) => b));
              if (passed) failure = { reason: "passeret", detailWeek: Math.max(hi, minPlant) };
              else if (hi < earliestWindow) failure = { reason: "tidlig", detailWeek: earliestWindow + profile.startWeeks };
              else failure = { reason: "sent", detailWeek: latestWindow + profile.startWeeks };
              continue;
            }
            const harvestFrom: number = plantWeek + profile.startWeeks;
            const end = seasonEnd(ctx);
            const harvestTo = Math.min(harvestFrom + spanExt - 1, end);
            if (harvestTo < harvestFrom) { failure = { reason: "sent", detailWeek: end }; continue; }
            const effSpan = harvestTo - harvestFrom + 1;
            const yieldPerPlant = yieldPerPlantFull * (effSpan / spanExt);
            const occFrom = plantWeek;
            const occTo = harvestTo + CLEAR_WEEKS;

            const candidates = whole ? wholeBedOrder(bedsForCtx, occFrom, occTo, group) : bedsForCtx;
            for (const bed of candidates) {
              if (targetKg <= EPS * effSpan) break;
              const intervals = freeIntervals(bed, occFrom, occTo, whole ? group : undefined).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]));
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
                bed.busy.push({ fromWeek: occFrom, toWeek: occTo, startM: s, endM: r1(s + useM), owner: group });
                if (whole) bed.busy.push({ fromWeek: occFrom, toWeek: occTo, startM: 0, endM: bed.lengthM, owner: group, reserved: true });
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
                  areaM2: r1(useM * bed.widthM),
                  wholeBed: whole,
                  bedAreaM2: r1(bed.lengthM * bed.widthM),
                });
                const perWeek = expectedKg / effSpan;
                for (let kw = harvestFrom; kw <= harvestTo; kw++) {
                  supply[kw] = (supply[kw] ?? 0) + perWeek;
                  if (unmet[kw] !== undefined) unmet[kw] = Math.max(0, unmet[kw] - perWeek);
                }
                targetKg -= expectedKg;
              }
            }
            if (targetKg > Math.max(EPS * effSpan, 0.1 * (wantKg / blk.length) * effSpan)) spaceCtxs.push(ctx);
          }

          const firstHarvest = batches.length > 0 ? Math.min(...batches.map(x => x.harvestFromWeek)) : null;
          for (const w of blk) {
            if ((unmet[w] ?? 0) <= EPS) continue;
            weekReason[w] = spaceCtxs.length > 0
              ? { reason: "plads", spaceIn: spaceCtxs.length > 1 ? "begge" : spaceCtxs[0] }
              : failure ?? (firstHarvest !== null && w < firstHarvest && capShare >= 1
                ? { reason: "tidlig", detailWeek: firstHarvest }
                : { reason: capShare < 1 ? "delt" : "fordeling" });
          }
        }
      };

      if (mode !== "loebende") roundsPlan();
      else for (let guard = 0; guard < 80; guard++) {
        const h: number | undefined = demandWeeks.find(w => unmet[w] > EPS && !attempted.has(w));
        if (h === undefined) break;
        attempted.add(h);
        let manualHit = false;   // en såning med brugerens eget antal blev lagt for denne uge

        let failure: { reason: ShortfallReason; detailWeek?: number } | null = null;
        const spaceCtxs: Ctx[] = [];

        for (const ctx of contexts) {
          if (unmet[h] <= EPS || manualHit) break;
          const bedsForCtx = work.filter(b => (ctx === "tunnel" ? b.warm : !b.warm) && b.lengthM > 0);
          if (bedsForCtx.length === 0) continue;

          // Hvilken uge skal der plantes for at høsten starter i uge h?
          const hi: number = h - profile.startWeeks;
          const lo: number = hi - (profile.spanWeeks - 1);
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

          const harvestFrom: number = plantWeek + profile.startWeeks;
          const end = seasonEnd(ctx);
          const harvestTo = Math.min(plantWeek + profile.startWeeks + profile.spanWeeks - 1, end);
          if (harvestTo < harvestFrom) { failure = { reason: "sent", detailWeek: end }; continue; }
          const effSpan = harvestTo - harvestFrom + 1;
          const spanFactor = effSpan / profile.spanWeeks;

          // Størrelsen: et parti høster jævnt hele perioden, så plantes der mere, bliver der også mere i de uger
          // hvor der ikke er behov. Vi vælger den ugentlige høst r, hvor hver ekstra kg stadig bruges mindst
          // MIN_USE_SHARE af tiden — dvs. mindst så stor en del af ugerne mangler mere end r. Så dækkes en
          // sæsontop uden at hele partiet planlægges efter den ene top (som gav 100+ planter til 82 kg).
          const unmetWeeks = [];
          for (let k = harvestFrom; k <= harvestTo; k++) unmetWeeks.push(Math.max(0, unmet[k] ?? 0));
          unmetWeeks.sort((a, b) => b - a);
          const weeklyTarget = unmetWeeks[Math.max(0, Math.ceil(MIN_USE_SHARE * unmetWeeks.length) - 1)] ?? 0;
          const yieldPerPlant = yieldPerPlantFull * spanFactor;
          // Brugerens eget antal planter for denne såning (kun første gang netop denne såning dukker op)
          const ovKey = `${row.id}:${plantWeek}`;
          const ovRaw = opts.plantOverrides?.[ovKey];
          const fixedN = ovRaw !== undefined && Number.isFinite(ovRaw) && ovRaw >= 1 && !usedOverrides.has(ovKey) ? Math.floor(ovRaw) : null;
          if (fixedN !== null) { usedOverrides.add(ovKey); manualHit = true; }
          let remainingPlants = fixedN ?? 0;
          let targetKg = weeklyTarget * effSpan;
          if (fixedN !== null) {
            targetKg = fixedN * yieldPerPlant * SAFETY;
          } else {
            // Loft: samlet forventet høst må ikke løbe langt fra behovet, uanset hvor ujævnt det ligger
            const producedSoFar = batches.reduce((a, b) => a + b.expectedKg, 0);
            targetKg = Math.min(targetKg, surplusFactor * totalDemandKg - producedSoFar);
            if (targetKg <= EPS * effSpan) {
              failure = failure ?? { reason: capShare < 1 ? "delt" : "fordeling" };
              continue;
            }
          }
          const occFrom = plantWeek;
          const occTo = harvestTo + CLEAR_WEEKS;

          let placedAny = false;
          const done = () => fixedN !== null ? remainingPlants <= 0 : targetKg <= EPS * effSpan;
          for (const bed of (whole ? wholeBedOrder(bedsForCtx, occFrom, occTo, group) : bedsForCtx)) {
            if (done()) break;
            const intervals = freeIntervals(bed, occFrom, occTo, whole ? group : undefined).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]));
            for (const [s, e] of intervals) {
              if (done()) break;
              const avail = e - s;
              if (avail < MIN_ZONE_M) continue;
              let useM: number, plants: number;
              if (fixedN !== null) {
                // Fast antal: fyld rækkerne, til antallet er placeret (kan være et ulige tal, fx 5 i to rækker)
                const rowsN = Math.max(1, Math.floor((bed.widthM * 100) / rowSp));
                const fits = rowsN * Math.floor((avail * 100) / plantSp + 1e-9);
                if (fits <= 0) continue;
                plants = Math.min(remainingPlants, fits);
                const perRow = Math.ceil(plants / rowsN);
                useM = Math.min(Math.ceil(perRow * (plantSp / 100) * 10) / 10, Math.floor(avail * 10) / 10);
              } else {
                const need = requiredZoneLengthM(targetKg / SAFETY, yieldPerPlant, bed.widthM, rowSp, plantSp);
                if (need <= 0) continue;
                useM = Math.floor(Math.min(need, avail) * 10) / 10;
                if (useM < MIN_ZONE_M) continue;
                plants = calcLayout(bed.widthM, { zoneLengthM: useM, rowSpacingCm: rowSp, plantSpacingCm: plantSp }).total;
                if (plants <= 0) continue;
              }
              const expectedKg = plants * yieldPerPlant * SAFETY;

              bed.busy.push({ fromWeek: occFrom, toWeek: occTo, startM: s, endM: r1(s + useM), owner: group });
              if (whole) bed.busy.push({ fromWeek: occFrom, toWeek: occTo, startM: 0, endM: bed.lengthM, owner: group, reserved: true });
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
                areaM2: r1(useM * bed.widthM),
                wholeBed: whole,
                bedAreaM2: r1(bed.lengthM * bed.widthM),
              });
              const perWeek = expectedKg / effSpan;
              for (let k = harvestFrom; k <= harvestTo; k++) {
                supply[k] = (supply[k] ?? 0) + perWeek;
                if (unmet[k] !== undefined) unmet[k] = Math.max(0, unmet[k] - perWeek);
              }
              targetKg -= expectedKg;
              remainingPlants -= plants;
              placedAny = true;
            }
          }
          // Kun pladsmangel hvis det ønskede parti reelt ikke kunne placeres — ikke hvis det blot dækker ujævnt
          if (fixedN !== null ? remainingPlants > 0 : targetKg > Math.max(EPS * effSpan, 0.1 * weeklyTarget * effSpan)) spaceCtxs.push(ctx);
          // En såning med brugerens eget antal står, som den er: ugerne den høster i fyldes ikke op med nye såninger,
          // så en lavere plantetal viser sig som et hul i stedet for at blive skjult af en ekstra såning
          if (fixedN !== null) {
            for (let k = harvestFrom; k <= harvestTo; k++) {
              attempted.add(k);
              if ((unmet[k] ?? 0) > EPS && k !== h) weekReason[k] = { reason: "manuel" };
            }
          }
          void placedAny;
        }

        if (unmet[h] > EPS) {
          // Plads vejer tungest: kunne afgrøden nå at vokse, men bedene var fyldt, er det pladsen der mangler
          if (spaceCtxs.length > 0) {
            weekReason[h] = { reason: "plads", spaceIn: spaceCtxs.length > 1 ? "begge" : spaceCtxs[0] };
          } else weekReason[h] = manualHit ? { reason: "manuel" } : failure ?? { reason: "fordeling" };
        }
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
      const counts = new Map<string, { reason: ShortfallReason; detailWeek?: number; spaceIn?: Shortfall["spaceIn"]; n: number }>();
      for (const w of m.weeks) {
        const wr = weekReason[w];
        if (!wr) continue;
        const key = wr.reason;
        const cur = counts.get(key);
        const mergedSpace = cur?.spaceIn && wr.spaceIn && cur.spaceIn !== wr.spaceIn ? "begge" : (wr.spaceIn ?? cur?.spaceIn);
        counts.set(key, { reason: wr.reason, detailWeek: wr.detailWeek ?? cur?.detailWeek, spaceIn: mergedSpace, n: (cur?.n ?? 0) + 1 });
      }
      const top = [...counts.values()].sort((a, b) => b.n - a.n)[0];
      const r: { reason: ShortfallReason; detailWeek?: number; spaceIn?: Shortfall["spaceIn"] } = top ?? { reason: "fordeling" };
      const from = Math.min(...m.weeks), to = Math.max(...m.weeks);
      const last = shortfalls[shortfalls.length - 1];
      if (last && last.reason === r.reason && from - last.toWeek <= 1) {
        last.toWeek = to; last.kg += miss;
        if (r.detailWeek !== undefined) last.detailWeek = r.detailWeek;
        if (r.spaceIn && last.spaceIn && r.spaceIn !== last.spaceIn) last.spaceIn = "begge";
        else if (r.spaceIn) last.spaceIn = r.spaceIn;
      } else shortfalls.push({ fromWeek: from, toWeek: to, kg: miss, reason: r.reason, detailWeek: r.detailWeek, spaceIn: r.spaceIn });
    }
    for (const s of shortfalls) s.kg = r1(s.kg);

    plans.set(row.id, {
      demandId: row.id,
      groupId: row.groupId ?? row.id,
      sowMode: mode,
      allowSplit,
      label: row.label,
      varietyName: row.variety.name,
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
      expectedKgPerPlant: Math.round(yieldPerPlantFull * SAFETY * 100) / 100,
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
    tradeoffs: explainSpaceTradeoffs(crops, work, new Map(ordered.map((d, i) => [d.id, i]))),
    appliedOverrides: [...usedOverrides],
  };
}

// ─── Ligelig deling af pladsen ───────────────────────────────────────────────

/** Hvor stor en del af en afgrødes behov må mangle på grund af plads, før pladsen regnes for for knap */
const SPACE_TOLERANCE = 0.05;

/**
 * Som planSeason, men afgrøder på samme prioritetsniveau (og samme slags: varmekrævende eller ej) deler
 * pladsen ligeligt, hvis den ikke rækker til dem alle — de dækker samme procent af deres behov. Uden det
 * tog den først planlagte afgrøde al pladsen (70 kg tomater fyldte tunnellen, og 19 kg peber fik 0 %).
 * Højere niveau går stadig forud for lavere, og er pladsen nok, ændres intet.
 */
export function planSeasonFair(
  demand: PlanDemand[],
  beds: PlanBed[],
  opts: { nowWeek: number; year: number; plantOverrides?: Record<string, number> }
): PlanResult {
  const groupKey = (d: PlanDemand) => `${resolveProfile(d.label, d.variety).warm ? 0 : 1}:${d.tier ?? 1}`;
  const keys = [...new Set(demand.map(groupKey))].sort();
  const caps: Record<string, number> = {};
  const shared: { labels: string[]; share: number }[] = [];

  for (const k of keys) {
    const group = demand.filter(d => groupKey(d) === k);
    const labels = [...new Set(group.map(d => d.label))];
    if (labels.length < 2) continue;
    const upTo = demand.filter(d => groupKey(d) <= k);

    const lacksSpace = (share: number) => {
      const c = { ...caps };
      for (const d of group) c[d.id] = share;
      const res = planSeason(upTo, beds, { ...opts, caps: c });
      return group.some(d => {
        const cp = res.crops.find(x => x.demandId === d.id);
        if (!cp || cp.demandKg <= 0) return false;
        const missing = cp.shortfalls.filter(sf => sf.reason === "plads").reduce((a, sf) => a + sf.kg, 0);
        return missing > SPACE_TOLERANCE * cp.demandKg;
      });
    };

    if (!lacksSpace(1)) continue;
    let lo = 0, hi = 1;
    for (let i = 0; i < 9; i++) {
      const mid = (lo + hi) / 2;
      if (lacksSpace(mid)) hi = mid; else lo = mid;
    }
    // Er der næsten ingen plads tilbage (højere niveauer har taget den), deles intet — så er det bare plads-mangel
    if (lo < 0.05) continue;
    for (const d of group) caps[d.id] = lo;
    shared.push({ labels, share: lo });
  }

  const result = planSeason(demand, beds, { ...opts, caps });
  const notes = shared.map(g => {
    const cover = g.labels.map(label => {
      const cs = result.crops.filter(c => c.label === label);
      const dem = cs.reduce((a, c) => a + c.demandKg, 0), sup = cs.reduce((a, c) => a + c.suppliedKg, 0);
      return `${label} ${dem > 0 ? Math.round((sup / dem) * 100) : 0} %`;
    }).join(", ");
    return `Pladsen rækker ikke til alle på samme prioritet, så ${g.labels.join(", ")} deler den ligeligt (dækning: ${cover}). ` +
      `Sæt en af dem til højere prioritet, hvis den skal dækkes først.`;
  });
  return { ...result, tradeoffs: [...notes, ...result.tradeoffs] };
}

// ─── Afvejninger: hvem optager pladsen hvor der mangler? ────────────────────

/**
 * Forklarer pladsmangel. Kun det der reelt kan have taget pladsen tæller: bede afgrøden selv må bruge
 * (varmekrævende kun polytunnel), og afgrøder der blev planlagt FØR den — planlæggeren giver første
 * valg til varmekrævende afgrøder og derefter efter prioritet, så en afgrøde der kommer senere
 * aldrig kan have taget pladsen.
 */
function explainSpaceTradeoffs(crops: CropPlan[], beds: PlanBed[], orderIdx: Map<string, number>): string[] {
  const widthOf = new Map(beds.map(b => [b.id, b.widthM]));
  const out: string[] = [];
  for (const c of crops) {
    const spaceGaps = c.shortfalls.filter(s => s.reason === "plads");
    if (spaceGaps.length === 0) continue;
    const from = Math.min(...spaceGaps.map(s => s.fromWeek));
    const to = Math.max(...spaceGaps.map(s => s.toWeek));
    const kg = r1(spaceGaps.reduce((s, x) => s + x.kg, 0));
    // Hvilke bede var fyldt? Varmekrævende afgrøder kan kun bruge tunnel; andre kan være fyldt i enten eller begge
    const ins = spaceGaps.map(g => g.spaceIn ?? "begge");
    const spaceIn: "friland" | "tunnel" | "begge" = c.profile.warm ? "tunnel" : ins.every(x => x === ins[0]) ? ins[0] : "begge";
    const inScope = (warm: boolean) => spaceIn === "begge" || (spaceIn === "tunnel" ? warm : !warm);
    const eligibleArea = beds.filter(b => inScope(b.warm)).reduce((s, b) => s + b.lengthM * b.widthM, 0);
    const myOrder = orderIdx.get(c.demandId) ?? 0;

    const usageByLabel = new Map<string, number>();
    for (const other of crops) {
      // Andre sorter af samme afgrøde regnes med som afgrøden selv
      const isSelf = other.label === c.label;
      if (!isSelf && (orderIdx.get(other.demandId) ?? 0) > myOrder) continue; // kom senere — kan ikke have taget pladsen
      let sum = 0, n = 0;
      for (let w = from; w <= to; w++) {
        let m2 = 0;
        for (const b of other.batches) {
          if (!inScope(b.warmBed)) continue;
          if (b.plantWeek <= w && w <= b.harvestToWeek + CLEAR_WEEKS) m2 += b.zoneLengthM * (widthOf.get(b.bedId) ?? 1.2);
        }
        sum += m2; n++;
      }
      const avg = n ? sum / n : 0;
      if (avg >= 0.5) {
        const key = isSelf ? `${other.label} selv` : other.label;
        usageByLabel.set(key, (usageByLabel.get(key) ?? 0) + avg);
      }
    }
    const usage = [...usageByLabel].map(([label, m2]) => ({ label, m2 }));
    usage.sort((a, b) => b.m2 - a.m2);
    const top = usage.slice(0, 4).map(u => `${u.label} (${Math.round(u.m2)} m²)`).join(", ");
    const where = spaceIn === "tunnel" ? "polytunnelbedene" : spaceIn === "friland" ? "bedene i fri jord" : "bedene";
    out.push(
      `${c.label} (${c.varietyName}): ${kg} kg kan ikke dækkes, fordi ${where} (${Math.round(eligibleArea)} m²) er fyldt i uge ${from}–${to}` +
      (top ? `. Pladsen bruges af: ${top}.` : ".") +
      (spaceIn === "tunnel"
        ? ` Mere ${c.label.toLowerCase()} kræver mere polytunnel-areal, eller at en af de nævnte fylder mindre.` + (c.profile.warm ? "" : " I fri jord kan den ikke nå at blive høstet i den periode.")
        : ` Mere ${c.label.toLowerCase()} kræver mere areal, eller at en af de nævnte fylder mindre.`)
    );
  }
  return out;
}
