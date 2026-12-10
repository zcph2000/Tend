import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPlantingTaskRows, type PlantingStatus } from "@/lib/plantingTasks";
import { loadCareSteps, careTaskRows } from "@/lib/plantingCare";
import { getEstimatedMinutes } from "@/lib/taskTimeEstimates";
import { toISODate } from "@/lib/calendarEvents";

export type SyncPlanting = {
  id: string; farm_id: string; bed_id: string | null;
  crop_name: string; variety: string | null; variety_id: string | null;
  method: string | null; status: string;
  sowed_at: string | null; transplanted_at: string | null; expected_harvest_at: string | null;
  expected_harvest_end_at?: string | null; plan_year?: number | null;
};

/**
 * Holder opgaverne i takt med en plantnings datoer, når den rettes bagefter ("Rediger plantning"):
 * - mangler der en opgave (fx "Sæt til at spire"), oprettes den
 * - er en dato ændret, flyttes den tilhørende opgave, hvis den ikke er udført
 * - udførte/sprunget-over-opgaver og gentagende opgaver (series_id) røres aldrig
 * - opgaver, brugeren selv har flyttet i kalenderen, flyttes kun, hvis plantningens dato er ændret
 * - ikke-udførte opgaver, som ikke længere hører til (fx udplantning efter skift til direkte såning, eller en fjernet dato), slettes
 * - dyrkningstrin fra kataloget (knib toppen, bind op ...) følges efter på samme måde (opgaver med care_step_id)
 * Frøindkøb oprettes ikke her (men en eksisterende indkøbsopgave skifter mellem "frø" og "planter", hvis metoden skifter). Plantninger fra sæsonplanen får ikke en ekstra forspiringsopgave (den er samlet pr. dato).
 */
export async function syncPlantingTasks(
  supabase: SupabaseClient,
  p: SyncPlanting,
  changed: { sow: boolean; transplant: boolean; harvest: boolean },
): Promise<{ created: number; moved: number; removed?: number }> {
  if (p.status === "høstet" || p.status === "fjernet") return { created: 0, moved: 0 };
  const directSow = p.method === "direkte_sået";
  let bedName: string | null = null;
  if (p.bed_id) {
    const { data } = await supabase.from("beds").select("name").eq("id", p.bed_id).maybeSingle();
    bedName = (data?.name as string | undefined) ?? null;
  }
  const wanted = await buildPlantingTaskRows(supabase, {
    farmId: p.farm_id, bedPlantingId: p.id, cropName: p.crop_name, varietyName: p.variety, varietyId: p.variety_id, bedName,
    status: p.status as PlantingStatus, seedsToBuy: null, sowDate: p.sowed_at, transplantDate: p.transplanted_at,
    harvestDate: p.expected_harvest_at, harvestEndDate: p.expected_harvest_end_at ?? null, directSow,
    skipBuy: true, skipIndoorSow: p.plan_year != null, buyPlants: p.method === "udplantet_købt",
  });
  const { data: existing } = await supabase.from("farm_tasks").select("id, task_type, status, due_date, due_date_end, title, care_step_id")
    .eq("bed_planting_id", p.id).is("series_id", null);
  const have = (existing ?? []) as { id: string; task_type: string; status: string; due_date: string; due_date_end: string | null; title: string; care_step_id: string | null }[];
  const changedFor: Record<string, boolean> = { såning: changed.sow, udplantning: changed.transplant, høst: changed.harvest };

  const inserts: Record<string, unknown>[] = [];
  let moved = 0;

  // Ikke-udførte opgaver af en slags, som ikke længere er ønsket (skiftet metode, ændret status eller fjernet dato)
  const wantedTypes = new Set(wanted.map(r => r.task_type as string));
  const obsolete = have.filter(t => t.status === "pending" && ["såning", "udplantning", "høst"].includes(t.task_type) && !wantedTypes.has(t.task_type));
  if (obsolete.length > 0) await supabase.from("farm_tasks").delete().in("id", obsolete.map(t => t.id));
  for (const row of wanted) {
    const type = row.task_type as string;
    const same = have.filter(t => t.task_type === type);
    if (same.length === 0) { inserts.push(row); continue; }
    if (same.some(t => t.status !== "pending")) continue;      // allerede udført eller sprunget over
    for (const t of same) {
      const patch: Record<string, unknown> = {};
      // datoen flyttes kun, hvis plantningens dato er ændret (lad brugerens egne flytninger stå)
      if (changedFor[type] && (t.due_date !== row.due_date || t.due_date_end !== row.due_date_end)) { patch.due_date = row.due_date; patch.due_date_end = row.due_date_end; }
      // titlen følger med (fx "Sæt … til at spire" -> "Så … direkte"), men kun hvis den er skrevet af appen
      if (t.title !== row.title && /^(Sæt|Så|Udplant|Høst) /.test(t.title)) patch.title = row.title;
      if (Object.keys(patch).length === 0) continue;
      const { error } = await supabase.from("farm_tasks").update(patch).eq("id", t.id);
      if (!error) moved++;
    }
  }

  // Skiftet mellem egne og købte planter: den ikke-udførte indkøbsopgave hedder enten "Køb N frø" eller "Køb N planter"
  const boughtPlants = p.method === "udplantet_købt";
  for (const t of have) {
    if (t.task_type !== "indkøb" || t.status !== "pending") continue;
    const m = /^Køb (\d+) (frø|planter) — (.*)$/.exec(t.title);
    if (!m) continue;
    const n = Number(m[1]);
    let title: string | null = null;
    if (boughtPlants && m[2] === "frø") title = `Køb ${Math.max(1, Math.round(n / 1.3))} planter — ${m[3]}`;
    else if (!boughtPlants && m[2] === "planter") title = `Køb ${Math.ceil(n * 1.3)} frø — ${m[3]}`;
    if (title && !(await supabase.from("farm_tasks").update({ title }).eq("id", t.id)).error) moved++;
  }

  // Dyrkningstrin: manglende oprettes, ikke-udførte flyttes, når udplantnings-/sådatoen er ændret
  const steps = await loadCareSteps(supabase, p.variety_id);
  if (steps.length > 0) {
    const careRows = careTaskRows(steps, {
      farmId: p.farm_id, bedPlantingId: p.id, label: p.variety ? `${p.crop_name} · ${p.variety}` : p.crop_name, suffix: bedName ? ` — ${bedName}` : "",
      status: p.status, sowDate: p.sowed_at, transplantDate: directSow ? null : p.transplanted_at, todayStr: toISODate(new Date()),
      estimatedMinutes: await getEstimatedMinutes(supabase, p.farm_id, "pleje"),
    });
    for (const row of careRows) {
      const same = have.filter(t => t.care_step_id === row.care_step_id);
      if (same.length === 0) { inserts.push(row); continue; }
      if (same.some(t => t.status !== "pending")) continue;
      for (const t of same) {
        const patch: Record<string, unknown> = {};
        if ((changed.sow || changed.transplant) && (t.due_date !== row.due_date || t.due_date_end !== row.due_date_end)) { patch.due_date = row.due_date; patch.due_date_end = row.due_date_end; }
        if (t.title !== row.title) patch.title = row.title;
        if (Object.keys(patch).length === 0) continue;
        const { error } = await supabase.from("farm_tasks").update(patch).eq("id", t.id);
        if (!error) moved++;
      }
    }
  }
  if (inserts.length > 0) await supabase.from("farm_tasks").insert(inserts);
  return { created: inserts.length, moved, removed: obsolete.length };
}
