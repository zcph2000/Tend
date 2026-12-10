import type { SupabaseClient } from "@supabase/supabase-js";

/** Rækkefølgen en plantning går igennem. Status flyttes kun fremad af opgaver, aldrig tilbage. */
const RANK: Record<string, number> = { planlagt: 0, spiret: 1, plantet: 2, høstklar: 3, høstet: 4 };

/**
 * Hvilken status en plantning skal have, når en opgave af denne slags er krydset af — eller null, hvis den ikke skal ændres.
 * - Sæt til at spire (såning, forspiring) -> spiret
 * - Så direkte (såning, direkte i bedet) og Udplant -> plantet (planten står nu i bedet)
 * - Høst -> høstet, men kun hvis brugeren siger, at høsten er slut (en høstopgave dækker ofte flere ugers høst)
 */
export function nextPlantingStatus(
  current: string,
  method: string | null,
  taskType: string | null | undefined,
  finishHarvest = false,
): string | null {
  if (!(current in RANK)) return null;   // fjernet eller ukendt røres ikke
  let target: string | null = null;
  if (taskType === "såning") target = method === "direkte_sået" ? "plantet" : "spiret";
  else if (taskType === "udplantning") target = "plantet";
  else if (taskType === "høst" && finishHarvest) target = "høstet";
  if (!target) return null;
  return RANK[target] > RANK[current] ? target : null;
}

/** Slår plantningen op og opdaterer dens status, hvis opgaven fører den videre. Returnerer den nye status. */
export async function advancePlantingStatus(
  supabase: SupabaseClient,
  bedPlantingId: string,
  taskType: string | null | undefined,
  finishHarvest = false,
): Promise<string | null> {
  if (taskType !== "såning" && taskType !== "udplantning" && !(taskType === "høst" && finishHarvest)) return null;
  const { data } = await supabase.from("bed_plantings").select("status, method").eq("id", bedPlantingId).maybeSingle();
  if (!data) return null;
  const next = nextPlantingStatus(data.status as string, (data.method as string | null) ?? null, taskType, finishHarvest);
  if (!next) return null;
  const { error } = await supabase.from("bed_plantings").update({ status: next }).eq("id", bedPlantingId);
  return error ? null : next;
}
