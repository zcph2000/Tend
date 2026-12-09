"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import ExpenseForm, { type ExpenseRecord, type DepartmentOption, type ProjectOption } from "./ExpenseForm";
import { type FlockOption } from "./AnimalProductForm";
import { VAT_FACTOR } from "@/lib/economyOverview";

export type EditableProduction = {
  table: "harvest_logs" | "animal_product_logs";
  id: string;
  date: string;
  product: string;
  quantity: number;
  unit: string;
  use: "eget" | "solgt";
  unitPrice: number | null;      // som indtastet (inkl. eller eks. moms efter vatIncluded)
  vatIncluded: boolean;
  customer: string | null;
};

export type RecentItem = {
  key: string;
  date: string;
  dateLabel: string;
  title: string;
  sub: string;
  amountText: string;
  color: string;
  production?: EditableProduction;
  expense?: ExpenseRecord;
};

function ProductionEdit({ p, onDone }: { p: EditableProduction; onDone: () => void }) {
  const [date, setDate] = useState(p.date);
  const [qty, setQty] = useState(String(p.quantity));
  const [use, setUse] = useState(p.use);
  const [price, setPrice] = useState(p.unitPrice != null ? String(p.unitPrice) : "");
  const [vat, setVat] = useState(p.vatIncluded);
  const [customer, setCustomer] = useState(p.customer ?? "");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const router = useRouter();
  const supabase = createClient();
  const harvest = p.table === "harvest_logs";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const n = price ? Number(price) : null;
    if (harvest) {
      await supabase.from("harvest_logs").update({
        harvest_date: date, quantity_kg: Number(qty), use_type: use, vat_included: vat,
        price_per_kg: use === "solgt" ? n : null,
        value_per_unit: use === "eget" ? n : null,
        sold_to: use === "solgt" ? (customer || null) : null,
        customer_type: use === "solgt" ? undefined : null,
      }).eq("id", p.id);
    } else {
      await supabase.from("animal_product_logs").update({
        log_date: date, quantity: Number(qty), vat_included: vat,
        sold_to_type: use === "eget" ? "ikke_solgt" : (p.use === "solgt" ? undefined : "gårdsalg"),
        price_per_unit: use === "solgt" ? n : null,
        value_per_unit: use === "eget" ? n : null,
        sold_to_name: use === "solgt" ? (customer || null) : null,
      }).eq("id", p.id);
    }
    setSaving(false);
    router.refresh();
    onDone();
  }

  async function del() {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setSaving(true);
    await supabase.from(p.table).delete().eq("id", p.id);
    setSaving(false);
    router.refresh();
    onDone();
  }

  return (
    <form onSubmit={save} className="rounded-xl p-4 space-y-3" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.08)" }}>
      <p className="text-xs font-semibold text-earth-300">Ret registrering: {p.product}</p>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label text-[10px]">Dato</label>
          <input type="date" className="input w-full mt-0.5 text-xs" value={date} onChange={e => setDate(e.target.value)} />
        </div>
        <div>
          <label className="label text-[10px]">Mængde ({p.unit})</label>
          <input type="number" step="0.1" min="0" className="input w-full mt-0.5 text-xs" value={qty} onChange={e => setQty(e.target.value)} />
        </div>
      </div>
      <div className="flex gap-1">
        {([["eget", "Eget køkken"], ["solgt", "Solgt"]] as const).map(([v, l]) => (
          <button key={v} type="button" onClick={() => setUse(v)}
            className="flex-1 py-1.5 rounded-lg text-xs font-medium"
            style={{ background: use === v ? "rgba(163,230,53,0.15)" : "var(--surface-raised)", color: use === v ? "#a3e635" : "var(--text-muted)" }}>
            {l}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label text-[10px]">{use === "solgt" ? "Salgspris" : "Indkøbspris"} (kr pr. {p.unit})</label>
          <input type="number" step="0.5" min="0" className="input w-full mt-0.5 text-xs" value={price} onChange={e => setPrice(e.target.value)} />
        </div>
        <div>
          <label className="label text-[10px]">Beløbet er</label>
          <div className="flex gap-1 mt-1">
            {[{ v: false, l: "Eks. moms" }, { v: true, l: "Inkl. moms" }].map(o => (
              <button key={String(o.v)} type="button" onClick={() => setVat(o.v)}
                className="flex-1 py-1 rounded-lg text-xs"
                style={{ background: vat === o.v ? "var(--clay, #c4622a)" : "var(--surface-raised)", color: vat === o.v ? "#fff" : "var(--text-muted)" }}>
                {o.l}
              </button>
            ))}
          </div>
        </div>
      </div>
      {use === "solgt" && (
        <input className="input w-full text-xs" placeholder="Kundenavn (valgfrit)" value={customer} onChange={e => setCustomer(e.target.value)} />
      )}
      <p className="text-[10px] text-earth-500">Økonomien regner eks. moms{vat && price ? ` (${Math.round(Number(price) / VAT_FACTOR * 100) / 100} kr pr. ${p.unit})` : ""}.</p>
      <div className="flex gap-2">
        <button type="button" onClick={del} disabled={saving}
          className="py-2 px-3 rounded-xl text-sm font-medium"
          style={{ background: confirmDelete ? "#dc2626" : "rgba(239,68,68,0.12)", color: confirmDelete ? "#fff" : "#f87171" }}>
          {confirmDelete ? "Bekræft sletning" : "Slet"}
        </button>
        <button type="button" onClick={onDone} className="btn-secondary flex-1 text-sm py-2">Annuller</button>
        <button type="submit" disabled={saving || !qty} className="flex-1 btn-primary text-sm py-2 disabled:opacity-40">{saving ? "Gemmer…" : "Gem"}</button>
      </div>
    </form>
  );
}

/** Seneste registreringer — tryk på en række for at rette eller slette den */
export default function RecentList({
  items, farmId, flocks, departments, projects, products,
}: {
  items: RecentItem[];
  farmId: string;
  flocks: FlockOption[];
  departments: DepartmentOption[];
  projects: ProjectOption[];
  products: string[];
}) {
  const [editing, setEditing] = useState<string | null>(null);

  function row(r: RecentItem) {
    if (editing === r.key) {
      return (
        <div key={r.key} className="p-3">
          {r.production && <ProductionEdit p={r.production} onDone={() => setEditing(null)} />}
          {r.expense && (
            <ExpenseForm farmId={farmId} flocks={flocks} departments={departments} projects={projects}
              products={products} existing={r.expense} onDone={() => setEditing(null)} />
          )}
        </div>
      );
    }
    return (
      <button key={r.key} type="button" onClick={() => setEditing(r.key)}
        className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-white/5">
        <span className="text-[11px] text-earth-500 w-14 flex-shrink-0">{r.dateLabel}</span>
        <div className="flex-1 min-w-0">
          <p className="text-sm text-earth-100 truncate">{r.title}</p>
          <p className="text-[11px] text-earth-400 truncate">{r.sub}</p>
        </div>
        <span className="text-xs font-semibold flex-shrink-0 flex items-center gap-1.5" style={{ color: r.color }}>
          {r.amountText}
          <Pencil size={11} className="text-earth-600" />
        </span>
      </button>
    );
  }

  const first = items.slice(0, 10);
  const rest = items.slice(10, 60);
  return (
    <>
      <div className="divide-y divide-white/5">{first.map(row)}</div>
      {rest.length > 0 && (
        <details className="group border-t border-white/5">
          <summary className="list-none cursor-pointer px-4 py-2.5 text-[11px] text-earth-400 select-none">
            <span className="group-open:hidden">Vis {rest.length} ældre ›</span><span className="hidden group-open:inline">Skjul ‹</span>
          </summary>
          <div className="divide-y divide-white/5">{rest.map(row)}</div>
        </details>
      )}
    </>
  );
}
