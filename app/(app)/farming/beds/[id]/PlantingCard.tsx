"use client";

import { useState, useMemo } from "react";
import { Pencil, CalendarDays } from "lucide-react";
import { estimateYieldKgPerPlant } from "@/lib/cropPlanning";
import EditPlantingForm, { type PlantingForEdit } from "./EditPlantingForm";
import { type PlantingZone } from "@/lib/bedPlantingLayout";

const FAMILY_COLORS: Record<string, string> = {
  "Natskyggefamilien":  "rgba(239,68,68,0.15)",
  "Korsblomstfamilien": "rgba(251,191,36,0.15)",
  "Skærmblomstfamilien":"rgba(34,197,94,0.12)",
  "Ærtefamilien":       "rgba(56,189,248,0.15)",
  "Græskarfamilien":    "rgba(249,115,22,0.15)",
  "Rosenfamilien":      "rgba(236,72,153,0.12)",
  "Amarantfamilien":    "rgba(168,85,247,0.12)",
  "Løgfamilien":        "rgba(234,179,8,0.15)",
  "Kurvblomstfamilien": "rgba(16,185,129,0.12)",
};

const METHOD_LABEL: Record<string, string> = {
  direkte_sået: "Direkte sået",
  udplantet_eget: "Udplantet (eget forspiring)",
  udplantet_købt: "Udplantet (købt plante)",
};

function fmt(date: string | null) {
  if (!date) return null;
  return new Date(date).toLocaleDateString("da-DK", { day: "numeric", month: "short" });
}

export type PlantingCardData = PlantingForEdit & {
  zone_description: string | null;
  harvested_at: string | null;
  season: number | null;
  crop_varieties: {
    name: string;
    yield_kg_per_sqm_min: number | null;
    yield_kg_per_sqm_max: number | null;
    crop_species: {
      name_da: string;
      crop_families: { name_da: string } | null;
    } | null;
  } | null;
};

function PlantingStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; color: string; bg: string }> = {
    planlagt:  { label: "Planlagt",    color: "var(--text-muted)",  bg: "var(--surface-raised)" },
    spiret:    { label: "Spiret",      color: "#a3e635",            bg: "rgba(163,230,53,0.1)" },
    plantet:   { label: "Plantet ud",  color: "var(--grass)",       bg: "rgba(34,197,94,0.1)" },
    høstet:    { label: "Høstet",      color: "var(--text-subtle)", bg: "var(--surface-raised)" },
    fjernet:   { label: "Fjernet",     color: "var(--text-subtle)", bg: "var(--surface-raised)" },
  };
  const s = map[status] ?? map.planlagt;
  return (
    <span className="text-[10px] px-1.5 py-0.5 rounded font-medium" style={{ background: s.bg, color: s.color }}>
      {s.label}
    </span>
  );
}

