import type { SupabaseClient } from "@supabase/supabase-js";
import { toISODate } from "@/lib/calendarEvents";

/** Flyt en flok til en sektion: afslut det aktive forløb, start et nyt og opdatér flokken (som "Flyt en flok") */
export async function moveFlockTo(supabase: SupabaseClient, o: {
  farmId: string; flockId: string; sectionId: string; animalCount: number; activeRecordId?: string | null; estimatedMoveMinutes?: number | null;
}) {
  const today = toISODate(new Date());
  if (o.activeRecordId) await supabase.from("grazing_records").update({ end_date: today }).eq("id", o.activeRecordId);
  const ins = await supabase.from("grazing_records").insert({
    farm_id: o.farmId, section_id: o.sectionId, flock_id: o.flockId, animal_count: o.animalCount, start_date: today,
    estimated_move_minutes: o.estimatedMoveMinutes ?? null,
  });
  if (ins.error) return ins.error.message;
  const up = await supabase.from("flocks").update({ current_section_id: o.sectionId, moved_in_date: today }).eq("id", o.flockId);
  return up.error ? up.error.message : null;
}
