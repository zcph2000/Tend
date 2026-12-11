import { HARVEST_DAYS_FROM_TRANSPLANT, YIELD_KG_PER_PLANT } from "@/lib/companionPlants";
import type { VarietyOption } from "@/lib/cropPlanning";
import { stem } from "@/lib/bulkDemand";

// ─── Uge-regning ────────────────────────────────────────────────────────────
// Tidsplanlæggeren regner i hele uger. Ugenummer 1 = ISO-uge 1 i planlægningsåret.
// Uger ≤ 0 ligger i året før (fx 0 = uge 52 sidste år) — bruges til efterårsplantet
// hvidløg. Uger > 52 ligger i året efter.

function utcDate(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m, d));
}

/** Mandag i uge `week` af planlægningsåret (ISO-uge 1 = ugen med 4. januar). */
export function weekStartDate(year: number, week: number): string {
  const jan4 = utcDate(year, 0, 4);
  const dow = (jan4.getUTCDay() + 6) % 7; // 0 = mandag
  const mondayWeek1 = utcDate(year, 0, 4 - dow);
  const d = new Date(mondayWeek1.getTime() + (week - 1) * 7 * 86400000);
  return d.toISOString().slice(0, 10);
}

/** Ugenummer (relativt til `year`) for en dato — kan blive ≤ 0 eller > 52 uden for året. */
export function dateToWeek(year: number, isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  const t = utcDate(y, m - 1, d).getTime();
  const jan4 = utcDate(year, 0, 4);
  const dow = (jan4.getUTCDay() + 6) % 7;
  const mondayWeek1 = utcDate(year, 0, 4 - dow).getTime();
  return Math.floor((t - mondayWeek1) / (7 * 86400000)) + 1;
}

/** Kalendermåned (1–12) som ugen hører til — regnet efter ugens torsdag, som ISO-uger gør. */
export function weekMonth(year: number, week: number): number {
  const thursday = new Date(new Date(weekStartDate(year, week) + "T00:00:00Z").getTime() + 3 * 86400000);
  return thursday.getUTCMonth() + 1;
}

/** Fx "uge 14" eller "uge 48 (året før)". */
export function weekLabel(week: number): string {
  if (week <= 0) return `uge ${52 + week} (året før)`;
  if (week > 52) return `uge ${week - 52} (året efter)`;
  return `uge ${week}`;
}

// ─── Afgrødeprofiler ────────────────────────────────────────────────────────

export type PlantWindow = [number, number]; // første–sidste uge man kan plante/så

export type CropProfile = {
  /** Så direkte i bedet, eller forspir og udplant */
  method: "direkte" | "udplantning";
  /** Uger fra såning til udplantning (0 ved direkte såning) */
  sowLeadWeeks: number;
  /** Uger fra udplantning/såning i bedet til første høst */
  startWeeks: number;
  /** Hvor mange uger der kan høstes fra ét parti */
  spanWeeks: number;
  /** kg pr. m² bed over hele afgrødens levetid */
  yieldKgPerM2: number;
  /** Uger (relativt til planlægningsåret) hvor der kan plantes/sås udenfor */
  plantWindows: PlantWindow[];
  /** Kræver varme — kun polytunnel */
  warm?: boolean;
  /** Flerårig: står i bedet hele sæsonen */
  perennial?: boolean;
  /** Profilen er kendt præcist; sortens egne tal i databasen må ikke tilsidesætte tiden */
  lockTiming?: boolean;
  note?: string;
};

export const SEASON_END_OUTDOOR = 44; // sidste høstuge i fri jord (slut oktober)
export const SEASON_END_TUNNEL = 49;  // sidste høstuge i polytunnel
export const TUNNEL_SHIFT_WEEKS = 4;  // tunnel starter/slutter 4 uger før/efter fri jord

