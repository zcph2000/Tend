/**
 * Implementér rotationsplanen: opret de sektioner planen bruger (hvis de ikke findes), og gem flytningerne.
 * Sletter aldrig noget, der har en historik: en sektion med registrerede græsninger bliver altid stående.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { polygonAreaM2, type LSection, type Ring } from "@/lib/sectionLayout";
import type { PlanResult } from "@/lib/grazingPlanner";
import type { PlannedStay } from "@/lib/rotationPlanMoves";

type DbField = { id: string; name: string; sections: { id: string; name: string; ring: Ring | null }[] };
type Layout = { sections: LSection[]; used: boolean };

const sameRing = (a: Ring | null, b: Ring | null) => !!a && !!b && JSON.stringify(a.map(p => [p[0].toFixed(7), p[1].toFixed(7)])) === JSON.stringify(b.map(p => [p[0].toFixed(7), p[1].toFixed(7)]));

export type CommitSummary = { moves: number; created: number; reused: number; updated: number; removed: number; kept: number };

export async function commitRotationPlan(supabase: SupabaseClient, o: {
  farmId: string; year: number; today: string; result: PlanResult; fields: DbField[]; layouts: Record<string, Layout>;
}): Promise<{ error: string } | { summary: CommitSummary }> {
  const { result, fields, layouts } = o;
  const dbSection = new Map<string, { fieldId: string; ring: Ring | null }>();
  for (const f of fields) for (const s of f.sections) dbSection.set(s.id, { fieldId: f.id, ring: s.ring });
  const idOf = new Map<string, string>();                       // planens sektionsnøgle → sektion i databasen

  const toInsert: { key: string; row: Record<string, unknown> }[] = [];
  const toUpdate: { id: string; patch: Record<string, unknown> }[] = [];
  let reused = 0;
  for (const s of result.sections) {
    if (dbSection.has(s.key)) {
      idOf.set(s.key, s.key); reused++;
      const lay = layouts[s.fieldId]?.sections.find(x => x.id === s.key);
      if (lay && lay.pieces.length > 0) {
        const big = [...lay.pieces].sort((a, b) => polygonAreaM2(b) - polygonAreaM2(a))[0];
        if (!sameRing(big[0] as Ring, dbSection.get(s.key)!.ring)) toUpdate.push({ id: s.key, patch: { geojson: { type: "Polygon", coordinates: big }, area_ha: lay.areaM2 / 10000 } });
      }
      continue;
    }
    const lay = layouts[s.fieldId]?.sections.find(x => x.id === s.key);
    const big = lay && lay.pieces.length > 0 ? [...lay.pieces].sort((a, b) => polygonAreaM2(b) - polygonAreaM2(a))[0] : null;
    toInsert.push({ key: s.key, row: {
      field_id: s.fieldId, farm_id: o.farmId, name: s.label, area_ha: s.ha,
      geojson: big ? { type: "Polygon", coordinates: big } : null,
      purpose: "Rotation", notes: `Oprettet af rotationsplanen ${o.year}`,
    } });
  }

  for (let i = 0; i < toInsert.length; i += 100) {
    const chunk = toInsert.slice(i, i + 100);
    const { data, error } = await supabase.from("sections").insert(chunk.map(c => c.row)).select("id");
    if (error || !data || data.length !== chunk.length) return { error: error?.message ?? "Sektionerne kunne ikke oprettes" };
    chunk.forEach((c, k) => idOf.set(c.key, data[k].id as string));
  }
  for (const u of toUpdate) await supabase.from("sections").update(u.patch).eq("id", u.id);

  // Sektioner på de marker, planen har tegnet om, som ikke bruges mere: ryd op, men aldrig dem med historik
  let removed = 0, kept = 0;
  const planned = new Set(result.sections.map(s => s.key));
  const orphans = fields.filter(f => layouts[f.id]).flatMap(f => f.sections.filter(s => !planned.has(s.id)).map(s => s.id));
  if (orphans.length > 0) {
    const { data: used } = await supabase.from("grazing_records").select("section_id").in("section_id", orphans);
    const { data: cur } = await supabase.from("flocks").select("current_section_id").in("current_section_id", orphans);
    const keep = new Set([...(used ?? []).map(x => x.section_id as string), ...(cur ?? []).map(x => x.current_section_id as string)]);
    const del = orphans.filter(id => !keep.has(id));
    kept = orphans.length - del.length;
    if (del.length > 0) { const { error } = await supabase.from("sections").delete().in("id", del); if (!error) removed = del.length; }
  }

  const stays: PlannedStay[] = result.stays
    .filter(s => s.to >= o.today && idOf.has(s.sectionKey))
    .map(s => ({ flockId: s.flockId, sectionId: idOf.get(s.sectionKey)!, from: s.from, to: s.to, days: s.days, count: s.count }));
  const summary = { moves: Math.max(0, stays.length), sections: result.sections.length, hayBales: result.hayBales, shortDays: result.shortDays, avgRestDays: result.avgRestDays };
  const { error } = await supabase.from("rotation_plans").upsert({ farm_id: o.farmId, plan_year: o.year, stays, summary, created_at: new Date().toISOString() }, { onConflict: "farm_id" });
  if (error) return { error: error.message };
  return { summary: { moves: stays.length, created: toInsert.length, reused, updated: toUpdate.length, removed, kept } };
}
