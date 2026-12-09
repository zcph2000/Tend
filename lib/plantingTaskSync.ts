import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPlantingTaskRows, type PlantingStatus } from "@/lib/plantingTasks";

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
 * Frøindkøb oprettes ikke her. Plantninger fra sæsonplanen får ikke en ekstra forspiringsopgave (den er samlet pr. dato).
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
    skipBuy: true, skipIndoorSow: p.plan_year != null,
  });
  const { data: existing } = await supabase.from("farm_tasks").select("id, task_type, status, due_date, due_date_end, title")
    .eq("bed_planting_id", p.id).is("series_id", null);
  const have = (existing ?? []) as { id: string; task_type: string; status: string; due_date: string; due_date_end: string | null; title: string }[];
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
  if (inserts.length > 0) await supabase.from("farm_tasks").insert(inserts);
  return { created: inserts.length, moved, removed: obsolete.length };
}
