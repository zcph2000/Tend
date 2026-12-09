import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import RotationPlannerTool, { type FieldRow, type FlockRow } from "./RotationPlannerTool";

export default async function PlannerPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { data: farm } = await supabase.from("farms").select("id").eq("user_id", user.id).single();
  if (!farm) {
    return <div className="card text-center py-8"><p className="text-earth-300 text-sm">Opret din gård i Indstillinger først</p></div>;
  }

  const [{ data: fields }, { data: sections }, { data: flocks }, { data: animals }, { data: active }, { data: history }] = await Promise.all([
    supabase.from("fields").select("id, name, area_ha").eq("farm_id", farm.id).order("name"),
    supabase.from("sections").select("id, field_id, name, area_ha").eq("farm_id", farm.id).order("name"),
    supabase.from("flocks").select("id, name, species").eq("farm_id", farm.id).order("name"),
    supabase.from("animals").select("flock_id, is_batch, head_count_female, head_count_male").eq("farm_id", farm.id).eq("status", "active"),
    supabase.from("grazing_records").select("flock_id, section_id, start_date").eq("farm_id", farm.id).is("end_date", null),
    supabase.from("grazing_records").select("section_id, end_date").eq("farm_id", farm.id).not("end_date", "is", null).order("end_date", { ascending: false }).limit(300),
  ]);

  const lastEnd: Record<string, string> = {};
  for (const h of history ?? []) if (h.section_id && h.end_date && !lastEnd[h.section_id]) lastEnd[h.section_id] = h.end_date;

  const sectionField: Record<string, string> = {};
  for (const s of sections ?? []) sectionField[s.id] = s.field_id;

  const fieldRows: FieldRow[] = (fields ?? []).map(f => ({
    id: f.id, name: f.name, areaHa: Number(f.area_ha),
    sections: (sections ?? []).filter(s => s.field_id === f.id).map(s => ({
      id: s.id, name: s.name, areaHa: Number(s.area_ha), lastGrazedEnd: lastEnd[s.id] ?? null,
    })),
  }));

  const counts: Record<string, number> = {};
  for (const a of animals ?? []) {
    if (!a.flock_id) continue;
    counts[a.flock_id] = (counts[a.flock_id] ?? 0) + (a.is_batch ? (a.head_count_female ?? 0) + (a.head_count_male ?? 0) : 1);
  }
  const flockRows: FlockRow[] = (flocks ?? []).map(f => {
    const rec = (active ?? []).find(r => r.flock_id === f.id);
    return {
      id: f.id, name: f.name, species: f.species ?? "sheep", count: counts[f.id] ?? 0,
      startSectionId: rec?.section_id ?? null,
      startFieldId: rec?.section_id ? sectionField[rec.section_id] ?? null : null,
      startSince: rec?.start_date ?? null,
    };
  });

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-earth-50">Rotationsplan</h1>
          <p className="text-sm text-earth-300 mt-0.5">
            Sig hvilke marker og dyr du har, og få en plan for hele året med forslag til, hvad der kan forbedres.
          </p>
        </div>
        <Link href="/tools/rotation-planner/info"
          className="text-xs text-earth-300 border border-earth-700 rounded-lg px-2.5 py-1.5 hover:border-earth-500 transition-colors flex-shrink-0 mt-0.5">
          ? Principper
        </Link>
      </div>
      <RotationPlannerTool farmId={farm.id} fields={fieldRows} flocks={flockRows} />
    </div>
  );
}
