import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import SeasonPlanTool from "./SeasonPlanTool";

export default async function SeasonPlanPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { data: farm } = await supabase
    .from("farms").select("id").eq("user_id", user.id).single();

  if (!farm) {
    return (
      <div className="card text-center py-8">
        <p className="text-earth-300 text-sm">Opret din gård i Indstillinger først</p>
      </div>
    );
  }

  const [{ data: varieties }, { data: beds }, { data: draftRow }, { data: yearRows }] = await Promise.all([
    supabase
      .from("crop_varieties")
      .select(`id, name, species_id, source_url, synonyms, variety_type, days_to_harvest_direct,
               days_to_harvest_transplant, weeks_to_transplant,
               harvest_from_month, harvest_to_month, row_spacing_cm, plant_spacing_cm,
               yield_kg_per_sqm_min, yield_kg_per_sqm_max,
               crop_species ( name_da, crop_families ( name_da ) )`)
      .order("name"),
    supabase
      .from("beds")
      .select(`
        id, name, length_m, width_m, location_type,
        bed_sections ( name ),
        bed_plantings ( zone_length_m, bed_offset_m, status, crop_name, variety, sowed_at, transplanted_at, expected_harvest_at, season )
      `)
      .eq("farm_id", farm.id)
      .order("created_at"),
    // Gemt udkast og årets sorter (tabellerne findes først efter migreringen — fejl behandles som "ingen")
    supabase.from("season_plan_drafts").select("data, updated_at").eq("farm_id", farm.id).maybeSingle(),
    supabase.from("season_varieties").select("year, variety_id").eq("farm_id", farm.id),
  ]);

  // Det opvarmede drivhus bruges til forspiring, ikke til dyrkning — så det skal ikke
  // modtage afgrøder i planen. Polytunneller er derimod almindelige dyrkningsbede.
  const allBeds = (beds as any[]) ?? [];
  const plantableBeds = allBeds.filter(b => b.location_type !== "drivhus_opvarmet");
  const heldBackCount = allBeds.length - plantableBeds.length;

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center gap-2">
        <Link href="/tools" className="text-earth-500 hover:text-earth-300 transition-colors p-1 -ml-1">
          <ChevronLeft size={18} />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-earth-50">Sæsonplan</h1>
          <p className="text-sm text-earth-300 mt-0.5">
            Sæt hele restaurantens behov ind og få en tidsplan med flere partier hen over sæsonen
          </p>
        </div>
      </div>
      {heldBackCount > 0 && (
        <p className="text-[11px] text-earth-500 -mt-2">
          Opvarmet drivhus ({heldBackCount} {heldBackCount === 1 ? "bed" : "bede"}) er holdt uden for planen — det bruges til forspiring.
        </p>
      )}
      <SeasonPlanTool
        farmId={farm.id}
        varieties={(varieties as any) ?? []}
        beds={plantableBeds}
        initialDraft={(draftRow?.data as any) ?? null}
        initialYearRows={(yearRows as any) ?? []}
      />
    </div>
  );
}
