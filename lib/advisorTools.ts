import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BedOption, VarietyOption } from "@/lib/cropPlanning";
import { pickDefaultVariety } from "@/lib/bulkDemand";
import { dateToWeek, resolveProfile, weekStartDate } from "@/lib/cropTiming";
import { freeIntervals, seasonEnd, windowsFor, type Ctx, type PlanBed } from "@/lib/timePlanner";
import { toPlanBeds } from "@/lib/planBeds";
import { toISODate } from "@/lib/calendarEvents";

// Værktøjer rådgiveren kan kalde. Alle er LÆSENDE — rådgiveren foreslår, brugeren beslutter.

export const ADVISOR_TOOLS: Anthropic.Tool[] = [
  {
    name: "bed_timeline",
    description:
      "Viser hvad der står i hvert bed over tid i en given sæson: afgrøde, status, plante- og høstuge (med datoer), og hvor i bedet (meter). " +
      "Brug den til at se bedplanen. Det opvarmede drivhus er forspiring og er markeret som det.",
    input_schema: {
      type: "object",
      properties: { year: { type: "integer", description: "Sæson (fx 2027). Udelad for den kommende/igangværende sæson." } },
    },
  },
  {
    name: "free_windows",
    description:
      "Finder perioder hvor der er ledig plads i bedene (uden planlagte eller eksisterende plantninger). Svaret er pr. bed: fra–til (uge og dato) og hvor mange meter bed der er ledige. " +
      "Brug den når brugeren spørger hvad der kan dyrkes i perioder hvor der ikke er noget, eller hvor der er plads.",
    input_schema: {
      type: "object",
      properties: {
        year: { type: "integer", description: "Sæson. Udelad for den kommende/igangværende sæson." },
        min_weeks: { type: "integer", description: "Mindste længde på et ledigt hul i uger (standard 3)." },
        min_length_m: { type: "number", description: "Mindste ledige længde i meter (standard 1)." },
      },
    },
  },
  {
    name: "crops_that_fit",
    description:
      "Finder afgrøder fra afgrødedatabasen, der kan nå at blive plantet og høstet i et ledigt hul. Bruger de samme dyrkningstal som sæsonplanen (uger til høst, plantevinduer, kg/m², varmekrav). " +
      "Angiv hullets uger (fra free_windows) og bedtype. Angiv bed_id, hvis du vil have sædskifte-advarsler ud fra hvad der har stået i det bed.",
    input_schema: {
      type: "object",
      properties: {
        year: { type: "integer" },
        from_week: { type: "integer", description: "Første uge hullet er ledigt." },
        to_week: { type: "integer", description: "Sidste uge hullet er ledigt (afgrøden skal være høstet senest her for at 'passe helt')." },
        bed_type: { type: "string", enum: ["friland", "polytunnel"], description: "Hvilken slags bed hullet er i." },
        bed_id: { type: "string", description: "Valgfrit: id på bedet (fra bed_timeline/free_windows), for sædskifte." },
        max_results: { type: "integer", description: "Højst så mange forslag (standard 15)." },
      },
      required: ["from_week", "to_week", "bed_type"],
    },
  },
];

type ToolCtx = { supabase: SupabaseClient; farmId: string };

function defaultYear(): number {
  const now = new Date();
  return now.getMonth() >= 9 ? now.getFullYear() + 1 : now.getFullYear();
}
function fmtWeek(year: number, w: number) { return `uge ${w} (${weekStartDate(year, w)})`; }

async function loadBeds(ctx: ToolCtx) {
  const { data } = await ctx.supabase
    .from("beds")
    .select(`id, name, length_m, width_m, location_type, bed_sections ( name ),
             bed_plantings ( id, variety_id, zone_length_m, bed_offset_m, status, crop_name, variety, sowed_at, transplanted_at, expected_harvest_at, season )`)
    .eq("farm_id", ctx.farmId)
    .order("created_at");
  return (data as unknown as (BedOption & { bed_plantings: (BedOption["bed_plantings"][number] & { id: string; variety_id: string | null })[] })[]) ?? [];
}

async function loadVarieties(ctx: ToolCtx): Promise<VarietyOption[]> {
  const { data } = await ctx.supabase
    .from("crop_varieties")
    .select(`id, name, days_to_harvest_transplant, weeks_to_transplant, harvest_from_month, harvest_to_month,
             row_spacing_cm, plant_spacing_cm, yield_kg_per_sqm_min, yield_kg_per_sqm_max,
             crop_species ( name_da, crop_families ( name_da ) )`);
  return (data as unknown as VarietyOption[]) ?? [];
}

