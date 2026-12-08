import { HARVEST_DAYS_FROM_TRANSPLANT } from "@/lib/companionPlants";
import { estimateYieldKgPerPlant, type VarietyOption } from "@/lib/cropPlanning";

// ─── 1. Læs en indsat liste ──────────────────────────────────────────────────

export type ParsedLine = {
  lineNo: number;
  raw: string;
  name: string;
  kg: number;
};
export type UnparsedLine = { lineNo: number; raw: string };

function parseNumber(token: string): number | null {
  let t = token.trim();
  // Dansk tusindtalsformat: "1.200" eller "1.200,5" — punktummer er tusindtalsseparatorer
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const NUMBER_RE = /\d+(?:[.,]\d+)*/g;
// Enheden skal stå LIGE efter tallet. \b duer ikke her: æ, ø og å tæller ikke som bogstaver for \b,
// så et "g" i selve ordet "løg" ville ellers blive læst som gram.
const UNIT_AFTER_NUMBER_RE = /^\s*(kg|kilo|kilogram|gram|g)(?![\p{L}])\.?/iu;
const STRAY_KG_RE = /(^|\s)(kg|kilo|kilogram)(?![\p{L}])/giu;

/**
 * Læser én afgrøde pr. linje — tabulator, semikolon, kolon, lighedstegn eller
 * blot mellemrum mellem navn og mængde. Navn og tal kan stå i begge rækkefølger
 * ("Tomat 200", "200 kg tomat"). Linjer uden et tal returneres som ulæselige,
 * så brugeren kan se hvad der blev sprunget over (fx en overskriftsrække).
 */
export function parseDemandText(text: string): { lines: ParsedLine[]; unparsed: UnparsedLine[] } {
  const lines: ParsedLine[] = [];
  const unparsed: UnparsedLine[] = [];

  text.split(/\r?\n/).forEach((rawLine, idx) => {
    const raw = rawLine.trim();
    if (!raw) return;

    const numbers = [...raw.matchAll(NUMBER_RE)];
    if (numbers.length === 0) {
      unparsed.push({ lineNo: idx + 1, raw });
      return;
    }

    // Står linjen med tal først, er det mængden; ellers er det sidste tal mængden.
    const startsWithNumber = /^\s*\d/.test(raw);
    const chosen = startsWithNumber ? numbers[0] : numbers[numbers.length - 1];
    let kg = parseNumber(chosen[0]);
    if (kg === null) {
      unparsed.push({ lineNo: idx + 1, raw });
      return;
    }

    const afterNumber = raw.slice((chosen.index ?? 0) + chosen[0].length);
    const unitMatch = afterNumber.match(UNIT_AFTER_NUMBER_RE);
    const unit = unitMatch?.[1].toLowerCase();
    if (unit === "g" || unit === "gram") kg = kg / 1000;
    const remainder = unitMatch ? afterNumber.slice(unitMatch[0].length) : afterNumber;

    const name = (raw.slice(0, chosen.index) + " " + remainder)
      .replace(STRAY_KG_RE, " ")
      .replace(/[\t:;=~|,]+/g, " ")
      .replace(/\s[-–—]\s/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^[\s\-–—.]+|[\s\-–—.]+$/g, "")
      .trim();

    if (!name) {
      unparsed.push({ lineNo: idx + 1, raw });
      return;
    }
    lines.push({ lineNo: idx + 1, raw, name, kg: Math.round(kg * 100) / 100 });
  });

  return { lines, unparsed };
}

// ─── 2. Genkend afgrøden ─────────────────────────────────────────────────────

const ENDINGS = ["erne", "ene", "er", "en", "et", "e", "r", "s"];

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}
export function stem(word: string): string {
  const w = normalize(word);
  if (w.length <= 4) return w;
  for (const e of ENDINGS) {
    if (w.endsWith(e) && w.length - e.length >= 4) return w.slice(0, -e.length);
  }
  return w;
}

function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/** Alle navne en art kan gå under, fx "Glaskål (knudekål)" → glaskål, knudekål. */
function aliasesOf(name: string): string[] {
  const out = new Set<string>();
  out.add(normalize(name));
  const base = name.replace(/\(.*?\)/g, " ");
  out.add(normalize(base));
  for (const m of name.matchAll(/\((.*?)\)/g)) out.add(normalize(m[1]));
  for (const part of base.split("/")) out.add(normalize(part));
  out.delete("");
  return [...out];
}