// Standardværdier for dansk klima, kystnær Sjælland. Kan tilsidesættes af sortens
// egne tal i databasen (se resolveProfile). NØGLER er små bogstaver; en
// afgrøde slås først op på sit navn i behovslisten (fx "ærteskud"), derefter på artens navn.
const P = (p: CropProfile) => p;
export const PROFILES: Record<string, CropProfile> = {
  // Natskygger og græskarfamilie — polytunnel
  tomat:       P({ method: "udplantning", sowLeadWeeks: 7, startWeeks: 9,  spanWeeks: 12, yieldKgPerM2: 4.5, plantWindows: [[18, 23]], warm: true }),
  agurk:       P({ method: "udplantning", sowLeadWeeks: 4, startWeeks: 7,  spanWeeks: 10, yieldKgPerM2: 5.0, plantWindows: [[18, 26]], warm: true }),
  skoleagurk:  P({ method: "udplantning", sowLeadWeeks: 4, startWeeks: 7,  spanWeeks: 10, yieldKgPerM2: 4.0, plantWindows: [[18, 26]], warm: true, lockTiming: true }),
  aubergine:   P({ method: "udplantning", sowLeadWeeks: 8, startWeeks: 11, spanWeeks: 8,  yieldKgPerM2: 3.0, plantWindows: [[19, 23]], warm: true }),
  peberfrugt:  P({ method: "udplantning", sowLeadWeeks: 9, startWeeks: 10, spanWeeks: 9,  yieldKgPerM2: 2.5, plantWindows: [[19, 23]], warm: true }),
  chili:       P({ method: "udplantning", sowLeadWeeks: 9, startWeeks: 11, spanWeeks: 9,  yieldKgPerM2: 1.8, plantWindows: [[19, 23]], warm: true }),
  basilikum:   P({ method: "udplantning", sowLeadWeeks: 5, startWeeks: 7,  spanWeeks: 10, yieldKgPerM2: 1.5, plantWindows: [[19, 26]], warm: true }),

  // Blade
  salat:       P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 9,  spanWeeks: 4,  yieldKgPerM2: 2.0, plantWindows: [[11, 34]] }),
  spinat:      P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 6,  spanWeeks: 4,  yieldKgPerM2: 1.0, plantWindows: [[10, 18], [33, 38]] }),
  babyspinat:  P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 4,  spanWeeks: 3,  yieldKgPerM2: 0.8, plantWindows: [[10, 20], [32, 38]], lockTiming: true }),
  "mangold/bladbede": P({ method: "direkte", sowLeadWeeks: 0, startWeeks: 8, spanWeeks: 14, yieldKgPerM2: 2.0, plantWindows: [[13, 28]] }),
  grønkål:     P({ method: "udplantning", sowLeadWeeks: 5, startWeeks: 10, spanWeeks: 14, yieldKgPerM2: 1.6, plantWindows: [[14, 28]] }),
  ærteskud:    P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 4,  spanWeeks: 4,  yieldKgPerM2: 1.8, plantWindows: [[10, 36]], lockTiming: true }),

  // Rødder
  radise:      P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 4,  spanWeeks: 3,  yieldKgPerM2: 1.0, plantWindows: [[12, 38]] }),
  rucola:      P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 6,  spanWeeks: 3,  yieldKgPerM2: 1.0, plantWindows: [[12, 36]] }),
  mizuna:      P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 5,  spanWeeks: 3,  yieldKgPerM2: 1.5, plantWindows: [[12, 36]] }),
  feldsalat:   P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 10, spanWeeks: 8,  yieldKgPerM2: 1.5, plantWindows: [[33, 38]], note: "Efterårs- og vinterafgrøde — høst fra oktober" }),
  gulerod:     P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 12, spanWeeks: 6,  yieldKgPerM2: 3.8, plantWindows: [[15, 27]] }),
  rødbede:     P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 9,  spanWeeks: 5,  yieldKgPerM2: 2.6, plantWindows: [[16, 30]] }),
  pastinak:    P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 20, spanWeeks: 12, yieldKgPerM2: 3.0, plantWindows: [[12, 20]] }),
  knoldselleri:P({ method: "udplantning", sowLeadWeeks: 10, startWeeks: 18, spanWeeks: 6, yieldKgPerM2: 3.0, plantWindows: [[19, 23]] }),
  kartoffel:   P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 14, spanWeeks: 4,  yieldKgPerM2: 4.3, plantWindows: [[14, 19]] }),
  jordskokker: P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 30, spanWeeks: 12, yieldKgPerM2: 4.5, plantWindows: [[12, 18]] }),

  // Løg
  løg:         P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 18, spanWeeks: 3,  yieldKgPerM2: 4.5, plantWindows: [[12, 18]] }),
  rødløg:      P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 18, spanWeeks: 3,  yieldKgPerM2: 4.0, plantWindows: [[12, 18]], lockTiming: true }),
  hvidløg:     P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 36, spanWeeks: 3,  yieldKgPerM2: 1.5, plantWindows: [[-12, -8]], lockTiming: true, note: "Sættes i oktober året før" }),
  porrer:      P({ method: "udplantning", sowLeadWeeks: 10, startWeeks: 20, spanWeeks: 12, yieldKgPerM2: 3.5, plantWindows: [[17, 25]] }),
  skalotteløg: P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 16, spanWeeks: 3,  yieldKgPerM2: 3.8, plantWindows: [[12, 18]] }),
  forårsløg:   P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 9,  spanWeeks: 6,  yieldKgPerM2: 1.8, plantWindows: [[12, 30]] }),

  // Kål
  hvidkål:     P({ method: "udplantning", sowLeadWeeks: 5, startWeeks: 12, spanWeeks: 4,  yieldKgPerM2: 3.9, plantWindows: [[14, 26]] }),
  spidskål:    P({ method: "udplantning", sowLeadWeeks: 5, startWeeks: 9,  spanWeeks: 4,  yieldKgPerM2: 3.5, plantWindows: [[12, 30]], lockTiming: true }),
  "glaskål (knudekål)": P({ method: "udplantning", sowLeadWeeks: 4, startWeeks: 6, spanWeeks: 4, yieldKgPerM2: 3.0, plantWindows: [[12, 32]] }),
  broccoli:    P({ method: "udplantning", sowLeadWeeks: 5, startWeeks: 10, spanWeeks: 4,  yieldKgPerM2: 2.8, plantWindows: [[14, 28]] }),
  fennikel:    P({ method: "udplantning", sowLeadWeeks: 4, startWeeks: 10, spanWeeks: 4,  yieldKgPerM2: 3.0, plantWindows: [[16, 30]] }),

  // Ærter, bønner, bær
  ært:         P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 12, spanWeeks: 4,  yieldKgPerM2: 1.0, plantWindows: [[10, 20]] }),
  bønne:       P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 9,  spanWeeks: 5,  yieldKgPerM2: 2.8, plantWindows: [[20, 26]] }),
  jordbær:     P({ method: "udplantning", sowLeadWeeks: 0, startWeeks: 10, spanWeeks: 5,  yieldKgPerM2: 0.8, plantWindows: [[13, 19]], perennial: true, note: "Første års udbytte er lavt" }),
  rabarber:    P({ method: "udplantning", sowLeadWeeks: 0, startWeeks: 52, spanWeeks: 8,  yieldKgPerM2: 3.0, plantWindows: [[10, 14]], perennial: true, note: "Giver først høst året efter plantning" }),

  // Urter
  mynthe:      P({ method: "udplantning", sowLeadWeeks: 0, startWeeks: 8,  spanWeeks: 28, yieldKgPerM2: 2.0, plantWindows: [[14, 24]], perennial: true }),
  salvie:      P({ method: "udplantning", sowLeadWeeks: 0, startWeeks: 10, spanWeeks: 26, yieldKgPerM2: 1.0, plantWindows: [[14, 24]], perennial: true }),
  timian:      P({ method: "udplantning", sowLeadWeeks: 0, startWeeks: 10, spanWeeks: 26, yieldKgPerM2: 0.8, plantWindows: [[14, 24]], perennial: true }),
  purløg:      P({ method: "udplantning", sowLeadWeeks: 0, startWeeks: 8,  spanWeeks: 24, yieldKgPerM2: 1.5, plantWindows: [[12, 22]], perennial: true }),
  løvstikke:   P({ method: "udplantning", sowLeadWeeks: 0, startWeeks: 10, spanWeeks: 26, yieldKgPerM2: 2.0, plantWindows: [[14, 22]], perennial: true }),
  persille:    P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 12, spanWeeks: 18, yieldKgPerM2: 1.6, plantWindows: [[13, 26]] }),
  koriander:   P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 6,  spanWeeks: 5,  yieldKgPerM2: 0.4, plantWindows: [[12, 34]] }),
  dild:        P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 7,  spanWeeks: 5,  yieldKgPerM2: 0.5, plantWindows: [[14, 32]] }),

  // Snit- og spiselige blomster
  tagetes:     P({ method: "udplantning", sowLeadWeeks: 6, startWeeks: 9,  spanWeeks: 12, yieldKgPerM2: 0.6, plantWindows: [[19, 24]] }),
  hjulkrone:   P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 8,  spanWeeks: 12, yieldKgPerM2: 0.4, plantWindows: [[17, 26]] }),
  løvemund:    P({ method: "udplantning", sowLeadWeeks: 8, startWeeks: 10, spanWeeks: 12, yieldKgPerM2: 0.6, plantWindows: [[19, 24]] }),
  lavendel:    P({ method: "udplantning", sowLeadWeeks: 0, startWeeks: 12, spanWeeks: 6,  yieldKgPerM2: 0.3, plantWindows: [[17, 22]], perennial: true, note: "Giver først fuld høst fra andet år" }),
  cosmos:      P({ method: "udplantning", sowLeadWeeks: 5, startWeeks: 9,  spanWeeks: 14, yieldKgPerM2: 0.9, plantWindows: [[19, 24]] }),
  solsikke:    P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 9,  spanWeeks: 3,  yieldKgPerM2: 1.1, plantWindows: [[19, 30]] }),
  zinnia:      P({ method: "udplantning", sowLeadWeeks: 4, startWeeks: 9,  spanWeeks: 12, yieldKgPerM2: 1.1, plantWindows: [[20, 25]] }),
  ærteblomst:  P({ method: "direkte",     sowLeadWeeks: 0, startWeeks: 16, spanWeeks: 10, yieldKgPerM2: 0.7, plantWindows: [[14, 20]] }),
  ammi:        P({ method: "udplantning", sowLeadWeeks: 6, startWeeks: 11, spanWeeks: 6,  yieldKgPerM2: 0.7, plantWindows: [[18, 23]] }),

  // Spiselige blomster (kapucinerkarse, morgenfrue m.fl.)
  kapucinerkarse: P({ method: "direkte",  sowLeadWeeks: 0, startWeeks: 9,  spanWeeks: 12, yieldKgPerM2: 0.6, plantWindows: [[17, 26]] }),
  "spiselige blomster": P({ method: "direkte", sowLeadWeeks: 0, startWeeks: 9, spanWeeks: 12, yieldKgPerM2: 0.6, plantWindows: [[17, 26]], lockTiming: true }),
};

