import type { VarietyOption } from "@/lib/cropPlanning";
import { matchCrop, pickDefaultVariety, stem } from "@/lib/bulkDemand";

// Genkender sorter i indsat tekst: en liste af navne, links eller en hel indkøbskurv-side.
// Ren logik uden React, så den kan testes med tsx.

export type Unknown = {
  /** Linjen eller linket som den stod */
  raw: string;
  url: string | null;
  suggestedName: string;
  suggestedSpecies: string | null;
};
export type Ambiguous = { raw: string; candidates: VarietyOption[] };
export type ParseResult = {
  found: VarietyOption[];
  ambiguous: Ambiguous[];
  unknown: Unknown[];
  /** Linjer uden genkendt sort der ikke vises (kun ved indsat helside) */
  ignoredLines: number;
};

/** Samme tekst på tværs af store/små bogstaver, accenter og tegnsætning. */
export function fold(s: string): string {
  return s.toLowerCase()
    .replace(/['’`´]/g, "")
    .replace(/å/g, "aa")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zæø0-9]+/g, " ")
    .trim();
}

function normUrl(u: string): string {
  try {
    const x = new URL(u);
    return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase();
  } catch { return u.toLowerCase(); }
}

/** Produkt-id i en webshop-sti som /shop/4-gruppe/2053-feldsalat-…/ → "host#2053". */
function productKey(u: string): string | null {
  try {
    const x = new URL(u);
    const m = x.pathname.replace(/\/+$/, "").match(/\/(\d+)-[^/]*$/);
    return m ? `${x.hostname.replace(/^www\./, "").toLowerCase()}#${m[1]}` : null;
  } catch { return null; }
}

const URL_RE = /https?:\/\/[^\s)>\]"',]+/gi;

/** Foreslået sortnavn ud fra et produktlink (kan rettes i gennemsynet). */
export function nameFromUrl(u: string): { name: string; speciesGuess: string } {
  let slug = "";
  try { slug = decodeURIComponent(new URL(u).pathname.replace(/\/+$/, "").split("/").pop() ?? ""); } catch { /* ingen sti */ }
  slug = slug.replace(/\.(html?|php)$/i, "").replace(/^\d+-/, "");
  const tokens = slug.split("-").filter(t => t && !/^\d+$/.test(t));
  const species = tokens[0] ?? "";
  const froeAt = tokens.findIndex(t => /^fr(oe|ø)$/i.test(t));
  const caAt = tokens.findIndex(t => t === "ca");
  const nameTokens = froeAt >= 0
    ? tokens.slice(froeAt + 1, caAt > froeAt ? caAt : undefined)
    : tokens.slice(1, caAt > 0 ? caAt : undefined);
  const title = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  return { name: nameTokens.map(title).join(" "), speciesGuess: species };
}

type Entry = { key: string; variety: VarietyOption; generic: boolean };

function buildIndex(varieties: VarietyOption[]): Entry[] {
  const out: Entry[] = [];
  for (const v of varieties) {
    const names = new Set<string>();
    names.add(v.name);
    names.add(v.name.replace(/\(.*?\)/g, " "));
    for (const m of v.name.matchAll(/\((.*?)\)/g)) names.add(m[1]);
    for (const syn of (v.synonyms ?? "").split(/[,;]/)) names.add(syn);
    for (const n of names) {
      const key = fold(n);
      if (key.length < 4) continue;
      // Sortnavne som "Standard …", "Mix" og "Blanding" er for almindelige til at stå alene
      const generic = /^(standard|almindelig|common|mix|blanding)\b/.test(key) || /\b(mix|blanding)$/.test(key) && key.split(" ").length <= 2;
      out.push({ key, variety: v, generic });
    }
  }
  return out.sort((a, b) => b.key.length - a.key.length);
}

function mentionsSpecies(line: string, v: VarietyOption): boolean {
  const sp = v.crop_species?.name_da;
  if (!sp) return false;
  const parts = [sp, ...sp.replace(/\)/g, "").split(/[()/]/)].map(fold).filter(p => p.length >= 3);
  const words = new Set(line.split(" ").map(w => stem(w)));
  return parts.some(p => words.has(stem(p)) || line.includes(p));
}

const PRICE_OR_QTY = /^(\d+([.,]\d+)?\s*(kr\.?|dkk|stk\.?|x)?|kr\.?\s*\d+([.,]\d+)?|antal|pris|total|i alt|moms)\b/i;

