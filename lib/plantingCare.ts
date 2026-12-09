import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/lib/plantingTasks";
import { getEstimatedMinutes } from "@/lib/taskTimeEstimates";
import { toISODate } from "@/lib/calendarEvents";

/** Et dyrkningstrin fra kataloget (knib toppen, fjern sideskud ...) */
export type CareStep = {
  id: string; species_id: string | null; variety_id: string | null;
  title: string; notes: string | null;
  anchor: "udplantning" | "såning"; weeks_after: number; window_days: number; repeat_for_weeks: number | null;
  task_type: string; sort_order: number;
  farm_id?: string | null;
  /** Skjuler artens trin med samme titel for netop denne sort */
  disabled?: boolean;
};

/**
 * Trinene, der gælder en sort: artens trin plus sortens egne. Har sorten et trin med samme titel som artens,
 * erstatter det artens. Tom liste, hvis sorten er ukendt eller tabellen endnu ikke findes.
 */
export async function loadCareSteps(supabase: SupabaseClient, varietyId: string | null | undefined): Promise<CareStep[]> {
  if (!varietyId) return [];
  const { data: v } = await supabase.from("crop_varieties").select("species_id").eq("id", varietyId).maybeSingle();
  const speciesId = (v?.species_id as string | null | undefined) ?? null;
  const filter = speciesId ? `species_id.eq.${speciesId},variety_id.eq.${varietyId}` : `variety_id.eq.${varietyId}`;
  const { data, error } = await supabase.from("crop_care_steps").select("*").or(filter).order("sort_order");
  if (error || !data) return [];
  const steps = (data as CareStep[]).map(s => ({ ...s, weeks_after: Number(s.weeks_after) }));
  const own = new Set(steps.filter(s => s.variety_id).map(s => s.title.toLowerCase()));
  return steps.filter(s => (s.variety_id || !own.has(s.title.toLowerCase())) && !s.disabled);
}

export type CareInput = {
  farmId: string; bedPlantingId: string | null;
  label: string; suffix?: string;
  status: string; sowDate: string | null; transplantDate: string | null;
  todayStr: string; estimatedMinutes?: number | null;
};

/** Datoer for et trin: fra udplantning (ved direkte såning sådatoen), eller fra såning. Intet, hvis ankerdatoen mangler. */
export function careWindow(step: CareStep, p: { sowDate: string | null; transplantDate: string | null }): { from: string; to: string } | null {
  const anchor = step.anchor === "såning" ? p.sowDate : (p.transplantDate ?? p.sowDate);
  if (!anchor) return null;
  const from = addDays(anchor, Math.round(step.weeks_after * 7));
  const to = step.repeat_for_weeks ? addDays(from, step.repeat_for_weeks * 7) : addDays(from, Math.max(0, step.window_days));
  return { from, to };
}

/** Opgaver for plantningens trin. Trin, der allerede er overstået, springes over. */
export function careTaskRows(steps: CareStep[], p: CareInput): Record<string, unknown>[] {
  if (p.status === "høstet" || p.status === "fjernet") return [];
  const rows: Record<string, unknown>[] = [];
  for (const step of steps) {
    const w = careWindow(step, p);
    if (!w || w.to < p.todayStr) continue;
    rows.push({
      farm_id: p.farmId,
      title: `${step.title} — ${p.label}${p.suffix ?? ""}`,
      notes: step.notes,
      due_date: w.from < p.todayStr && w.to >= p.todayStr ? p.todayStr : w.from,
      due_date_end: w.to,
      category: "jordbrug",
      timing_type: "exact",
      source_type: "planting",
      bed_planting_id: p.bedPlantingId,
      care_step_id: step.id,
      task_type: step.task_type || "pleje",
      estimated_minutes: p.estimatedMinutes ?? null,
    });
  }
  return rows;
}

/** Henter trinene for sorten og bygger opgaverne i ét hug (til enkeltplantninger). */
export async function buildCareTaskRows(
  supabase: SupabaseClient,
  varietyId: string | null | undefined,
  p: Omit<CareInput, "estimatedMinutes" | "todayStr"> & { todayStr?: string },
): Promise<Record<string, unknown>[]> {
  const steps = await loadCareSteps(supabase, varietyId);
  if (steps.length === 0) return [];
  const estimatedMinutes = await getEstimatedMinutes(supabase, p.farmId, "pleje");
  return careTaskRows(steps, { ...p, todayStr: p.todayStr ?? toISODate(new Date()), estimatedMinutes });
}