const GENERIC: CropProfile = {
  method: "udplantning", sowLeadWeeks: 5, startWeeks: 10, spanWeeks: 4, yieldKgPerM2: 2.0,
  plantWindows: [[14, 30]],
};

export type ResolvedProfile = CropProfile & {
  /** Hvor hvert tal kom fra — vises så brugeren kan se hvad der er databaseværdi og hvad der er standard */
  sources: { timing: "database" | "standard"; yield: "database" | "standard" | "familiegennemsnit" };
  /** Ingen kendt profil — generisk standard er brugt */
  generic: boolean;
  /** Nøglen i PROFILES, hvis afgrøden har en kendt profil */
  key: string | null;
};

const norm = (s: string) => s.toLowerCase().trim();

/**
 * Samler en afgrødes tider/udbytte: først sortens egne tal i databasen (hvis de findes og
 * profilen ikke er "låst"), ellers standardprofilen for afgrøden, ellers en generisk.
 */
export function resolveProfile(label: string, variety: VarietyOption | null): ResolvedProfile {
  const speciesKey = variety?.crop_species ? norm(variety.crop_species.name_da) : "";
  const labelKey = norm(label);
  // Flertal og bøjninger tåles: "skoleagurker" finder profilen "skoleagurk"
  const baseKey = PROFILES[labelKey] ? labelKey
    : Object.keys(PROFILES).find(k => stem(k) === stem(labelKey)) ?? (PROFILES[speciesKey] ? speciesKey : null);
  const base = baseKey ? PROFILES[baseKey] : null;
  const family = variety?.crop_species?.crop_families?.name_da ?? null;
  const profile: CropProfile = { ...(base ?? GENERIC), plantWindows: (base ?? GENERIC).plantWindows.map(w => [...w] as PlantWindow) };
  const sources: ResolvedProfile["sources"] = { timing: "standard", yield: "standard" };

  if (variety && !profile.lockTiming) {
    // Databasens dage gælder fra udplantning — de passer ikke til afgrøder der sås direkte
    if (variety.days_to_harvest_transplant && profile.method === "udplantning") {
      profile.startWeeks = Math.max(1, Math.round(variety.days_to_harvest_transplant / 7));
      sources.timing = "database";
    } else if (!base && family && HARVEST_DAYS_FROM_TRANSPLANT[family]) {
      profile.startWeeks = Math.max(1, Math.round(HARVEST_DAYS_FROM_TRANSPLANT[family]! / 7));
    }
    if (variety.weeks_to_transplant && profile.method === "udplantning" && profile.sowLeadWeeks > 0) {
      profile.sowLeadWeeks = variety.weeks_to_transplant;
    }
  }

  if (variety && !profile.lockTiming) {
    const min = variety.yield_kg_per_sqm_min, max = variety.yield_kg_per_sqm_max;
    if (min != null || max != null) {
      profile.yieldKgPerM2 = ((min ?? max!) + (max ?? min!)) / 2;
      sources.yield = "database";
    }
  }
  if (!base && sources.yield === "standard" && variety) {
    const row = (variety.row_spacing_cm ?? 60) / 100, plant = (variety.plant_spacing_cm ?? 30) / 100;
    const perPlant = family ? YIELD_KG_PER_PLANT[family] : null;
    if (perPlant != null) {
      profile.yieldKgPerM2 = perPlant / (row * plant);
      sources.yield = "familiegennemsnit";
    }
  }
  return { ...profile, sources, generic: !base, key: baseKey };
}