export async function runAdvisorTool(name: string, input: Record<string, unknown>, ctx: ToolCtx): Promise<string> {
  try {
    if (name === "bed_timeline") return await bedTimeline(ctx, Number(input.year) || defaultYear());
    if (name === "free_windows") {
      return await freeWindows(ctx, Number(input.year) || defaultYear(), Number(input.min_weeks) || 3, Number(input.min_length_m) || 1);
    }
    if (name === "crops_that_fit") {
      return await cropsThatFit(ctx, {
        year: Number(input.year) || defaultYear(),
        fromWeek: Number(input.from_week),
        toWeek: Number(input.to_week),
        bedType: input.bed_type === "polytunnel" ? "polytunnel" : "friland",
        bedId: typeof input.bed_id === "string" ? input.bed_id : undefined,
        maxResults: Number(input.max_results) || 15,
      });
    }
    return `Ukendt værktøj: ${name}`;
  } catch (e) {
    return `Værktøjet fejlede: ${e instanceof Error ? e.message : String(e)}`;
  }
}

// ─── bed_timeline ────────────────────────────────────────────────────────────

async function bedTimeline(ctx: ToolCtx, year: number): Promise<string> {
  const beds = await loadBeds(ctx);
  if (beds.length === 0) return "Der er ingen bede oprettet.";
  const lines: string[] = [`Bedplan ${year} (uge 1 = ${weekStartDate(year, 1)}):`];
  const empty = beds.filter(b => (b.bed_plantings ?? []).every(p => p.status === "fjernet"));
  if (empty.length > 0) {
    lines.push(`\nBede helt uden plantninger (${empty.length}): ` + empty.map(b => `${b.bed_sections?.name ? b.bed_sections.name + " · " : ""}${b.name} (${b.length_m ?? "?"}×${b.width_m ?? "?"} m${b.location_type === "polytunnel" ? ", polytunnel" : b.location_type === "drivhus_opvarmet" ? ", opvarmet drivhus" : ""})`).join("; "));
  }
  for (const b of beds.filter(x => !empty.includes(x))) {
    const kind = b.location_type === "drivhus_opvarmet" ? "OPVARMET DRIVHUS (forspiring, ikke dyrkning)" : b.location_type === "polytunnel" ? "polytunnel" : "fri jord";
    lines.push(`\n[${b.id}] ${b.bed_sections?.name ? b.bed_sections.name + " · " : ""}${b.name} — ${kind}, ${b.length_m ?? "?"} × ${b.width_m ?? "?"} m`);
    const active = (b.bed_plantings ?? []).filter(p => p.status !== "fjernet");
    if (active.length === 0) { lines.push("  (ingen plantninger)"); continue; }
    for (const p of active) {
      const start = p.transplanted_at ?? p.sowed_at;
      const parts = [
        `${p.crop_name}${p.variety ? ` (${p.variety})` : ""}`,
        `status ${p.status}`,
        start ? `plantet/sået ${start} (uge ${dateToWeek(year, start)})` : "ingen startdato",
        p.expected_harvest_at ? `høst fra ${p.expected_harvest_at} (uge ${dateToWeek(year, p.expected_harvest_at)})` : "ingen høstdato",
        p.zone_length_m ? `zone ${p.bed_offset_m ?? 0}–${(p.bed_offset_m ?? 0) + p.zone_length_m} m` : "",
      ].filter(Boolean);
      lines.push(`  - ${parts.join(" · ")}`);
    }
  }
  return lines.join("\n");
}

// ─── free_windows ────────────────────────────────────────────────────────────

function windowsForBed(bed: PlanBed, minWeeks: number, minLengthM: number, from = 1, to = 52) {
  const out: { fromWeek: number; toWeek: number; lengthM: number }[] = [];
  let cur = null as { fromWeek: number; toWeek: number; lengthM: number } | null;
  for (let w = from; w <= to + 1; w++) {
    const longest = w > to ? 0 : Math.max(0, ...freeIntervals(bed, w, w).map(([a, b]) => b - a));
    if (longest >= minLengthM) {
      cur = cur ? { ...cur, toWeek: w, lengthM: Math.min(cur.lengthM, longest) } : { fromWeek: w, toWeek: w, lengthM: longest };
    } else if (cur) {
      if (cur.toWeek - cur.fromWeek + 1 >= minWeeks) out.push(cur);
      cur = null;
    }
  }
  return out;
}