export function parseVarietyInput(text: string, varieties: VarietyOption[]): ParseResult {
  const index = buildIndex(varieties);
  const byUrl = new Map<string, VarietyOption>();
  const byKey = new Map<string, VarietyOption>();
  for (const v of varieties) {
    if (!v.source_url) continue;
    byUrl.set(normUrl(v.source_url), v);
    const k = productKey(v.source_url);
    if (k) byKey.set(k, v);
  }

  const found = new Map<string, VarietyOption>();
  const ambiguous: Ambiguous[] = [];
  const unknown: Unknown[] = [];
  const seenUnknown = new Set<string>();
  let ignored = 0;

  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const cleanList = lines.length <= 80;

  for (const raw of lines) {
    // 1) Links
    const urls = raw.match(URL_RE) ?? [];
    let handledByUrl = false;
    for (const u of urls) {
      const v = byUrl.get(normUrl(u)) ?? (productKey(u) ? byKey.get(productKey(u)!) : undefined);
      if (v) { found.set(v.id, v); handledByUrl = true; continue; }
      const { name, speciesGuess } = nameFromUrl(u);
      const key = normUrl(u);
      if (!seenUnknown.has(key)) {
        seenUnknown.add(key);
        unknown.push({ raw: u, url: u, suggestedName: name, suggestedSpecies: matchCrop(speciesGuess, varieties)?.speciesName ?? null });
      }
      handledByUrl = true;
    }
    const rest = raw.replace(URL_RE, " ").trim();
    if (!rest) continue;

    // 2) Sortnavne i linjen (længste navn først, så "Rainbow Chard" slår "Rainbow")
    let line = ` ${fold(rest)} `;
    const lineFold = line.trim();
    const hits = new Map<string, VarietyOption[]>();
    for (const e of index) {
      const needle = ` ${e.key} `;
      if (!line.includes(needle)) continue;
      if (e.generic && !mentionsSpecies(lineFold, e.variety)) continue;
      line = line.split(needle).join(" ".repeat(needle.length));
      const arr = hits.get(e.key) ?? [];
      arr.push(e.variety);
      hits.set(e.key, arr);
    }
    // Alle varianter med samme navn, ikke kun den første (samme sortnavn kan findes under flere arter)
    for (const [key, first] of hits) {
      const all = index.filter(e => e.key === key).map(e => e.variety)
        .filter((v, i, a) => a.findIndex(x => x.id === v.id) === i);
      const pool = all.length ? all : first;
      if (pool.length === 1) { found.set(pool[0].id, pool[0]); continue; }
      const withSpecies = pool.filter(v => mentionsSpecies(lineFold, v));
      if (withSpecies.length === 1) { found.set(withSpecies[0].id, withSpecies[0]); continue; }
      ambiguous.push({ raw: rest, candidates: pool });
    }

    if (hits.size === 0 && !handledByUrl) {
      // Ukendt linje: kun synlig, når der er indsat en ren liste (ikke en hel side med støj)
      const looksLikeName = /[a-zæøåA-ZÆØÅ]{3}/.test(rest) && !PRICE_OR_QTY.test(rest) && rest.length <= 80;
      if (cleanList && looksLikeName) {
        const key = fold(rest);
        if (!seenUnknown.has(key)) {
          seenUnknown.add(key);
          unknown.push({ raw: rest, url: null, suggestedName: rest, suggestedSpecies: matchCrop(rest, varieties)?.speciesName ?? null });
        }
      } else ignored++;
    }
  }

  return { found: [...found.values()], ambiguous, unknown, ignoredLines: ignored };
}

/** En gårdsegen sortrække: tal kopieres fra artens bedst dokumenterede sort, så den kan planlægges med det samme. */
export function ownVarietyRow(
  args: { farmId: string; name: string; speciesId: string; sourceUrl: string | null },
  varieties: VarietyOption[],
) {
  const sister = pickDefaultVariety(varieties.filter(v => v.species_id === args.speciesId));
  return {
    farm_id: args.farmId,
    is_system_variety: false,
    species_id: args.speciesId,
    name: args.name.trim(),
    source_url: args.sourceUrl,
    variety_type: sister?.variety_type ?? null,
    days_to_harvest_transplant: sister?.days_to_harvest_transplant ?? null,
    days_to_harvest_direct: sister?.days_to_harvest_direct ?? null,
    weeks_to_transplant: sister?.weeks_to_transplant ?? null,
    harvest_from_month: sister?.harvest_from_month ?? null,
    harvest_to_month: sister?.harvest_to_month ?? null,
    row_spacing_cm: sister?.row_spacing_cm ?? null,
    plant_spacing_cm: sister?.plant_spacing_cm ?? null,
    yield_kg_per_sqm_min: sister?.yield_kg_per_sqm_min ?? null,
    yield_kg_per_sqm_max: sister?.yield_kg_per_sqm_max ?? null,
    care_notes: sister
      ? `Oprettet fra indkøbsliste. Tal kopieret fra ${sister.name} (artsgennemsnit, ikke sortsspecifikke).`
      : "Oprettet fra indkøbsliste. Mangler dyrkningstal.",
  };
}