// ─── Spred et sæsonbehov ud over uger når der ikke findes et ugeforløb ───────

/** Fordeler et samlet kg-behov jævnt over afgrødens naturlige høstperiode (uger). */
export function spreadKgOverSeason(
  totalKg: number,
  variety: VarietyOption | null,
  profile: CropProfile,
  year: number
): Record<number, number> {
  let from = 22, to = 40;
  if (variety?.harvest_from_month) {
    const toMonth = variety.harvest_to_month ?? variety.harvest_from_month;
    from = dateToWeek(year, `${year}-${String(variety.harvest_from_month).padStart(2, "0")}-01`);
    // En høstperiode der løber over nytår (fx 10–3) afkortes ved sæsonens slutning
    const endMonth = toMonth >= variety.harvest_from_month ? toMonth : 11;
    const lastDay = new Date(Date.UTC(year, endMonth, 0)).getUTCDate();
    to = dateToWeek(year, `${year}-${String(endMonth).padStart(2, "0")}-${lastDay}`);
  } else if (profile.perennial) {
    from = 20; to = 40;
  }
  to = Math.max(to, from);
  const weeks = to - from + 1;
  const out: Record<number, number> = {};
  for (let w = from; w <= to; w++) out[w] = totalKg / weeks;
  return out;
}


