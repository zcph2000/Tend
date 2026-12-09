"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Counts = { fromPlan: number; others: number; wideTasks: number };

/**
 * Sletter en sæsonplan igen: de planlagte plantninger (og deres opgaver) og de samlede indkøbs-/forspiringsopgaver.
 * Rører aldrig sektioner, bede, plantninger der er i gang eller høstet, eller andre opgaver.
 */
export default function DeletePlanButton({ farmId, year }: { farmId: string; year: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [includeOthers, setIncludeOthers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function load() {
    const supabase = createClient();
    const planted = () => supabase.from("bed_plantings").select("id", { count: "exact", head: true })
      .eq("farm_id", farmId).eq("season", year).eq("status", "planlagt");
    const [a, b, c] = await Promise.all([
      planted().eq("plan_year", year),
      planted().is("plan_year", null),
      supabase.from("farm_tasks").select("id", { count: "exact", head: true })
        .eq("farm_id", farmId).eq("plan_year", year).eq("status", "pending").is("bed_planting_id", null),
    ]);
    setCounts({ fromPlan: a.count ?? 0, others: b.count ?? 0, wideTasks: c.count ?? 0 });
  }

  useEffect(() => { setCounts(null); setDone(null); void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [year, farmId]);

  if (!counts || (counts.fromPlan + counts.others + counts.wideTasks === 0 && !done)) return null;

  async function remove() {
    setBusy(true); setError(null);
    const supabase = createClient();
    let q = supabase.from("bed_plantings").select("id")
      .eq("farm_id", farmId).eq("season", year).eq("status", "planlagt");
    q = includeOthers ? q.or(`plan_year.eq.${year},plan_year.is.null`) : q.eq("plan_year", year);
    const { data: rows, error: selErr } = await q;
    if (selErr) { setError(selErr.message); setBusy(false); return; }
    const ids = (rows ?? []).map(r => r.id as string);

    // Plantningernes egne opgaver slettes sammen med dem (cascade); her tages kun dem uden bed
    for (let i = 0; i < ids.length; i += 100) {
      const { error: delErr } = await supabase.from("bed_plantings").delete().in("id", ids.slice(i, i + 100));
      if (delErr) { setError(delErr.message); setBusy(false); return; }
    }
    const { error: taskErr } = await supabase.from("farm_tasks").delete()
      .eq("farm_id", farmId).eq("plan_year", year).eq("status", "pending").is("bed_planting_id", null);
    if (taskErr) { setError(taskErr.message); setBusy(false); return; }

    setBusy(false); setOpen(false); setIncludeOthers(false);
    setDone(`Slettede ${ids.length} planlagte plantninger og deres opgaver.`);
    await load();
    router.refresh();
  }

  return (
    <div className="rounded-2xl px-4 py-3 space-y-2" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
      {done && <p className="text-[11px] text-earth-300">{done}</p>}
      {!open && counts.fromPlan + counts.others + counts.wideTasks > 0 && (
        <button type="button" onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1.5 text-[11px] text-earth-400 hover:text-red-400 transition-colors">
          <Trash2 size={12} /> Slet sæsonplanen for {year}…
        </button>
      )}
      {open && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-earth-200">Slet sæsonplanen for {year}</p>
          <p className="text-[11px] text-earth-400">
            {counts.fromPlan} planlagte plantninger fra sæsonplanen og deres opgaver slettes
            {counts.wideTasks > 0 ? `, samt ${counts.wideTasks} samlede opgaver (frøindkøb og forspiring)` : ""}.
            Sektioner, bede og alt der allerede er sået, plantet eller høstet bliver stående.
          </p>
          {counts.others > 0 && (
            <label className="flex items-start gap-2 text-[11px] text-earth-300 cursor-pointer">
              <input type="checkbox" className="mt-0.5" checked={includeOthers} onChange={e => setIncludeOthers(e.target.checked)} />
              <span>
                Tag også de {counts.others} andre planlagte plantninger i {year} med (oprettet før planen blev mærket, eller
                tilføjet i hånden). Vælg det, hvis hele den nuværende plan stammer fra sæsonplanen.
              </span>
            </label>
          )}
          {error && <p className="text-[11px]" style={{ color: "#f87171" }}>Kunne ikke slette: {error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => { setOpen(false); setIncludeOthers(false); }} disabled={busy}
              className="flex-1 text-xs py-2 rounded-lg text-earth-300" style={{ background: "rgba(255,255,255,0.06)" }}>Annuller</button>
            <button type="button" onClick={remove} disabled={busy || (counts.fromPlan === 0 && !includeOthers && counts.wideTasks === 0)}
              className="flex-1 text-xs py-2 rounded-lg disabled:opacity-40"
              style={{ background: "rgba(248,113,113,0.18)", color: "#f87171" }}>
              {busy ? "Sletter…" : "Slet planen"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
