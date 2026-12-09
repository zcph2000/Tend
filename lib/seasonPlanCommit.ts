import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPlantingTaskRows } from "@/lib/plantingTasks";
import { weekStartDate } from "@/lib/cropTiming";
import { addDays, fmtDate } from "@/lib/cropPlanning";
import { getEstimatedMinutes } from "@/lib/taskTimeEstimates";
import { loadCareSteps, careTaskRows } from "@/lib/plantingCare";
import { toISODate } from "@/lib/calendarEvents";
import { SEED_BUFFER } from "@/lib/seedShoppingList";
import type { CropPlan } from "@/lib/timePlanner";
import type { PlanDemand } from "@/lib/timePlanner";

/** Et plantet parti i ét bed — det der skal bruges frø til og evt. forspires. */
export type PlannedItem = {
  label: string;
  plants: number;
  sowDate: string;
  direct: boolean;
};

/**
 * De samlede opgaver, der IKKE hører til et bestemt bed: ét frøindkøb for hele sæsonen og én forspiring pr. dato.
 * (Udplantning, direkte såning og høst er derimod knyttet til hver enkelt plantning i dens bed.)
 */
export function buildSeasonWideTasks(args: {
  farmId: string; year: number; items: PlannedItem[]; todayStr: string; sowMinutes?: number | null;
}): Record<string, unknown>[] {
  const { farmId, year, items, todayStr } = args;
  if (items.length === 0) return [];
  const base = { farm_id: farmId, plan_year: year, source_type: "planting", timing_type: "exact", bed_planting_id: null };
  const tasks: Record<string, unknown>[] = [];

  // Ét samlet frøindkøb: planter pr. sort summeret over alle partier og bede
  const seeds = new Map<string, number>();
  for (const it of items) seeds.set(it.label, (seeds.get(it.label) ?? 0) + it.plants);
  const earliestSow = items.map(i => i.sowDate).sort()[0];
  const buyEnd = addDays(earliestSow, -2);
  const lines = [...seeds.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], "da"))
    .map(([label, plants]) => `${label}: ${Math.ceil(plants * SEED_BUFFER)} frø`);
  tasks.push({
    ...base,
    title: `Køb sæsonens frø (${seeds.size} ${seeds.size === 1 ? "sort" : "sorter"})`,
    notes: lines.join("\n"),
    due_date: todayStr,
    due_date_end: buyEnd > todayStr ? buyEnd : todayStr,
    category: "økonomi",
    task_type: "indkøb",
  });

  // Forspiring: alt der skal sås samme dag, samles i én opgave
  const bySowDate = new Map<string, Map<string, number>>();
  for (const it of items.filter(i => !i.direct)) {
    const day = bySowDate.get(it.sowDate) ?? new Map<string, number>();
    day.set(it.label, (day.get(it.label) ?? 0) + it.plants);
    bySowDate.set(it.sowDate, day);
  }
  for (const [date, day] of [...bySowDate.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const total = [...day.values()].reduce((s, n) => s + n, 0);
    tasks.push({
      ...base,
      title: `Forspir ${fmtDate(date)}`,
      notes: [...day.entries()].sort((a, b) => a[0].localeCompare(b[0], "da")).map(([l, n]) => `${l}: ${n} planter`).join("\n")
        + (day.size > 1 ? `\nI alt ${total} planter` : ""),
      due_date: date,
      due_date_end: addDays(date, 2),
      category: "jordbrug",
      task_type: "såning",
      estimated_minutes: args.sowMinutes ?? null,
    });
  }
  return tasks;
}

/**
 * Opretter planen i databasen: én bed_planting (status "planlagt") pr. parti pr. bed, mærket med plan_year,
 * så hele planen kan slettes igen uden at røre bede. Opgaverne:
 *  - udplantning, direkte såning og høst: én pr. plantning, knyttet til den plantning (og dermed dens bed)
 *  - frøindkøb: én samlet opgave for hele sæsonen
 *  - forspiring: én opgave pr. sådato
 * Returnerer antal oprettede plantninger og opgaver.
 */