async function freeWindows(ctx: ToolCtx, year: number, minWeeks: number, minLengthM: number): Promise<string> {
  const beds = (await loadBeds(ctx)).filter(b => b.location_type !== "drivhus_opvarmet");
  const { beds: planBeds } = toPlanBeds(beds, year, true);
  if (planBeds.length === 0) return "Der er ingen dyrkningsbede (det opvarmede drivhus er ikke med).";
  const lines = [`Ledige perioder ${year} (mindst ${minWeeks} uger og ${minLengthM} m; kun eksisterende/planlagte plantninger er regnet som optaget):`];
  // Bede med præcis de samme ledige perioder samles på én linje, så svaret ikke drukner i gentagelser
  const groups = new Map<string, { kind: string; names: string[]; ids: string[]; wins: ReturnType<typeof windowsForBed> }>();
  for (const b of planBeds) {
    const wins = windowsForBed(b, minWeeks, minLengthM);
    const kind = b.warm ? "polytunnel" : "fri jord";
    const key = `${kind}|${Math.round(b.lengthM)}|${wins.map(w => `${w.fromWeek}-${w.toWeek}-${Math.round(w.lengthM)}`).join(",")}`;
    const g = groups.get(key) ?? { kind, names: [], ids: [], wins };
    g.names.push(b.name); g.ids.push(b.id);
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    lines.push(`\n${g.kind}, ${g.names.length} bed: ${g.names.slice(0, 12).join(", ")}${g.names.length > 12 ? ` … (+${g.names.length - 12})` : ""} [id: ${g.ids.slice(0, 3).join(", ")}${g.ids.length > 3 ? ", …" : ""}]`);
    if (g.wins.length === 0) { lines.push("  ingen ledige perioder"); continue; }
    for (const w of g.wins) lines.push(`  - ${fmtWeek(year, w.fromWeek)} til ${fmtWeek(year, w.toWeek)}: ca. ${Math.round(w.lengthM * 10) / 10} m ledigt pr. bed`);
  }
  lines.push("\nBemærk: lange ledige perioder uden for vækstsæsonen (vinter) er ikke dyrkbare i fri jord.");
  return lines.join("\n");
}

// ─── crops_that_fit ──────────────────────────────────────────────────────────

