"use client";

import { METHOD_OPTIONS } from "@/lib/plantingMethods";
import { syncPlantingTasks } from "@/lib/plantingTaskSync";
import { useState, useMemo, useEffect } from "react";
import { ChevronUp } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import BedLayoutSVG from "./BedLayoutSVG";
import { zoneColor, type PlantingZone } from "@/lib/bedPlantingLayout";

type Method = "direkte_sået" | "udplantet_eget" | "udplantet_købt";

export type PlantingForEdit = {
  id: string;
  crop_name: string;
  variety: string | null;
  method: string | null;
  status: string;
  sowed_at: string | null;
  transplanted_at: string | null;
  plant_age_weeks_at_transplant: number | null;
  expected_harvest_at: string | null;
  quantity_plants: number | null;
  row_spacing_cm: number | null;
  plant_spacing_cm: number | null;
  bed_offset_m: number | null;
  zone_length_m: number | null;
  notes: string | null;
  is_perennial?: boolean | null;
  // følger med fra databasen (select *), bruges til at holde opgaverne i takt med datoerne
  farm_id?: string;
  bed_id?: string | null;
  variety_id?: string | null;
  expected_harvest_end_at?: string | null;
  plan_year?: number | null;
};

function openPicker(e: React.MouseEvent<HTMLInputElement>) {
  try { (e.currentTarget as HTMLInputElement).showPicker?.(); } catch { /* ikke understøttet i ældre browsere */ }
}

const METHOD_OPTS = METHOD_OPTIONS;