// ─── Såninger og bedinddeling ───────────────────────────────────────────────

/** Hvor mange gange en afgrøde sås/plantes: én gang, nogle få gange eller løbende hver 3.–4. uge */
export type SowMode = "en" | "faa" | "loebende";
export const SOW_MODE_LABEL: Record<SowMode, string> = { en: "Én såning", faa: "Få såninger", loebende: "Løbende" };

// Afgrøder der giver mening at så løbende (høst få uger pr. såning). Alt andet er "én", medmindre det står under "få".
const LOEBENDE_KEYS = new Set(["salat", "spinat", "babyspinat", "radise", "rucola", "mizuna", "feldsalat", "ærteskud", "koriander", "dild", "forårsløg"]);
const FAA_KEYS = new Set(["ært", "bønne", "solsikke", "broccoli", "blomkål", "fennikel", "spidskål", "glaskål (knudekål)"]);
// Små mængder, hvor en del af et bed er det naturlige
const SMALL_KEYS = new Set(["dild", "koriander", "persille", "purløg", "timian", "salvie", "mynthe", "løvstikke", "lavendel", "basilikum"]);

export function defaultSowMode(profile: Pick<ResolvedProfile, "key">): SowMode {
  const k = profile.key ?? "";
  if (LOEBENDE_KEYS.has(k)) return "loebende";
  if (FAA_KEYS.has(k)) return "faa";
  return "en";
}

/** Må afgrøden dele et bed med andre? Som standard kun varmekrævende afgrøder i tunnel, urter og afgrøder, der sås løbende. */
export function defaultAllowSplit(profile: Pick<ResolvedProfile, "key" | "warm">, mode: SowMode): boolean {
  return !!profile.warm || mode === "loebende" || SMALL_KEYS.has(profile.key ?? "");
}