async function cropsThatFit(
  ctx: ToolCtx,
  a: { year: number; fromWeek: number; toWeek: number; bedType: "friland" | "polytunnel"; bedId?: string; maxResults: number }
): Promise<string> {
  const { year, fromWeek, toWeek } = a;
  if (!Number.isFinite(fromWeek) || !Number.isFinite(toWeek) || toWeek < fromWeek) return "Ugyldigt tidsrum.";
  const [varieties, beds] = await Promise.all([loadVarieties(ctx), loadBeds(ctx)]);
  const cx: Ctx = a.bedType === "polytunnel" ? "tunnel" : "friland";
  const nowWeek = dateToWeek(year, toISODate(new Date()));

  // Sædskifte: hvilke familier har stået i bedet (alle ikke-fjernede plantninger vi kender)
  const varietyById = new Map(varieties.map(v => [v.id, v]));
  const bed = a.bedId ? beds.find(b => b.id === a.bedId) : undefined;
  const previousFamilies = new Set<string>();
  const previousSpecies = new Set<string>();
  for (const p of bed?.bed_plantings ?? []) {
    if (p.status === "fjernet") continue;
    const v = p.variety_id ? varietyById.get(p.variety_id) : undefined;
    if (v?.crop_species?.crop_families?.name_da) previousFamilies.add(v.crop_species.crop_families.name_da);
    if (v?.crop_species?.name_da) previousSpecies.add(v.crop_species.name_da);
  }

  const bySpecies = new Map<string, VarietyOption[]>();
  for (const v of varieties) {
    const sp = v.crop_species?.name_da;
    if (sp) bySpecies.set(sp, [...(bySpecies.get(sp) ?? []), v]);
  }

  type Hit = {
    crop: string; variety: string; plantWeek: number; harvestFrom: number; harvestTo: number; occupiedTo: number;
    kgPerM2: number; kgPerM2PerWeek: number; fitsFully: boolean; warm: boolean; perennial: boolean;
    method: string; notes: string[];
  };
  const hits: Hit[] = [];
  for (const [species, cands] of bySpecies) {
    const variety = pickDefaultVariety(cands);
    if (!variety) continue;
    const profile = resolveProfile(species, variety);
    if (profile.generic) continue; // kun afgrøder vi kender dyrkningstal for
    if (profile.perennial) continue; // flerårige binder bedet — ikke til et hul
    if (profile.warm && cx !== "tunnel") continue;
    const windows = windowsFor(profile, cx);
    const minPlant = nowWeek + profile.sowLeadWeeks;
    // Tidligste plantning i hullet, der ligger i plantevinduet og ikke er i fortiden
    let p: number | null = null;
    for (let w = Math.max(fromWeek, minPlant); w <= toWeek; w++) {
      if (windows.some(([x, y]) => w >= x && w <= y)) { p = w; break; }
    }
    if (p === null) continue;
    const harvestFrom = p + profile.startWeeks;
    if (harvestFrom > toWeek) continue; // ikke klar inden hullet slutter
    const end = seasonEnd(cx);
    const harvestTo = Math.min(p + profile.startWeeks + profile.spanWeeks - 1, end);
    if (harvestTo < harvestFrom) continue;
    const occupiedTo = harvestTo + 1;
    const weeksInBed = occupiedTo - p + 1;
    const notes: string[] = [];
    const fitsFully = occupiedTo <= toWeek + 1;
    if (!fitsFully) notes.push(`står i bedet til uge ${occupiedTo}, ud over hullet (kan høstes kortere tid)`);
    const family = variety.crop_species?.crop_families?.name_da ?? null;
    if (family && previousFamilies.has(family)) notes.push(`SÆDSKIFTE: ${family} har stået i dette bed`);
    if (previousSpecies.has(species)) notes.push(`samme afgrøde har stået i dette bed`);
    if (profile.sources.yield !== "database") notes.push("udbytte er standardværdi");
    hits.push({
      crop: species, variety: variety.name, plantWeek: p, harvestFrom, harvestTo, occupiedTo,
      kgPerM2: Math.round(profile.yieldKgPerM2 * 10) / 10,
      kgPerM2PerWeek: Math.round((profile.yieldKgPerM2 / weeksInBed) * 100) / 100,
      fitsFully, warm: !!profile.warm, perennial: false,
      method: profile.method === "direkte" ? "sås direkte" : `forspires ${profile.sowLeadWeeks} uger, udplantes`,
      notes,
    });
  }
  hits.sort((x, y) => Number(y.fitsFully) - Number(x.fitsFully) || y.kgPerM2PerWeek - x.kgPerM2PerWeek);
  const top = hits.slice(0, a.maxResults);
  if (top.length === 0) {
    return `Ingen kendte afgrøder kan nå at blive plantet og høstet mellem ${fmtWeek(year, fromWeek)} og ${fmtWeek(year, toWeek)} i ${a.bedType === "polytunnel" ? "polytunnel" : "fri jord"}` +
      ` (planlagt tidligst ${fmtWeek(year, Math.max(fromWeek, nowWeek))}). Perioden kan i stedet bruges til efterafgrøde/grøngødning, hvis jorden ellers ligger bar.`;
  }
  const lines = [
    `Afgrøder der kan nå det i ${fmtWeek(year, fromWeek)} til ${fmtWeek(year, toWeek)} (${a.bedType === "polytunnel" ? "polytunnel" : "fri jord"}), bedst først:`,
    `(Dyrkningstal er standardværdier og databasetal; kg/m² gælder hele afgrødens levetid. Flerårige er udeladt.)`,
  ];
  for (const h of top) {
    lines.push(
      `- ${h.crop} (${h.variety}): ${h.method}; plant/så ${fmtWeek(year, h.plantWeek)}, høst ${fmtWeek(year, h.harvestFrom)}–uge ${h.harvestTo}; ` +
      `${h.kgPerM2} kg/m² (${h.kgPerM2PerWeek} kg/m² pr. uge i bedet)` +
      `${h.fitsFully ? "" : " — kan IKKE høstes færdigt i hullet"}${h.notes.length ? ` · ${h.notes.join("; ")}` : ""}`
    );
  }
  return lines.join("\n");
}