export default function EditPlantingForm({
  planting,
  bedLengthM,
  bedWidthM,
  otherZones,
  onClose,
}: {
  planting: PlantingForEdit;
  bedLengthM: number;
  bedWidthM: number;
  otherZones: PlantingZone[];
  onClose: () => void;
}) {
  const router = useRouter();
  const supabase = createClient();

  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [method, setMethod] = useState<Method>((planting.method as Method) ?? "udplantet_eget");
  const [sowDate, setSowDate] = useState(planting.sowed_at ?? "");
  const [transplantDate, setTransplantDate] = useState(planting.transplanted_at ?? "");
  const [plantAgeWeeks, setPlantAgeWeeks] = useState(
    planting.plant_age_weeks_at_transplant ? String(planting.plant_age_weeks_at_transplant) : ""
  );
  const [expectedHarvest, setExpectedHarvest] = useState(planting.expected_harvest_at ?? "");
  const [status, setStatus] = useState(planting.status);
  const [rowSpacing, setRowSpacing] = useState(planting.row_spacing_cm ? String(planting.row_spacing_cm) : "");
  const [plantSpacing, setPlantSpacing] = useState(planting.plant_spacing_cm ? String(planting.plant_spacing_cm) : "");
  const [offsetM, setOffsetM] = useState(planting.bed_offset_m ?? 0);
  const [zoneLengthM, setZoneLengthM] = useState(planting.zone_length_m ?? bedLengthM);
  const [notes, setNotes] = useState(planting.notes ?? "");
  const [perennial, setPerennial] = useState(!!planting.is_perennial);

  // Ledige intervaller — ekskl. de andre zoner (men IKKE denne planting selv)
  const freeIntervals = useMemo(() => {
    const occupied = [...otherZones].sort((a, b) => a.offsetM - b.offsetM);
    const free: { start: number; end: number }[] = [];
    let cursor = 0;
    for (const z of occupied) {
      if (z.offsetM > cursor + 0.05) free.push({ start: cursor, end: z.offsetM });
      cursor = Math.max(cursor, z.offsetM + z.zoneLengthM);
    }
    if (cursor < bedLengthM - 0.05) free.push({ start: cursor, end: bedLengthM });
    return free;
  }, [otherZones, bedLengthM]);

  const currentSlot = freeIntervals.find(
    s => offsetM >= s.start - 0.05 && offsetM < s.end
  );
  const maxSlotLength = currentSlot
    ? Math.round((currentSlot.end - offsetM) * 10) / 10
    : bedLengthM; // ingen andre zoner → hele bedet er frit

  // Auto-cap zone-længde hvis offset flyttes ind i et kortere interval
  useEffect(() => {
    if (maxSlotLength > 0 && zoneLengthM > maxSlotLength) {
      setZoneLengthM(maxSlotLength);
    }
  }, [maxSlotLength]);

  function handleOffsetChange(raw: number) {
    const val = Math.max(0, Math.min(raw, bedLengthM));
    const inFree = freeIntervals.find(s => val >= s.start - 0.05 && val < s.end);
    if (inFree) {
      setOffsetM(Math.max(inFree.start, val));
    } else {
      // Snap til næste ledige interval
      const next = freeIntervals.find(s => s.start >= val);
      if (next) setOffsetM(next.start);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const direct = method === "direkte_sået";   // direkte såning har ingen udplantning
    const bought = method === "udplantet_købt";   // købte planter sås ikke selv
    const sowedAt = bought ? null : sowDate || null;
    const { error: updErr } = await supabase.from("bed_plantings").update({
      method,
      sowed_at: sowedAt,
      transplanted_at: direct ? null : transplantDate || null,
      plant_age_weeks_at_transplant: direct ? null : plantAgeWeeks ? Number(plantAgeWeeks) : null,
      expected_harvest_at: expectedHarvest || null,
      status,
      row_spacing_cm: rowSpacing ? Number(rowSpacing) : null,
      plant_spacing_cm: plantSpacing ? Number(plantSpacing) : null,
      bed_offset_m: offsetM,
      zone_length_m: Math.min(zoneLengthM, bedLengthM),
      notes: notes || null,
      ...(perennial !== !!planting.is_perennial ? { is_perennial: perennial } : {}),
    }).eq("id", planting.id);
    if (!updErr && planting.farm_id) {
      await syncPlantingTasks(supabase, {
        id: planting.id, farm_id: planting.farm_id, bed_id: planting.bed_id ?? null, crop_name: planting.crop_name, variety: planting.variety,
        variety_id: planting.variety_id ?? null, method, status, sowed_at: sowedAt, transplanted_at: direct ? null : transplantDate || null,
        expected_harvest_at: expectedHarvest || null,
        expected_harvest_end_at: expectedHarvest === (planting.expected_harvest_at ?? "") ? planting.expected_harvest_end_at ?? null : null,
        plan_year: planting.plan_year ?? null,
      }, {
        sow: sowedAt !== (planting.sowed_at ?? null),
        transplant: (direct ? null : transplantDate || null) !== (planting.transplanted_at ?? null),
        harvest: (expectedHarvest || null) !== (planting.expected_harvest_at ?? null),
      });
    }
    setSaving(false);
    onClose();
    router.refresh();
  }

  async function handleDelete() {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setDeleting(true);
    await supabase.from("bed_plantings").delete().eq("id", planting.id);
    setDeleting(false);
    onClose();
    router.refresh();
  }

  return (
    <form
      onSubmit={handleSave}
      className="rounded-xl p-3 space-y-3 mt-2"
      style={{ background: "var(--surface-raised)", border: "1px solid rgba(255,255,255,0.08)" }}
    >
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-earth-300">
          Rediger: {planting.crop_name}{planting.variety ? ` · ${planting.variety}` : ""}
        </p>
        <button type="button" onClick={onClose}>
          <ChevronUp size={14} className="text-earth-500" />
        </button>
      </div>

      {/* Status */}
      <div>
        <label className="label text-[10px]">Status</label>
        <select className="input w-full mt-0.5 text-xs" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="planlagt">Planlagt</option>
          <option value="spiret">Spiret</option>
          <option value="plantet">Plantet ud</option>
          <option value="høstet">Høstet</option>
          <option value="fjernet">Fjernet</option>
        </select>
      </div>

      {/* Flerårig */}
      <label className="flex items-start gap-2 text-xs text-earth-300 cursor-pointer">
        <input type="checkbox" className="mt-0.5" checked={perennial} onChange={e => setPerennial(e.target.checked)} />
        <span>Flerårig, står i bedet år efter år<span className="block text-[10px] text-earth-500">Bedets plads er optaget i sæsonplanen, til du sætter den til Fjernet eller sletter den.</span></span>
      </label>

      {/* Metode */}
      <div>
        <label className="label text-[10px]">Metode</label>
        <div className="flex flex-wrap gap-1.5 mt-1">
          {METHOD_OPTS.map(m => (
            <button
              key={m.v} type="button"
              onClick={() => setMethod(m.v)}
              className="px-2.5 py-1 rounded-lg text-xs font-medium transition-colors"
              style={{
                background: method === m.v ? "var(--clay)" : "var(--surface)",
                color: method === m.v ? "#fff" : "var(--text-muted)",
              }}
            >
              {m.l}
            </button>
          ))}
        </div>
      </div>

      {/* Datoer */}
      <div className={`grid gap-3 ${method === "udplantet_eget" ? "grid-cols-2" : "grid-cols-1"}`}>
        {method !== "udplantet_købt" && <div>
          <label className="label text-[10px]">{method === "direkte_sået" ? "Sådato" : "Sæt til at spire"}</label>
          <input
            type="date" className="input w-full mt-0.5 text-xs cursor-pointer"
            onClick={openPicker}
            value={sowDate} onChange={e => setSowDate(e.target.value)}
          />
        </div>}
        {method !== "direkte_sået" && (
          <div>
            <label className="label text-[10px]">Udplantningsdato</label>
            <input
              type="date" className="input w-full mt-0.5 text-xs cursor-pointer"
              onClick={openPicker}
              value={transplantDate} onChange={e => setTransplantDate(e.target.value)}
            />
          </div>
        )}
      </div>

      {method !== "direkte_sået" && (
        <div>
          <label className="label text-[10px]">Alder ved udplantning (uger)</label>
          <input
            type="number" min="1" max="52"
            className="input w-24 mt-0.5 text-xs"
            value={plantAgeWeeks}
            onChange={e => setPlantAgeWeeks(e.target.value)}
            placeholder="8"
          />
        </div>
      )}

      {/* Forventet høst */}
      <div>
        <label className="label text-[10px]">Forventet høst</label>
        <input
          type="date" className="input w-full mt-0.5 text-xs cursor-pointer"
          onClick={openPicker}
          value={expectedHarvest} onChange={e => setExpectedHarvest(e.target.value)}
        />
      </div>

      {/* Afstand */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label text-[10px]">Rækkeafstand (cm)</label>
          <input
            type="number" step="5" min="5"
            className="input w-full mt-0.5 text-xs"
            value={rowSpacing} onChange={e => setRowSpacing(e.target.value)}
            placeholder="60"
          />
        </div>
        <div>
          <label className="label text-[10px]">Planteafstand (cm)</label>
          <input
            type="number" step="5" min="5"
            className="input w-full mt-0.5 text-xs"
            value={plantSpacing} onChange={e => setPlantSpacing(e.target.value)}
            placeholder="30"
          />
        </div>
      </div>

      {/* Zone i bedet */}
      {bedLengthM > 0 && bedWidthM > 0 && (
        <div className="space-y-2">
          <label className="label text-[10px]">Zone i bedet</label>
          <BedLayoutSVG
            bedLengthM={bedLengthM}
            bedWidthM={bedWidthM}
            zones={otherZones}
            highlightZone={{
              id: planting.id,
              cropName: planting.crop_name,
              varietyName: planting.variety,
              family: null,
              offsetM,
              zoneLengthM: Math.min(Math.max(zoneLengthM, 0.5), bedLengthM - offsetM),
              rowSpacingCm: rowSpacing ? Number(rowSpacing) : null,
              plantSpacingCm: plantSpacing ? Number(plantSpacing) : null,
            }}
          />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label text-[10px]">Start (m fra nord)</label>
              <input
                type="number" step="0.5" min="0" max={bedLengthM > 0 ? bedLengthM - 0.5 : undefined}
                className="input w-full mt-0.5 text-xs"
                value={offsetM}
                onChange={e => handleOffsetChange(Number(e.target.value))}
              />
              {freeIntervals.length > 1 && (
                <p className="text-[9px] text-earth-600 mt-0.5">
                  Ledige start: {freeIntervals.map(s => `${s.start}m`).join(", ")}
                </p>
              )}
            </div>
            <div>
              <label className="label text-[10px]">Længde (m)</label>
              <input
                type="number" step="0.5" min="0.5"
                max={maxSlotLength > 0 ? maxSlotLength : undefined}
                className="input w-full mt-0.5 text-xs"
                value={zoneLengthM}
                onChange={e => setZoneLengthM(
                  Math.max(0.5, Math.min(Number(e.target.value), maxSlotLength || bedLengthM))
                )}
              />
              {maxSlotLength > 0 && maxSlotLength < bedLengthM && (
                <p className="text-[9px] text-earth-600 mt-0.5">Maks {maxSlotLength}m her</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Noter */}
      <div>
        <label className="label text-[10px]">Noter</label>
        <textarea
          rows={2} className="input w-full mt-0.5 text-xs resize-none"
          value={notes} onChange={e => setNotes(e.target.value)}
        />
      </div>

      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="flex-1 btn-primary text-sm py-2 disabled:opacity-40">
          {saving ? "Gemmer…" : "Gem ændringer"}
        </button>
        <button
          type="button"
          onClick={handleDelete}
          disabled={deleting}
          className="px-3 py-2 rounded-xl text-xs font-semibold transition-colors"
          style={{
            background: confirmDelete ? "rgba(239,68,68,0.2)" : "var(--surface)",
            color: confirmDelete ? "#f87171" : "var(--text-muted)",
          }}
        >
          {deleting ? "…" : confirmDelete ? "Bekræft slet" : "Fjern"}
        </button>
      </div>
      {confirmDelete && (
        <button type="button" onClick={() => setConfirmDelete(false)} className="text-[11px] text-earth-500">
          Annuller sletning
        </button>
      )}
    </form>
  );
}
