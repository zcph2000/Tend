"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { MapPin } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { PLACEMENT_LABEL, type LngLat, type PlacedPlant, type Placement, type PlantGeometry } from "@/lib/orchardGeometry";
import OrchardOverviewMap from "./OrchardOverviewMap";
import type { FieldOutline, PlacementValue } from "./PlacementEditor";

const PlacementEditor = dynamic(() => import("./PlacementEditor"), { ssr: false, loading: () => <div className="w-full rounded-xl" style={{ height: 80, background: "#111" }} /> });

export default function PlantPlacementCard({ plant, token, center, fields, others, fieldName }: {
  plant: { id: string; plant_type: string; quantity: number; name: string; placement: Placement | null; geojson: PlantGeometry | null; spacing_m: number | null; row_spacing_m: number | null; crown_m: number | null };
  token: string; center: LngLat; fields: FieldOutline[]; others: PlacedPlant[]; fieldName: string | null;
}) {
  const [editing, setEditing] = useState(false);
  const [pv, setPv] = useState<PlacementValue | null>(null);
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  const supabase = createClient();
  const placed = !!plant.geojson;

  async function save() {
    if (!pv) return;
    setSaving(true);
    const patch: Record<string, unknown> = {
      placement: pv.placement, geojson: pv.geometry,
      spacing_m: pv.placement && pv.placement !== "punkt" ? pv.spacing : null,
      row_spacing_m: pv.placement === "område" ? pv.rowSpacing : null,
      crown_m: pv.placement === "punkt" ? pv.crown : null,
      field_id: pv.fieldId,
    };
    if (pv.placement && pv.placement !== "punkt" && pv.quantity) patch.quantity = pv.quantity;
    await supabase.from("fruit_plants").update(patch).eq("id", plant.id);
    setSaving(false); setEditing(false);
    router.refresh();
  }

  const mine: PlacedPlant = { id: plant.id, name: plant.name, plant_type: plant.plant_type, quantity: plant.quantity, placement: plant.placement, geojson: plant.geojson, crown_m: plant.crown_m };
  return (
    <div className="card space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold text-earth-50 text-sm flex items-center gap-2"><MapPin size={16} style={{ color: "#fbbf24" }} /> Placering på kortet</p>
        {!editing && <button type="button" onClick={() => setEditing(true)} className="text-xs text-earth-300 underline">{placed ? "Ret placering" : "Placér på kortet"}</button>}
      </div>
      {!editing ? (
        placed ? (
          <>
            <p className="text-xs text-earth-400">{plant.placement ? PLACEMENT_LABEL[plant.placement] : ""}{fieldName ? ` · ${fieldName}` : ""}{plant.quantity > 1 ? ` · ${plant.quantity} stk` : ""}</p>
            <OrchardOverviewMap token={token} center={center} fields={fields} plants={[mine]} />
          </>
        ) : <p className="text-sm text-earth-400">Denne plante er ikke placeret på kortet endnu.</p>
      ) : (
        <>
          <PlacementEditor token={token} center={center} fields={fields} others={others.filter(o => o.id !== plant.id)} plantType={plant.plant_type}
            initial={{ placement: plant.placement, geometry: plant.geojson, spacing: plant.spacing_m, rowSpacing: plant.row_spacing_m, crown: plant.crown_m }} onChange={setPv} />
          {plant.quantity > 1 && pv?.placement === "punkt" && (
            <p className="text-[11px]" style={{ color: "#fbbf24" }}>Denne registrering er {plant.quantity} stk, men et punkt er én plante. Vælg række eller område, eller del den op i flere registreringer.</p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => setEditing(false)} className="flex-1 py-2.5 rounded-lg text-sm" style={{ background: "var(--surface-raised)", color: "var(--text-muted)" }}>Annullér</button>
            <button type="button" onClick={save} disabled={saving || !pv} className="btn-primary flex-1 disabled:opacity-40">{saving ? "Gemmer..." : "Gem placering"}</button>
          </div>
        </>
      )}
    </div>
  );
}
