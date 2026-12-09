import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import RotationPlannerTool, { type FieldRow, type FlockRow } from "./RotationPlannerTool";
import { generateSectionOutline } from "@/lib/bedGeometry";
import type { Ring } from "@/lib/sectionLayout";
import { plantsByField, type PlantRow } from "@/lib/plantObstacles";

// Yderring af et GeoJSON-polygon (første polygon, hvis flere)
function outerRing(g: unknown): Ring | null {
  const geo = g as { type?: string; coordinates?: unknown } | null;
  if (!geo?.coordinates) return null;
  const c = (geo.type === "MultiPolygon" ? (geo.coordinates as number[][][][])[0]?.[0] : (geo.coordinates as number[][][])[0]) as number[][] | undefined;
  if (!c || c.length < 3) return null;
  const ring = c.map(p => [p[0], p[1]] as [number, number]);
  const a = ring[0], b = ring[ring.length - 1];
  if (a[0] !== b[0] || a[1] !== b[1]) ring.push([a[0], a[1]]);
  return ring;
}

export default async function PlannerPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { data: farm } = await supabase.from("farms").select("id").eq("user_id", user.id).single();
  const bedMapPromise = farm ? Promise.all([
    supabase.from("bed_sections").select("center_lat, center_lng, orientation_degrees, bed_count, bed_length_m, bed_width_m, path_width_m, location_type").eq("farm_id", farm.id).not("center_lat", "is", null),
    supabase.from("beds").select("center_lat, center_lng, orientation_degrees, length_m, width_m").eq("farm_id", farm.id).is("section_id", null).not("center_lat", "is", null),
  ]) : null;
  if (!farm) {
    return <div className="card text-center py-8"><p className="text-earth-300 text-sm">Opret din gård i Indstillinger først</p></div>;
  }

  const [{ data: fields }, { data: sections }, { data: flocks }, { data: animals }, { data: active }, { data: history }, { data: plantRows }] = await Promise.all([
    supabase.from("fields").select("id, name, area_ha, geojson").eq("farm_id", farm.id).order("name"),
    supabase.from("sections").select("id, field_id, name, area_ha, geojson").eq("farm_id", farm.id).order("name"),
    supabase.from("flocks").select("id, name, species").eq("farm_id", farm.id).order("name"),
    supabase.from("animals").select("flock_id, is_batch, head_count_female, head_count_male").eq("farm_id", farm.id).eq("status", "active"),
    supabase.from("grazing_records").select("flock_id, section_id, start_date").eq("farm_id", farm.id).is("end_date", null),
    supabase.from("grazing_records").select("section_id, end_date").eq("farm_id", farm.id).not("end_date", "is", null).order("end_date", { ascending: false }).limit(300),
    // Træer, buske og rækker med en placering på kortet (trækkes fra markens brugbare areal)
    supabase.from("fruit_plants").select("id, name, plant_type, quantity, planted_year, status, geojson, spacing_m, crown_m, field_id").eq("farm_id", farm.id).not("geojson", "is", null),
  ]);

  // Bede på kortet: de trækkes fra, så der ikke planlægges sektioner oven på dem
  const blocked: Ring[] = [];
  if (bedMapPromise) {
    const [{ data: bs }, { data: sb }] = await bedMapPromise;
    for (const b of bs ?? []) {
      if (!b.bed_count || !b.bed_length_m || !b.bed_width_m) continue;
      const f = generateSectionOutline({ centerLat: Number(b.center_lat), centerLng: Number(b.center_lng), bedCount: b.bed_count, bedLengthM: Number(b.bed_length_m), bedWidthM: Number(b.bed_width_m), pathWidthM: Number(b.path_width_m ?? 0.4), rotationDeg: Number(b.orientation_degrees ?? 0) });
      blocked.push((f.geometry as GeoJSON.Polygon).coordinates[0] as Ring);
    }
    for (const b of sb ?? []) {
      if (!b.length_m || !b.width_m) continue;
      const f = generateSectionOutline({ centerLat: Number(b.center_lat), centerLng: Number(b.center_lng), bedCount: 1, bedLengthM: Number(b.length_m), bedWidthM: Number(b.width_m), pathWidthM: 0, rotationDeg: Number(b.orientation_degrees ?? 0) });
      blocked.push((f.geometry as GeoJSON.Polygon).coordinates[0] as Ring);
    }
  }

  const plantsOnField = plantsByField(
    ((plantRows ?? []) as unknown as PlantRow[]).map(p => ({ ...p, spacing_m: p.spacing_m ? Number(p.spacing_m) : null, crown_m: p.crown_m ? Number(p.crown_m) : null })),
    (fields ?? []).map(f => ({ id: f.id, ring: outerRing(f.geojson) })),
    new Date().getFullYear(),
  );
  for (const list of Object.values(plantsOnField)) for (const p of list) blocked.push(p.ring as Ring);

  const { data: planRow } = await supabase.from("rotation_plans").select("created_at, plan_year").eq("farm_id", farm.id).maybeSingle();
  const lastEnd: Record<string, string> = {};
  for (const h of history ?? []) if (h.section_id && h.end_date && !lastEnd[h.section_id]) lastEnd[h.section_id] = h.end_date;

  const sectionField: Record<string, string> = {};
  for (const s of sections ?? []) sectionField[s.id] = s.field_id;

  const fieldRows: FieldRow[] = (fields ?? []).map(f => ({
    id: f.id, name: f.name, areaHa: Number(f.area_ha), ring: outerRing(f.geojson),
    plants: (plantsOnField[f.id] ?? []).map(p => ({ name: p.name, quantity: p.quantity, young: p.young })),
    sections: (sections ?? []).filter(s => s.field_id === f.id).map(s => ({
      id: s.id, name: s.name, areaHa: Number(s.area_ha), lastGrazedEnd: lastEnd[s.id] ?? null, ring: outerRing(s.geojson),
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
      <RotationPlannerTool farmId={farm.id} fields={fieldRows} flocks={flockRows} blocked={blocked} mapboxToken={process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? ""} plan={planRow ? { createdAt: planRow.created_at, year: planRow.plan_year } : null} />
    </div>
  );
}