export default function PlantingCard({
  planting,
  bedLengthM,
  bedWidthM,
  allActiveZones,
}: {
  planting: PlantingCardData;
  bedLengthM: number;
  bedWidthM: number;
  allActiveZones: PlantingZone[];
}) {
  const [editing, setEditing] = useState(false);
  const [details, setDetails] = useState(false);

  const cv = planting.crop_varieties;
  const species = cv?.crop_species?.name_da;
  const family = cv?.crop_species?.crop_families?.name_da ?? null;

  // Udbytte-estimat fra lagret antal planter — foretrækker sortens egen
  // yield_kg_per_sqm frem for et groft familie-gennemsnit, når den findes
  const yieldKg = useMemo(() => {
    if (!planting.quantity_plants) return null;
    const rowSpacing = planting.row_spacing_cm ?? 60;
    const plantSpacing = planting.plant_spacing_cm ?? 30;
    const kgPerPlant = estimateYieldKgPerPlant(cv as unknown as Parameters<typeof estimateYieldKgPerPlant>[0], family, rowSpacing, plantSpacing);
    if (!kgPerPlant) return null;
    return Math.round(planting.quantity_plants * kgPerPlant * 10) / 10;
  }, [planting.quantity_plants, planting.row_spacing_cm, planting.plant_spacing_cm, cv, family]);

  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}
    >
      {/* Hoved-række */}
      <div className="p-4 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <p className="font-medium text-earth-100 text-sm leading-snug">
              {planting.crop_name}
              {planting.variety && <span className="text-earth-400 font-normal"> · {planting.variety}</span>}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => setEditing(v => !v)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-all hover:brightness-110"
              style={{
                background: editing ? "var(--clay)" : "var(--surface-raised)",
                color: editing ? "#fff" : "var(--text-muted)",
              }}
            >
              <Pencil size={11} />
              {editing ? "Luk" : "Rediger"}
            </button>
            <div className="flex flex-col items-end gap-1">
              <PlantingStatusBadge status={planting.status} />
              {planting.is_perennial && <span className="text-[10px] px-1.5 py-0.5 rounded font-medium" style={{ background: "rgba(250,204,21,0.12)", color: "#facc15" }}>Flerårig</span>}
            </div>
          </div>
        </div>

        {/* Metadata-linje */}
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-earth-500">
          {planting.sowed_at && (
            <span>
              {planting.status === "planlagt" ? "Planl. såning" : "Sået"} {fmt(planting.sowed_at)}
            </span>
          )}
          {planting.transplanted_at && (
            <span>
              {planting.status === "planlagt" ? "Planl. udplantning" : "Udplantet"} {fmt(planting.transplanted_at)}
            </span>
          )}
          {planting.quantity_plants && <span>{planting.quantity_plants} planter</span>}
          {planting.expected_harvest_at && <span style={{ color: "#a3e635" }}>Høst fra {fmt(planting.expected_harvest_at)}</span>}
        </div>

        <button type="button" onClick={() => setDetails(v => !v)}
          className="text-[11px] text-earth-500 hover:text-earth-300 underline">
          {details ? "Skjul detaljer" : "Detaljer"}
        </button>

        {details && (
          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-earth-500">
              {planting.method && <span>{METHOD_LABEL[planting.method] ?? planting.method}</span>}
              {planting.plant_age_weeks_at_transplant && <span>{planting.plant_age_weeks_at_transplant} uger gammel ved udplantning</span>}
              {species && species !== planting.crop_name && <span>{species}</span>}
              {family && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full"
                  style={{ background: FAMILY_COLORS[family] ?? "var(--surface-raised)", color: "var(--text-muted)" }}>
                  {family}
                </span>
              )}
            </div>

        {/* Afstandsinfo */}
        {(planting.row_spacing_cm || planting.plant_spacing_cm) && (
          <div className="flex gap-1.5 flex-wrap">
            {planting.row_spacing_cm && (
              <span
                className="text-[10px] px-1.5 py-0.5 rounded"
                style={{ background: "var(--surface-raised)", color: "var(--text-subtle)" }}
              >
                Rækker: {planting.row_spacing_cm} cm
              </span>
            )}
            {planting.plant_spacing_cm && (
              <span
                className="text-[10px] px-1.5 py-0.5 rounded"
                style={{ background: "var(--surface-raised)", color: "var(--text-subtle)" }}
              >
                Planter: {planting.plant_spacing_cm} cm
              </span>
            )}
          </div>
        )}

        {planting.notes && <p className="text-[11px] text-earth-500 italic">{planting.notes}</p>}
          </div>
        )}
      </div>

      {/* Hint når høstdato mangler */}
      {!planting.expected_harvest_at && planting.status !== "høstet" && planting.status !== "fjernet" && (
        <div className="px-4 py-2" style={{ borderTop: "1px solid rgba(255,255,255,0.05)" }}>
          <p className="text-[10px] text-earth-600 italic">Ingen høstdato — tilføj via Rediger</p>
        </div>
      )}

      {/* Høst + udbytte — fremtrædende blok i bunden */}
      {details && planting.expected_harvest_at && (
        <div
          className="px-4 py-3 flex items-center gap-3"
          style={{ background: "rgba(163,230,53,0.06)", borderTop: "1px solid rgba(163,230,53,0.12)" }}
        >
          <CalendarDays size={14} style={{ color: "#a3e635", flexShrink: 0 }} />
          <div className="flex-1 min-w-0">
            <p className="text-[11px] text-earth-500">Estimeret høst</p>
            <p className="text-sm font-semibold" style={{ color: "#a3e635" }}>
              {fmt(planting.expected_harvest_at)}
            </p>
          </div>
          {yieldKg !== null && (
            <div className="text-right flex-shrink-0">
              <p className="text-[11px] text-earth-500">Est. udbytte</p>
              <p className="text-sm font-semibold text-earth-200">
                ca. {yieldKg}–{Math.round(yieldKg * 1.5 * 10) / 10} kg
              </p>
            </div>
          )}
        </div>
      )}

      {/* Inline redigeringsformular */}
      {editing && (
        <div className="px-4 pb-4">
          <EditPlantingForm
            planting={planting}
            bedLengthM={bedLengthM}
            bedWidthM={bedWidthM}
            otherZones={allActiveZones.filter(z => z.id !== planting.id)}
            onClose={() => setEditing(false)}
          />
        </div>
      )}
    </div>
  );
}
