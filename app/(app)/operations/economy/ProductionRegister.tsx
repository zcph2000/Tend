"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import PlantProductionForm, { type PlantingPick } from "./PlantProductionForm";
import AnimalProductForm, { type FlockOption, type AnimalOption, type AnimalLog } from "./AnimalProductForm";

/** Knappen "Registrér produktion": afgrøder/frugt eller dyr (æg, kød …) i ét flow */
export default function ProductionRegister({
  farmId, products, plantings, lastValues, animalLastValues, initialPlanting, flocks, animals, recentAnimalLogs,
}: {
  farmId: string;
  products: string[];
  plantings: PlantingPick[];
  lastValues: Record<string, number>;
  animalLastValues: Record<string, number>;
  initialPlanting: PlantingPick | null;
  flocks: FlockOption[];
  animals: AnimalOption[];
  recentAnimalLogs: AnimalLog[];
}) {
  const [open, setOpen] = useState(!!initialPlanting);
  const [kind, setKind] = useState<"jord" | "dyr" | null>(initialPlanting ? "jord" : null);

  function close() { setOpen(false); setKind(null); }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-medium"
        style={{ background: "rgba(163,230,53,0.12)", border: "1px solid rgba(163,230,53,0.25)", color: "#a3e635" }}>
        <Plus size={15} /> Registrér produktion
      </button>
    );
  }

  return (
    <div className="rounded-xl p-4 space-y-3" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.08)" }}>
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-earth-100">Registrér produktion</p>
        <button type="button" onClick={close} aria-label="Luk"><X size={14} className="text-earth-500" /></button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {([["jord", "Fra jord og træer", "Grøntsager, frugt, bær"], ["dyr", "Fra dyr", "Æg, kød, mælk, honning"]] as const).map(([k, l, sub]) => (
          <button key={k} type="button" onClick={() => setKind(k)}
            className="text-left rounded-lg px-3 py-2"
            style={{
              background: kind === k ? "rgba(163,230,53,0.12)" : "rgba(255,255,255,0.04)",
              border: kind === k ? "1px solid rgba(163,230,53,0.3)" : "1px solid transparent",
            }}>
            <p className="text-sm text-earth-100">{l}</p>
            <p className="text-[11px] text-earth-400">{sub}</p>
          </button>
        ))}
      </div>

      {kind === "jord" && (
        <PlantProductionForm farmId={farmId} products={products} plantings={plantings}
          lastValues={lastValues} initialPlanting={initialPlanting} onDone={close} />
      )}
      {kind === "dyr" && (
        <AnimalProductForm farmId={farmId} defaultOpen lastValues={animalLastValues}
          recentLogs={[]} flocks={flocks} animals={animals} />
      )}
    </div>
  );
}
