"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";

function openPicker(e: React.MouseEvent<HTMLInputElement>) {
  try { (e.currentTarget as HTMLInputElement).showPicker?.(); } catch { /* ikke understøttet */ }
}

const UNITS = ["kg", "stk", "liter", "bundt"] as const;
const CUSTOMER_TYPES = [
  { v: "gårdsalg", l: "Gårdsalg" }, { v: "restaurant", l: "Restaurant" },
  { v: "butik", l: "Butik" }, { v: "privat", l: "Privat" }, { v: "andet", l: "Andet" },
] as const;

function VatToggle({ vat, setVat }: { vat: boolean; setVat: (v: boolean) => void }) {
  return (
    <div>
      <label className="label text-[10px]">Beløbet er</label>
      <div className="flex gap-1 mt-1">
        {[{ v: false, l: "Eks. moms" }, { v: true, l: "Inkl. moms" }].map(o => (
          <button key={String(o.v)} type="button" onClick={() => setVat(o.v)}
            className="flex-1 py-1 rounded-lg text-xs transition-colors"
            style={{ background: vat === o.v ? "var(--clay, #c4622a)" : "var(--surface)", color: vat === o.v ? "#fff" : "var(--text-muted)" }}>
            {o.l}
          </button>
        ))}
      </div>
    </div>
  );
}

export type PlantingPick = { id: string; bedId: string; crop: string; label: string };

