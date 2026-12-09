"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, Sprout } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import CheckTaskButton from "./CheckTaskButton";
import HowTo from "@/components/ui/HowTo";
import type { TaskGroup } from "@/lib/taskGrouping";

const DATE_FIELD: Record<string, "sowed_at" | "transplanted_at"> = { såning: "sowed_at", udplantning: "transplanted_at" };

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function fmt(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("da-DK", { day: "numeric", month: "long" });
}
const cropLabel = (c: string, v: string | null) => (v ? `${c} · ${v}` : c);

/**
 * Én samlet række for en dags så-/udplantningsopgaver. Foldes ud til afgrøde og bed. Hver del kan krydses af for sig
 * (med faktisk dato), eller hele dagen på én gang — så man kan nøjes med at nå en del af dagens gøremål.
 */
export default function TaskGroupCard({ group, urgent = false }: { group: TaskGroup; urgent?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [date, setDate] = useState(() => (group.dueDate > todayISO() ? group.dueDate : todayISO()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const crops = useMemo(() => {
    const map = new Map<string, { label: string; qty: number; items: TaskGroup["items"] }>();
    for (const it of group.items) {
      const key = cropLabel(it.info.crop, it.info.variety);
      const c = map.get(key) ?? { label: key, qty: 0, items: [] };
      c.qty += it.info.qty ?? 0;
      c.items.push(it);
      map.set(key, c);
    }
    return [...map.values()];
  }, [group]);

  const title = `${group.kind} ${fmt(group.dueDate)}${group.dueDateEnd && group.dueDateEnd !== group.dueDate ? ` – ${fmt(group.dueDateEnd)}` : ""}`;
  const summary = crops.map(c => `${c.label.split(" · ")[0]}${c.qty ? ` (${c.qty})` : ""}`);
  // samme afgrøde kan optræde med flere sorter — vis hver afgrøde én gang i oversigten
  const summaryText = [...new Set(summary)].join(", ");

  async function checkAll() {
    setBusy(true); setError(null);
    const supabase = createClient();
    const field = DATE_FIELD[group.taskType];
    const ids = group.items.map(i => i.taskId);
    const { error: e1 } = await supabase.from("farm_tasks").update({ status: "done", done_at: new Date().toISOString() }).in("id", ids);
    if (e1) { setError(e1.message); setBusy(false); return; }
    if (field && date) {
      const results = await Promise.all(group.items.map(i =>
        supabase.from("bed_plantings").update({ [field]: date }).eq("id", i.bedPlantingId)));
      const failed = results.find(r => r.error);
      if (failed?.error) { setError(failed.error.message); setBusy(false); return; }
    }
    setBusy(false); setBulk(false);
    router.refresh();
  }

  return (
    <div className="rounded-xl" style={{ background: urgent ? "rgba(196,98,42,0.10)" : "rgba(255,255,255,0.04)" }}>
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full flex items-start gap-3 p-3 text-left">
        <Sprout size={15} className="flex-shrink-0 mt-0.5" style={{ color: "#a3e635" }} />
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold text-earth-50 leading-snug">{title}</span>
          <span className="block text-xs text-earth-300 mt-0.5 leading-snug">
            {summaryText} · {group.items.length} {group.items.length === 1 ? "bed" : "bede"}
          </span>
        </span>
        {open ? <ChevronDown size={16} className="text-earth-400 flex-shrink-0 mt-0.5" /> : <ChevronRight size={16} className="text-earth-400 flex-shrink-0 mt-0.5" />}
      </button>

      {open && (
        <div className="px-3 pb-3 space-y-3">
          {crops.map(c => (
            <div key={c.label} className="space-y-1.5">
              <p className="text-xs font-semibold text-earth-100">
                {c.label}{c.qty ? <span className="text-earth-400 font-normal"> · {c.qty} planter</span> : null}
              </p>
              {c.items.map(it => (
                <div key={it.taskId} className="flex items-start gap-2.5 pl-1">
                  <CheckTaskButton
                    taskId={it.taskId}
                    taskType={it.taskType}
                    estimatedMinutes={it.estimatedMinutes}
                    bedPlantingId={it.bedPlantingId}
                    dueDate={it.dueDate}
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-earth-100 leading-tight">
                      {it.info.bedName ?? "Bed"}{it.info.qty ? <span className="text-earth-400 text-xs"> · {it.info.qty} planter</span> : null}
                    </p>
                    <HowTo text={it.info.text} />
                  </div>
                </div>
              ))}
            </div>
          ))}

          <div className="pt-2 border-t border-white/5 space-y-2">
            {!bulk ? (
              <button type="button" onClick={() => setBulk(true)} className="text-[11px] text-earth-300 hover:text-earth-100 underline">
                Afkryds alle {group.items.length} på én gang
              </button>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-earth-400">Faktisk dato</span>
                  <input type="date" className="input py-1 px-1.5 text-xs" value={date} onChange={e => setDate(e.target.value)} />
                </div>
                {error && <p className="text-[11px]" style={{ color: "#f87171" }}>Kunne ikke gemme: {error}</p>}
                <div className="flex gap-2">
                  <button type="button" onClick={() => { setBulk(false); setError(null); }} disabled={busy}
                    className="flex-1 text-xs py-1.5 rounded-lg text-earth-300" style={{ background: "rgba(255,255,255,0.06)" }}>Annuller</button>
                  <button type="button" onClick={checkAll} disabled={busy}
                    className="flex-1 text-xs py-1.5 rounded-lg disabled:opacity-40" style={{ background: "rgba(163,230,53,0.15)", color: "#a3e635" }}>
                    {busy ? "Gemmer…" : `Marker alle ${group.items.length} som udført`}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