export async function commitSeasonPlan(
  supabase: SupabaseClient,
  args: { farmId: string; year: number; crops: CropPlan[]; demand: PlanDemand[]; bedNames: Map<string, string> }
): Promise<{ plantings: number; tasks: number; error?: string }> {
  const { farmId, year, crops, demand, bedNames } = args;
  const demandById = new Map(demand.map(d => [d.id, d]));
  let plantings = 0, taskCount = 0;
  const items: PlannedItem[] = [];

  // Tidsestimater slås op én gang pr. opgavetype (ikke pr. plantning)
  const [sowEst, transplantEst, harvestEst] = await Promise.all([
    getEstimatedMinutes(supabase, farmId, "såning"),
    getEstimatedMinutes(supabase, farmId, "udplantning"),
    getEstimatedMinutes(supabase, farmId, "høst"),
  ]);
  const estimates = { sow: sowEst, transplant: transplantEst, harvest: harvestEst };
  const careEst = await getEstimatedMinutes(supabase, farmId, "pleje");
  const todayStr = toISODate(new Date());

  for (const crop of crops) {
    const row = demandById.get(crop.demandId);
    if (!row || crop.batches.length === 0) continue;
    const variety = row.variety;
    const rowSpacing = variety.row_spacing_cm ?? 60;
    const plantSpacing = variety.plant_spacing_cm ?? 30;
    const direct = crop.profile.method === "direkte";

    const dated = crop.batches.map(b => {
      const plantDate = weekStartDate(year, b.plantWeek);
      return {
        b, plantDate,
        sowDate: direct ? plantDate : weekStartDate(year, b.sowWeek),
        harvestDate: weekStartDate(year, b.harvestFromWeek),
        harvestEnd: addDays(weekStartDate(year, b.harvestToWeek), 6),
      };
    });

    const rows = dated.map(({ b, plantDate, sowDate, harvestDate, harvestEnd }) => ({
      bed_id: b.bedId,
      farm_id: farmId,
      variety_id: variety.id,
      crop_name: row.label,
      variety: variety.name,
      method: direct ? "direkte_sået" : "udplantet_eget",
      sowed_at: sowDate,
      transplanted_at: direct ? null : plantDate,
      expected_harvest_at: harvestDate,
      expected_harvest_end_at: harvestEnd,
      quantity_plants: b.plants || null,
      row_spacing_cm: rowSpacing,
      plant_spacing_cm: plantSpacing,
      bed_offset_m: b.offsetM,
      zone_length_m: b.zoneLengthM,
      status: "planlagt",
      season: year,
      plan_year: year,
    }));

    const { data: inserted, error } = await supabase.from("bed_plantings").insert(rows).select("id");
    if (error || !inserted || inserted.length !== rows.length) {
      return { plantings, tasks: taskCount, error: `${row.label}: ${error?.message ?? "plantningerne blev ikke oprettet"}` };
    }
    plantings += rows.length;

    const taskRows: Record<string, unknown>[] = [];
    const careSteps = await loadCareSteps(supabase, variety.id);   // dyrkningstrin (knib, bind op ...), én opslag pr. sort
    for (let i = 0; i < dated.length; i++) {
      const { b, plantDate, sowDate, harvestDate, harvestEnd } = dated[i];
      items.push({ label: `${row.label} · ${variety.name}`, plants: b.plants, sowDate, direct });
      const rowsForPlanting = await buildPlantingTaskRows(supabase, {
        farmId,
        bedPlantingId: inserted[i].id,
        cropName: row.label,
        varietyName: variety.name,
        varietyId: variety.id,
        bedName: bedNames.get(b.bedId) ?? b.bedName,
        status: "planlagt",
        seedsToBuy: null,
        sowDate,
        transplantDate: direct ? null : plantDate,
        harvestDate,
        harvestEndDate: harvestEnd,
        directSow: direct,
        skipBuy: true,
        skipIndoorSow: true,
        estimates,
      });
      for (const t of rowsForPlanting) taskRows.push({ ...t, plan_year: year });
      for (const t of careTaskRows(careSteps, {
        farmId, bedPlantingId: inserted[i].id, label: `${row.label} · ${variety.name}`, suffix: ` — ${bedNames.get(b.bedId) ?? b.bedName}`,
        status: "planlagt", sowDate, transplantDate: direct ? null : plantDate, todayStr, estimatedMinutes: careEst,
      })) taskRows.push({ ...t, plan_year: year });
    }
    if (taskRows.length > 0) {
      const { error: taskErr } = await supabase.from("farm_tasks").insert(taskRows);
      if (taskErr) return { plantings, tasks: taskCount, error: `${row.label} (opgaver): ${taskErr.message}` };
      taskCount += taskRows.length;
    }
  }

  const wide = buildSeasonWideTasks({ farmId, year, items, todayStr: toISODate(new Date()), sowMinutes: sowEst });
  if (wide.length > 0) {
    const { error: wideErr } = await supabase.from("farm_tasks").insert(wide);
    if (wideErr) return { plantings, tasks: taskCount, error: `Samlede opgaver: ${wideErr.message}` };
    taskCount += wide.length;
  }
  return { plantings, tasks: taskCount };
}
