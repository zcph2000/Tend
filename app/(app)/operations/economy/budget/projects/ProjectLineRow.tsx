"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { VAT_FACTOR } from "@/lib/economyOverview";
import DeleteRowButton from "./DeleteRowButton";

export type LineEntry = { id: string; date: string; amount: number };

const DA_MONTHS = ["jan","feb","mar","apr","maj","jun","jul","aug","sep","okt","nov","dec"];
function fmtShort(d: string) {
  const date = new Date(d);
  return `${date.getDate()}. ${DA_MONTHS[date.getMonth()]}`;
}
const kr = (n: number) => `${Math.round(n).toLocaleString("da-DK")} kr`;
function today() {
  const d = new Date(); const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Én linje i et opstartsbudget: tryk på "faktisk" for at taste, hvad der er brugt */
export default function ProjectLineRow({
  farmId, projectId, lineId, category, categoryLabel, description, estimated, entries,
}: {
  farmId: string; projectId: string; lineId: string; category: string; categoryLabel: string;
  description: string | null; estimated: number; entries: LineEntry[];
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [vatIncl, setVatIncl] = useState(false);
  const [date, setDate] = useState(today());
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  const supabase = createClient();
  const actual = entries.reduce((s, e) => s + e.amount, 0);

  async function add() {
    if (!amount) return;
    setSaving(true);
    const ex = vatIncl ? Math.round(Number(amount) / VAT_FACTOR * 100) / 100 : Number(amount);
    await supabase.from("farm_expenses").insert({
      farm_id: farmId, date, category,
      description: description || categoryLabel,
      amount_dkk: -ex, project_id: projectId, budget_line_id: lineId,
    });
    setSaving(false); setAmount(""); setOpen(false);
    router.refresh();
  }

  async function removeEntry(id: string) {
    await supabase.from("farm_expenses").delete().eq("id", id);
    router.refresh();
  }

  return (
    <div className="px-4 py-3">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm text-earth-100">{description || categoryLabel}</p>
          <p className="text-[11px] text-earth-500 mt-0.5">{description ? `${categoryLabel} · ` : ""}Skøn: {kr(estimated)}</p>
        </div>
        <button type="button" onClick={() => setOpen(v => !v)} className="text-right flex-shrink-0 rounded-lg px-2 py-1"
          style={{ background: "rgba(255,255,255,0.05)" }}>
          <p className="text-sm font-semibold" style={{ color: actual === 0 ? "var(--text-muted)" : actual <= estimated ? "#a3e635" : "#f87171" }}>
            {kr(actual)}
          </p>
          <p className="text-[10px] text-earth-500">{open ? "luk" : "faktisk · tryk"}</p>
        </button>
        <DeleteRowButton table="budget_lines" id={lineId} />
      </div>

      {open && (
        <div className="mt-3 space-y-2 rounded-lg p-3" style={{ background: "rgba(255,255,255,0.03)" }}>
          {entries.length > 0 && (
            <div className="space-y-1">
              {entries.map(e => (
                <div key={e.id} className="flex items-center justify-between text-xs text-earth-300">
                  <span>{fmtShort(e.date)}</span>
                  <span className="flex items-center gap-2">
                    {kr(e.amount)}
                    <button type="button" onClick={() => removeEntry(e.id)} title="Slet" aria-label="Slet"><X size={12} className="text-earth-500" /></button>
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label text-[10px]">Brugt (kr)</label>
              <input type="number" step="1" min="0" autoFocus className="input w-full mt-0.5 text-xs" placeholder="0"
                value={amount} onChange={e => setAmount(e.target.value)} />
            </div>
            <div>
              <label className="label text-[10px]">Dato</label>
              <input type="date" className="input w-full mt-0.5 text-xs" value={date} onChange={e => setDate(e.target.value)} />
            </div>
          </div>
          <div className="flex gap-1">
            {[{ v: false, l: "Eks. moms" }, { v: true, l: "Inkl. moms" }].map(o => (
              <button key={String(o.v)} type="button" onClick={() => setVatIncl(o.v)}
                className="flex-1 py-1 rounded-lg text-xs"
                style={{ background: vatIncl === o.v ? "var(--clay, #c4622a)" : "var(--surface-raised)", color: vatIncl === o.v ? "#fff" : "var(--text-muted)" }}>
                {o.l}
              </button>
            ))}
          </div>
          <button type="button" onClick={add} disabled={saving || !amount} className="w-full btn-primary text-sm py-2 disabled:opacity-40">
            {saving ? "Gemmer…" : "Læg til"}
          </button>
          <p className="text-[10px] text-earth-500">Beløbet lægges til det, der allerede er brugt på linjen. Du kan også registrere udgifter på forsiden og vælge dette opstartsbudget.</p>
        </div>
      )}
    </div>
  );
}