function distance(query: string, alias: string): number {
  const q = normalize(query), a = normalize(alias);
  if (q === a) return 0;
  const qs = stem(q), as = stem(a);
  if (qs === as) return 0.5;
  // Et navn der indleder det andet ("gulerod" ↔ "gulerødder") regnes som tæt på
  if (qs.length >= 4 && as.length >= 4 && (qs.startsWith(as) || as.startsWith(qs))) return 1;
  return levenshtein(qs, as);
}

// Navne man bruger i en bestilling eller leverandørliste, der ikke er artens eget navn i databasen.
// Nøglerne sammenlignes uden endelser (så "skoleagurker" også rammer "skoleagurk").
const CROP_ALIASES: Record<string, string> = {
  babyspinat: "Spinat",
  "grøn peber": "Peberfrugt",
  peber: "Peberfrugt",
  skoleagurk: "Agurk",
  rødløg: "Løg",
  "spiselige blomster": "Kapucinerkarse",
  spidskål: "Hvidkål",   // indtil spidskål er oprettet som egen art
  ærteskud: "Ært",
  tomat: "Tomat",
};

export type SpeciesMatch = {
  speciesName: string;
  /** Sat hvis brugeren skrev en bestemt sorts navn. */
  varietyId: string | null;
  distance: number;
};

/**
 * Finder bedste art (og evt. sort) for et indtastet navn. Returnerer null når
 * intet ligger tæt nok på — så er det bedre at lade brugeren vælge end at gætte.
 */
export function matchCrop(name: string, varieties: VarietyOption[]): SpeciesMatch | null {
  const q = normalize(name);
  if (!q) return null;

  // 1) Skrev brugeren en sorts eksakte navn? ("Brandywine")
  const byVariety = varieties.find(v => normalize(v.name) === q);
  if (byVariety?.crop_species) {
    return { speciesName: byVariety.crop_species.name_da, varietyId: byVariety.id, distance: 0 };
  }

  // 2) Ellers den nærmeste art
  const speciesNames = [...new Set(varieties.map(v => v.crop_species?.name_da).filter((n): n is string => !!n))];
  const aliasTarget = Object.entries(CROP_ALIASES).find(([k]) => stem(k) === stem(q))?.[1];
  if (aliasTarget && speciesNames.includes(aliasTarget)) {
    return { speciesName: aliasTarget, varietyId: null, distance: 0 };
  }
  let best: { name: string; d: number } | null = null;
  for (const sp of speciesNames) {
    const d = Math.min(...aliasesOf(sp).map(a => distance(q, a)));
    if (!best || d < best.d || (d === best.d && sp.length < best.name.length)) best = { name: sp, d };
  }
  if (!best) return null;
  const threshold = Math.min(3, Math.ceil(stem(q).length * 0.25));
  return best.d <= threshold ? { speciesName: best.name, varietyId: null, distance: best.d } : null;
}

// ─── 3. Vælg en fornuftig standardsort og vurdér om den kan planlægges ───────

export type Readiness = {
  /** Kan der regnes antal planter ud fra kg? (egne tal på sorten, eller familie-gennemsnit) */
  yieldOk: boolean;
  /** Kan der regnes så-/udplantnings-/høstdatoer ud? */
  datesOk: boolean;
  /** Sorten har sit eget kg/m²-tal (mere præcist end familie-gennemsnittet) */
  ownYield: boolean;
};

export function readinessOf(v: VarietyOption): Readiness {
  const family = v.crop_species?.crop_families?.name_da ?? null;
  const rowSp = v.row_spacing_cm ?? 60;
  const plantSp = v.plant_spacing_cm ?? 30;
  const days = v.days_to_harvest_transplant ?? (family ? HARVEST_DAYS_FROM_TRANSPLANT[family] ?? null : null);
  return {
    yieldOk: estimateYieldKgPerPlant(v, family, rowSp, plantSp) !== null,
    datesOk: !!v.harvest_from_month && !!days,
    ownYield: v.yield_kg_per_sqm_min != null || v.yield_kg_per_sqm_max != null,
  };
}

/** Sorten med bedst datagrundlag — så en afgrøde uden valgt sort ikke ender på en sort der ikke kan planlægges. */
export function pickDefaultVariety(candidates: VarietyOption[]): VarietyOption | null {
  if (candidates.length === 0) return null;
  const score = (v: VarietyOption) => {
    const r = readinessOf(v);
    return (r.yieldOk ? 4 : 0) + (r.datesOk ? 3 : 0) + (r.ownYield ? 1 : 0) + (v.days_to_harvest_transplant ? 1 : 0);
  };
  return [...candidates].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name, "da"))[0];
}
