import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { Apple } from "lucide-react";
import AddFruitPlantForm from "./AddFruitPlantForm";
import OrchardOverviewMap from "./OrchardOverviewMap";
import { outerRingOf } from "@/lib/fieldRings";
import { PLACEMENT_LABEL, PLANT_TYPE_COLOR, PLANT_TYPE_LABEL, representativePoint, type LngLat, type PlacedPlant, type Placement } from "@/lib/orchardGeometry";

const TYPE_LABEL = PLANT_TYPE_LABEL;
const STATUS_LABEL: Record<string, string> = { planlagt: "Planlagt", etableret: "Etableret", producerer: "Producerer" };
const STATUS_COLOR: Record<string, string> = {
  planlagt: "text-earth-400", etableret: "text-earth-300", producerer: "text-grass-400",
};

export default async function FrugtplantagePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: farm } = await supabase.from("farms").select("id, lat, lng").eq("user_id", user!.id).single();

  const [{ data: plants }, { data: varieties }, { data: fieldRows }, { data: bedPerennials }] = await Promise.all([
    farm
      ? supabase.from("fruit_plants").select("*").eq("farm_id", farm.id).order("plant_type").order("name")
      : Promise.resolve({ data: [] as any[] }),
    supabase
      .from("crop_varieties")
      .select("id, name, crop_species(name_da, crop_families(name_da))")
      .order("name"),
    farm ? supabase.from("fields").select("id, name, geojson").eq("farm_id", farm.id).order("name") : Promise.resolve({ data: [] as any[] }),
    // Flerårige i bede (asparges, rosmarin ...) — tomt, hvis migreringen endnu ikke er kørt
    farm
      ? supabase.from("bed_plantings").select("id, crop_name, variety, quantity_plants, transplanted_at, sowed_at, status, bed_id, beds ( name, bed_sections ( name ) )")
          .eq("farm_id", farm.id).eq("is_perennial", true).not("status", "in", "(fjernet,høstet)").order("crop_name")
      : Promise.resolve({ data: [] as any[] }),
  ]);
  const bedRows = (bedPerennials ?? []) as any[];

  const fields = (fieldRows ?? []).map((f: any) => ({ id: f.id as string, name: f.name as string, ring: outerRingOf(f.geojson) }));
  const fieldName = new Map(fields.map(f => [f.id, f.name]));
  const placed: PlacedPlant[] = (plants ?? []).filter((p: any) => p.geojson).map((p: any) => ({
    id: p.id, name: p.name, plant_type: p.plant_type, quantity: p.quantity, placement: p.placement as Placement | null, geojson: p.geojson, crown_m: p.crown_m ? Number(p.crown_m) : null,
  }));
  const center: LngLat = placed[0]?.geojson ? representativePoint(placed[0].geojson)
    : fields.find(f => f.ring)?.ring?.[0] ?? [Number((farm as any)?.lng ?? 11.0), Number((farm as any)?.lat ?? 55.75)];
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? "";

  // Antal pr. type og pr. mark (sum af antal, ikke antal registreringer)
  const totalByType: Record<string, number> = {};
  const totalByField: Record<string, number> = {};
  for (const p of plants ?? []) {
    const q = Number(p.quantity ?? 1) || 1;
    totalByType[p.plant_type ?? "andet"] = (totalByType[p.plant_type ?? "andet"] ?? 0) + q;
    const k = p.field_id ? (fieldName.get(p.field_id) ?? "Ukendt mark") : p.geojson ? "Uden for de tegnede marker" : "Ikke på kortet";
    totalByField[k] = (totalByField[k] ?? 0) + q;
  }
  const totalQty = Object.values(totalByType).reduce((a, b) => a + b, 0);

  const byType: Record<string, typeof plants> = {};
  for (const p of plants ?? []) {
    const t = (p.plant_type as string) ?? "andet";
    byType[t] = [...(byType[t] ?? []), p];
  }

  return (
    <div className="space-y-4">

      <div>
        <h1 className="text-xl font-bold text-earth-50">Frugtplantage</h1>
        <p className="text-sm text-earth-300 mt-0.5">
          {(plants ?? []).length === 0 ? "Ingen flerårige planter registreret" : `${totalQty} planter i ${(plants ?? []).length} registreringer, ${placed.length} på kortet`}
        </p>
      </div>

      {placed.length > 0 && token && <OrchardOverviewMap token={token} center={center} fields={fields} plants={placed} />}

      {(plants ?? []).length > 0 && (
        <div className="flex flex-wrap gap-2">
          {Object.entries(totalByType).map(([t, n]) => (
            <span key={t} className="text-xs px-2.5 py-1 rounded-full" style={{ background: "rgba(255,255,255,0.06)", color: "var(--text-muted)" }}>
              <span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ background: PLANT_TYPE_COLOR[t] ?? "#94a3b8" }} />
              {TYPE_LABEL[t] ?? t} {n}
            </span>
          ))}
        </div>
      )}

      {Object.keys(totalByField).length > 1 && (
        <details className="group">
          <summary className="text-xs text-earth-400 cursor-pointer list-none"><span className="group-open:hidden">Fordelt på marker ›</span><span className="hidden group-open:inline">Skjul ‹</span></summary>
          <div className="mt-1.5 space-y-0.5">
            {Object.entries(totalByField).sort((a, b) => b[1] - a[1]).map(([k, n]) => (
              <p key={k} className="text-xs text-earth-300 flex justify-between"><span>{k}</span><span className="text-earth-500">{n}</span></p>
            ))}
          </div>
        </details>
      )}

      {Object.entries(byType).map(([type, group]) => (
        <div key={type}>
          <p className="text-xs font-semibold text-earth-400 uppercase tracking-wide mb-2">{TYPE_LABEL[type] ?? type}</p>
          <div className="space-y-2">
            {(group ?? []).map((p) => (
              <Link key={p.id} href={`/farming/orchard/${p.id}`} className="card py-3 block hover:brightness-110 transition-all">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-earth-100">
                      {p.name}
                      {p.variety ? <span className="text-earth-400 font-normal"> · {p.variety}</span> : null}
                    </p>
                    <div className="flex flex-wrap gap-3 mt-1 text-xs text-earth-400">
                      {p.quantity && p.quantity > 1 && <span>{p.quantity} stk</span>}
                      {p.planted_year && <span>Plantet {p.planted_year}</span>}
                      {p.placement && <span>{PLACEMENT_LABEL[p.placement as Placement]}</span>}
                      {p.field_id && fieldName.get(p.field_id) && <span>{fieldName.get(p.field_id)}</span>}
                      {!p.geojson && <span style={{ color: "#fbbf24" }}>Ikke på kortet</span>}
                      {p.location_note && <span>{p.location_note}</span>}
                    </div>
                    {p.notes && <p className="text-xs text-earth-500 mt-1">{p.notes}</p>}
                  </div>
                  <span className={`text-xs font-medium flex-shrink-0 ${STATUS_COLOR[p.status] ?? "text-earth-400"}`}>
                    {STATUS_LABEL[p.status] ?? p.status}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      ))}

      {bedRows.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-earth-400 uppercase tracking-wide mb-2">Flerårige i bede</p>
          <div className="space-y-2">
            {bedRows.map(b => (
              <Link key={b.id} href={`/farming/beds/${b.bed_id}`} className="card py-3 block hover:brightness-110 transition-all">
                <p className="font-medium text-earth-100">
                  {b.crop_name}{b.variety ? <span className="text-earth-400 font-normal"> · {b.variety}</span> : null}
                </p>
                <div className="flex flex-wrap gap-3 mt-1 text-xs text-earth-400">
                  <span>{b.beds?.bed_sections?.name && !String(b.beds?.name ?? "").toLowerCase().startsWith(b.beds.bed_sections.name.toLowerCase()) ? `${b.beds.bed_sections.name} · ` : ""}{b.beds?.name}</span>
                  {b.quantity_plants && <span>{b.quantity_plants} stk</span>}
                  {(b.transplanted_at ?? b.sowed_at) && <span>Plantet {String(b.transplanted_at ?? b.sowed_at).slice(0, 4)}</span>}
                </div>
              </Link>
            ))}
          </div>
          <p className="text-[11px] text-earth-500 mt-2">Bedene står som optaget i sæsonplanen. Sæt planten til Fjernet eller slet den på bedet, når den ikke giver mere.</p>
        </div>
      )}

      {(plants ?? []).length === 0 && bedRows.length === 0 && (
        <div className="card flex flex-col items-center py-10 gap-3 text-center">
          <Apple size={32} className="text-earth-500" />
          <div>
            <p className="text-earth-300 font-medium">Ingen planter endnu</p>
            <p className="text-xs text-earth-500 mt-0.5">Registrér dine frugttræer, bærbuske og flerårige planter</p>
          </div>
        </div>
      )}

      <AddFruitPlantForm farmId={farm?.id ?? ""} varieties={(varieties as any) ?? []} token={token} center={center} fields={fields} others={placed} />
    </div>
  );
}
