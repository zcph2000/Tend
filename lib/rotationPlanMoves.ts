/**
 * Den implementerede rotationsplan som kommende flytninger.
 * Planen ligger som én liste af ophold (rotation_plans.stays). Her gøres den til "næste flytninger",
 * ud fra hvad flokkene faktisk har gjort (grazing_records), så en flytning der er udført ikke vises igen.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type PlannedStay = { flockId: string; sectionId: string; from: string; to: string; days: number; count: number };
export type PlannedMove = {
  flockId: string; flockName: string; sectionId: string; sectionName: string;
  date: string;                 // ISO; ved forsinkelse den oprindeligt planlagte dato
  kind: "flyt" | "sæt";         // "sæt" = flokken står ikke på en sektion endnu
  overdue: boolean; count: number;
};
type Rec = { flock_id: string | null; section_id: string; start_date: string; end_date: string | null };

const DAY = 86400000;
const dn = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return Math.floor(Date.UTC(y, m - 1, d) / DAY); };

/** Rene regler: hvilke ophold i planen mangler stadig at blive gjort? */
export function pendingMoves(
  stays: PlannedStay[], flocks: Map<string, string>, sections: Map<string, string>, records: Rec[], today: string,
): PlannedMove[] {
  const out: PlannedMove[] = [];
  const t = dn(today);
  for (const [flockId, flockName] of flocks) {
    const mine = stays.filter(s => s.flockId === flockId).sort((a, b) => a.from.localeCompare(b.from));
    if (mine.length === 0) continue;
    const recs = records.filter(r => r.flock_id === flockId);
    const cur = recs.find(r => !r.end_date) ?? null;
    const done = (s: PlannedStay) => recs.some(r => r.section_id === s.sectionId && dn(r.start_date) >= dn(s.from) - 10);
    const pending: PlannedMove[] = [];
    // Det seneste ophold, der skulle være begyndt: kun hvis det stadig står på, og flokken ikke er der
    const past = mine.filter(s => dn(s.from) <= t && dn(s.to) >= t && !done(s) && cur?.section_id !== s.sectionId);
    const lastPast = past[past.length - 1];
    const make = (s: PlannedStay): PlannedMove => ({
      flockId, flockName, sectionId: s.sectionId, sectionName: sections.get(s.sectionId) ?? "sektion",
      date: s.from, kind: "flyt", overdue: dn(s.from) < t, count: s.count,
    });
    if (lastPast) pending.push(make(lastPast));
    for (const s of mine) if (dn(s.from) > t && !done(s)) pending.push(make(s));
    if (pending.length > 0 && !cur) pending[0].kind = "sæt";
    out.push(...pending);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export type LoadedPlan = { hasPlan: boolean; year: number | null; createdAt: string | null; moves: PlannedMove[]; flocksWithPlan: Set<string> };

export async function loadPlannedMoves(supabase: SupabaseClient, farmId: string, today: string): Promise<LoadedPlan> {
  const none: LoadedPlan = { hasPlan: false, year: null, createdAt: null, moves: [], flocksWithPlan: new Set() };
  const { data: plan, error } = await supabase.from("rotation_plans").select("plan_year, stays, created_at").eq("farm_id", farmId).maybeSingle();
  if (error || !plan) return none;
  const stays = (plan.stays ?? []) as PlannedStay[];
  const since = new Date(Date.now() - 90 * DAY).toISOString().slice(0, 10);
  const [{ data: flocks }, { data: sections }, { data: recs }] = await Promise.all([
    supabase.from("flocks").select("id, name").eq("farm_id", farmId),
    supabase.from("sections").select("id, name").eq("farm_id", farmId),
    supabase.from("grazing_records").select("flock_id, section_id, start_date, end_date").eq("farm_id", farmId).or(`end_date.is.null,start_date.gte.${since}`),
  ]);
  const flockMap = new Map((flocks ?? []).map(f => [f.id as string, f.name as string]));
  const secMap = new Map((sections ?? []).map(s => [s.id as string, s.name as string]));
  const live = new Set(stays.filter(s => s.to >= today).map(s => s.flockId));
  return {
    hasPlan: true, year: plan.plan_year as number, createdAt: plan.created_at as string,
    moves: pendingMoves(stays, flockMap, secMap, (recs ?? []) as Rec[], today),
    flocksWithPlan: live,
  };
}

export function moveLabel(m: PlannedMove) {
  return m.kind === "sæt" ? `Sæt ${m.flockName} på ${m.sectionName}` : `Flyt ${m.flockName} til ${m.sectionName}`;
}