/** Registrering af høst fra afgrøder, frugt og andet fra jorden eller træerne */
export default function PlantProductionForm({
  farmId, products, plantings, lastValues, initialPlanting, onDone,
}: {
  farmId: string;
  products: string[];                     // forslag: afgrøder og tidligere produkter
  plantings: PlantingPick[];              // aktive plantninger, så en høst kan knyttes til et bed
  lastValues: Record<string, number>;     // "tomat|kg" -> sidst brugte indkøbspris
  initialPlanting?: PlantingPick | null;
  onDone: () => void;
}) {
  const [product, setProduct] = useState(initialPlanting?.crop ?? "");
  const [plantingId, setPlantingId] = useState(initialPlanting?.id ?? "");
  const [date, setDate] = useState(() => {
    const d = new Date(); const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  });
  const [qty, setQty] = useState("");
  const [unit, setUnit] = useState<typeof UNITS[number]>("kg");
  const [use, setUse] = useState<"eget" | "solgt">("eget");
  const [value, setValue] = useState("");
  const [price, setPrice] = useState("");
  const [vat, setVat] = useState(false);
  const [customerType, setCustomerType] = useState<string>("gårdsalg");
  const [soldTo, setSoldTo] = useState("");
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  const supabase = createClient();

  const lastKey = `${product.trim().toLocaleLowerCase("da")}|${unit}`;
  const last = lastValues[lastKey];
  const matching = plantings.filter(p => p.crop.toLocaleLowerCase("da") === product.trim().toLocaleLowerCase("da"));
  const planting = plantings.find(p => p.id === plantingId) ?? null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!qty || !product.trim()) return;
    setSaving(true);
    const v = value ? Number(value) : last;
    await supabase.from("harvest_logs").insert({
      farm_id: farmId,
      planting_id: planting?.id ?? null,
      bed_id: planting?.bedId ?? null,
      harvest_date: date,
      product_name: product.trim(),
      quantity_kg: Number(qty),
      quantity_unit: unit,
      use_type: use,
      value_per_unit: use === "eget" && v != null ? v : null,
      price_per_kg: use === "solgt" && price ? Number(price) : null,
      customer_type: use === "solgt" ? customerType : null,
      sold_to: use === "solgt" ? (soldTo || null) : null,
      vat_included: vat,
    });
    setSaving(false);
    router.refresh();
    onDone();
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <div>
        <label className="label text-[10px]">Hvad er det?</label>
        <input className="input w-full mt-0.5 text-sm" list="production-products" placeholder="fx Tomat, Æbler, Hindbær"
          value={product} onChange={e => { setProduct(e.target.value); if (initialPlanting && e.target.value !== initialPlanting.crop) setPlantingId(""); }} />
        <datalist id="production-products">{products.map(p => <option key={p} value={p} />)}</datalist>
      </div>

      {matching.length > 0 && (
        <div>
          <label className="label text-[10px]">Fra hvilket bed? (valgfrit)</label>
          <select className="input w-full mt-0.5 text-xs" value={plantingId} onChange={e => setPlantingId(e.target.value)}>
            <option value="">Ved ikke / ikke fra et bed</option>
            {matching.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label text-[10px]">Dato</label>
          <input type="date" className="input w-full mt-0.5 text-xs cursor-pointer"
            value={date} onClick={openPicker} onChange={e => setDate(e.target.value)} />
        </div>
        <div>
          <label className="label text-[10px]">Mængde</label>
          <div className="flex gap-1 mt-0.5">
            <input type="number" step="0.1" min="0" className="input flex-1 text-xs" placeholder="0"
              value={qty} onChange={e => setQty(e.target.value)} />
            <select className="input w-20 text-xs" value={unit} onChange={e => setUnit(e.target.value as typeof UNITS[number])}>
              {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
        </div>
      </div>

      <div>
        <label className="label text-[10px]">Hvad er der sket med det?</label>
        <div className="flex gap-1 mt-1">
          {([["eget", "Brugt i eget køkken"], ["solgt", "Solgt"]] as const).map(([v, l]) => (
            <button key={v} type="button" onClick={() => setUse(v)}
              className="flex-1 py-1.5 rounded-lg text-xs font-medium transition-colors"
              style={{
                background: use === v ? "rgba(163,230,53,0.15)" : "var(--surface)",
                color: use === v ? "#a3e635" : "var(--text-muted)",
                border: use === v ? "1px solid rgba(163,230,53,0.3)" : "1px solid transparent",
              }}>{l}</button>
          ))}
        </div>
      </div>

      {use === "eget" ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label text-[10px]">Indkøbspris (kr pr. {unit})</label>
              <input type="number" step="0.5" min="0" className="input w-full mt-0.5 text-xs"
                placeholder={last != null ? `${last} (sidst)` : "fx 45"}
                value={value} onChange={e => setValue(e.target.value)} />
            </div>
            <VatToggle vat={vat} setVat={setVat} />
          </div>
          <p className="text-[10px] text-earth-500">Hvad det ville have kostet at købe ind. Det er det, firmaet sparer. Tomt felt bruger sidste pris.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label text-[10px]">Salgspris (kr pr. {unit})</label>
              <input type="number" step="0.5" min="0" className="input w-full mt-0.5 text-xs" placeholder="—"
                value={price} onChange={e => setPrice(e.target.value)} />
            </div>
            <VatToggle vat={vat} setVat={setVat} />
          </div>
          <div>
            <label className="label text-[10px]">Solgt til</label>
            <div className="flex flex-wrap gap-1.5 mt-1">
              {CUSTOMER_TYPES.map(c => (
                <button key={c.v} type="button" onClick={() => setCustomerType(c.v)}
                  className="px-2.5 py-1 rounded-lg text-xs transition-colors"
                  style={{
                    background: customerType === c.v ? "rgba(163,230,53,0.15)" : "var(--surface)",
                    color: customerType === c.v ? "#a3e635" : "var(--text-muted)",
                    border: customerType === c.v ? "1px solid rgba(163,230,53,0.3)" : "1px solid transparent",
                  }}>{c.l}</button>
              ))}
            </div>
          </div>
          <input className="input w-full text-xs" placeholder="Kundenavn (valgfrit)" value={soldTo} onChange={e => setSoldTo(e.target.value)} />
        </>
      )}

      <button type="submit" disabled={saving || !qty || !product.trim()} className="w-full btn-primary text-sm py-2 disabled:opacity-40">
        {saving ? "Gemmer…" : "Gem"}
      </button>
    </form>
  );
}
