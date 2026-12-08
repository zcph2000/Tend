import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPlantingTaskRows } from "@/lib/plantingTasks";
import { weekStartDate } from "@/lib/cropTiming";
import { addDays } from "@/lib/cropPlanning";
import type { CropPlan } from "@/lib/timePlanner";
import type { PlanDemand } from "@/lib/timePlanner";

/**
 * Opretter planen i databasen: én bed_planting (status "planlagt") pr. parti pr. bed, og kalenderopgaver
 * (køb frø, så/udplant, høst med vindue over hele høstperioden) — samme vej som alle andre plantninger,
 * så frøindkøbslisten og kalenderen fylder sig selv. Returnerer antal oprettede plantninger.
 */
export async function commitSeasonPlan(
  supabase: SupabaseClient,
  args: { farmId: string; year: number; crops: CropPlan[]; demand: PlanDemand[]; bedNames: Map<string, string> }
): Promise<{ plantings: number; error?: string }> {
  const { farmId, year, crops, demand, bedNames } = args;
  const demandById = new Map(demand.map(d => [d.id, d]));
  let plantings = 0;

  for (const crop of crops) {
    const row = demandById.get(crop.demandId);
    if (!row || crop.batches.length === 0) continue;
    const variety = row.variety;
    const rowSpacing = variety.row_spacing_cm ?? 60;
    const plantSpacing = variety.plant_spacing_cm ?? 30;
    const direct = crop.profile.method === "direkte";

    // Batches med samme tidspunkt (fx ét parti fordelt på flere bede) får fælles opgaver
    const groups = new Map<string, typeof crop.batches>();
    for (const b of crop.batches) {
      const key = `${b.sowWeek}|${b.plantWeek}|${b.harvestFromWeek}|${b.harvestToWeek}`;
      groups.set(key, [...(groups.get(key) ?? []), b]);
    }

    for (const batches of groups.values()) {
      const first = batches[0];
      const plantDate = weekStartDate(year, first.plantWeek);
      const sowDate = direct ? plantDate : weekStartDate(year, first.sowWeek);
      const harvestDate = weekStartDate(year, first.harvestFromWeek);
      const harvestEnd = addDays(weekStartDate(year, first.harvestToWeek), 6);

      const rows = batches.map(b => ({
        bed_id: b.bedId,
        farm_id: farmId,
        variety_id: variety.id,
        crop_name: row.label,
        variety: variety.name,
        method: direct ? "direkte_sået" : "udplantet_eget",
        sowed_at: sowDate,
        transplanted_at: direct ? null : plantDate,
        expected_harvest_at: harvestDate,
        quantity_plants: b.plants || null,
        row_spacing_cm: rowSpacing,
        plant_spacing_cm: plantSpacing,
        bed_offset_m: b.offsetM,
        zone_length_m: b.zoneLengthM,
        status: "planlagt",
        season: year,
      }));

      const { data: inserted, error } = await supabase.from("bed_plantings").insert(rows).select("id");
      if (error) return { plantings, error: `${row.label}: ${error.message}` };
      plantings += rows.length;

      const totalPlants = batches.reduce((s, b) => s + b.plants, 0);
      const bedLabel = [...new Set(batches.map(b => bedNames.get(b.bedId) ?? b.bedName))].join(", ");
      const taskRows = await buildPlantingTaskRows(supabase, {
        farmId,
        bedPlantingId: inserted?.[0]?.id ?? null,
        cropName: row.label,
        varietyName: variety.name,
        varietyId: variety.id,
        bedName: bedLabel,
        status: "planlagt",
        seedsToBuy: Math.ceil(totalPlants * 1.3),
        sowDate,
        transplantDate: direct ? null : plantDate,
        harvestDate,
        harvestEndDate: harvestEnd,
        directSow: direct,
      });
      if (taskRows.length > 0) {
        const { error: taskErr } = await supabase.from("farm_tasks").insert(taskRows);
        if (taskErr) return { plantings, error: `${row.label} (opgaver): ${taskErr.message}` };
      }
    }
  }
  return { plantings };
}
