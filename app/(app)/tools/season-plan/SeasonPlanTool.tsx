"use client";

import { useMemo, useState } from "react";
import {
  Search, ChevronLeft, ChevronRight, ArrowUp, ArrowDown, Trash2, Sprout, CalendarDays, SlidersHorizontal,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { DA_MONTHS, type VarietyOption, type BedOption } from "@/lib/cropPlanning";
import { dateToWeek, resolveProfile, spreadKgOverSeason, weekMonth } from "@/lib/cropTiming";
import { planSeason, type PlanDemand, type PlanResult } from "@/lib/timePlanner";
import {
  expandDemand, newRow, setShare, evenShares, candidatesFor, suggestPicks, sharesOf, type DemandRow,
} from "@/lib/demandVarieties";
import { toPlanBeds } from "@/lib/planBeds";
import { commitSeasonPlan } from "@/lib/seasonPlanCommit";
import { toISODate } from "@/lib/calendarEvents";
import type { DemandProfileRow } from "@/lib/weeklyDemand";
import BulkDemandImport from "./BulkDemandImport";
import WeeklyDemandImport from "./WeeklyDemandImport";
import PlanReview from "./PlanReview";

type Step = "list" | "review";

function totalOf(r: { weeklyKg: Record<number, number> }) {
  return Object.values(r.weeklyKg).reduce((s, x) => s + x, 0);
}

function demandMonths(r: DemandRow, year: number): string {
  const months = [...new Set(Object.keys(r.weeklyKg).map(Number).filter(w => r.weeklyKg[w] > 0).map(w => weekMonth(year, w)))].sort((a, b) => a - b);
  if (months.length === 0) return "";
  const name = (m: number) => DA_MONTHS[m].slice(0, 3);
  return months.length === 1 ? name(months[0]) : `${name(months[0])}–${name(months[months.length - 1])}`;
}

export default function SeasonPlanTool({
  farmId,
  varieties,
  beds,
}: {
  farmId: string;
  varieties: VarietyOption[];
  beds: BedOption[];
}) {
  const now = new Date();
  const [year, setYear] = useState(now.getMonth() >= 8 ? now.getFullYear() + 1 : now.getFullYear());
  const [step, setStep] = useState<Step>("list");
  const [demand, setDemand] = useState<DemandRow[]>([]);
  const [planDemand, setPlanDemand] = useState<PlanDemand[]>([]);
  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [includeExisting, setIncludeExisting] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const router = useRouter();

  const filteredVarieties = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return varieties.slice(0, 30);
    return varieties.filter(v =>
      v.name.toLowerCase().includes(q) ||
      v.crop_species?.name_da.toLowerCase().includes(q) ||
      v.crop_species?.crop_families?.name_da.toLowerCase().includes(q)
    ).slice(0, 20);
  }, [varieties, query]);

  const planBeds = useMemo(() => toPlanBeds(beds, year, includeExisting), [beds, year, includeExisting]);
  const tunnelCount = planBeds.beds.filter(b => b.warm).length;
  const areaM2 = Math.round(planBeds.beds.reduce((s, b) => s + b.lengthM * b.widthM, 0));

  function labelOf(v: VarietyOption) {
    return v.crop_species?.name_da ?? v.name;
  }

  const varietyById = useMemo(() => new Map(varieties.map(v => [v.id, v])), [varieties]);
  const firstVariety = (r: DemandRow) => varietyById.get(r.picks[0]?.varietyId) as VarietyOption;

  function addVariety(v: VarietyOption) {
    const profile = resolveProfile(labelOf(v), v);
    setDemand(d => [...d, newRow({
      id: crypto.randomUUID(), label: labelOf(v), variety: v,
      weeklyKg: spreadKgOverSeason(0, v, profile, year), priority: d.length + 1,
    })]);
    setQuery(""); setShowDropdown(false);
  }

  function addMany(rows: { variety: VarietyOption; kg: number }[]) {
    setDemand(d => [
      ...d,
      ...rows.map((r, i) => newRow({
        id: crypto.randomUUID(),
        label: labelOf(r.variety),
        variety: r.variety,
        weeklyKg: spreadKgOverSeason(r.kg, r.variety, resolveProfile(labelOf(r.variety), r.variety), year),
        priority: d.length + i + 1,
      })),
    ]);
  }

  function loadProfile(rows: DemandProfileRow[]) {
    setDemand(rows.filter(r => r.variety).map((r, i) => newRow({
      id: crypto.randomUUID(), label: r.label, variety: r.variety!, weeklyKg: r.weeklyKg, priority: i + 1,
    })));
  }

  /** Ændrer et samlet kg-tal: ugeforløbet skaleres, eller — hvis der ikke er noget — spredes over høstperioden. */
  function setTotal(id: string, kg: number) {
    setDemand(d => d.map(r => {
      if (r.id !== id) return r;
      const cur = totalOf(r);
      if (cur > 0 && kg > 0) {
        const f = kg / cur;
        return { ...r, weeklyKg: Object.fromEntries(Object.entries(r.weeklyKg).map(([w, x]) => [w, x * f])) };
      }
      const v = firstVariety(r);
      return { ...r, weeklyKg: spreadKgOverSeason(kg, v, resolveProfile(r.label, v), year) };
    }));
  }

  function updatePicks(id: string, fn: (picks: DemandRow["picks"]) => DemandRow["picks"]) {
    setDemand(d => d.map(r => r.id === id ? { ...r, picks: fn(r.picks) } : r));
  }

  function setOverride(id: string, pickIdx: number, key: "yieldKgPerM2" | "startWeeks", value: string) {
    const n = Number(value.replace(",", "."));
    updatePicks(id, ps => ps.map((p, i) => i === pickIdx ? { ...p, overrides: { ...p.overrides, [key]: n > 0 ? n : undefined } } : p));
  }

  function addPick(row: DemandRow, varietyId: string) {
    updatePicks(row.id, ps => evenShares([...ps, { varietyId, weight: 0 }]));
  }

  function removePick(row: DemandRow, idx: number) {
    updatePicks(row.id, ps => {
      if (ps.length <= 1) return ps;
      const rest = ps.filter((_, i) => i !== idx);
      const sum = rest.reduce((t, x) => t + x.weight, 0);
      return rest.map(x => ({ ...x, weight: sum > 0 ? (x.weight / sum) * 100 : 100 / rest.length }));
    });
  }

  function changePickVariety(row: DemandRow, idx: number, varietyId: string) {
    updatePicks(row.id, ps => ps.map((p, i) => i === idx ? { ...p, varietyId, overrides: undefined } : p));
  }

  function removeRow(id: string) {
    setDemand(d => d.filter(r => r.id !== id).map((r, i) => ({ ...r, priority: i + 1 })));
  }

  function moveRow(index: number, dir: -1 | 1) {
    setDemand(d => {
      const next = [...d];
      const j = index + dir;
      if (j < 0 || j >= next.length) return d;
      [next[index], next[j]] = [next[j], next[index]];
      return next.map((r, i) => ({ ...r, priority: i + 1 }));
    });
  }

  function handleCalculate() {
    const active = expandDemand(demand.filter(r => totalOf(r) > 0), varieties);
    const nowWeek = dateToWeek(year, toISODate(new Date()));
    setPlanDemand(active);
    setPlan(planSeason(active, planBeds.beds, { nowWeek, year }));
    setStep("review");
  }

  async function handleConfirm() {
    if (!plan) return;
    setSaving(true); setSaveError(null);
    const supabase = createClient();
    const bedNames = new Map(planBeds.beds.map(b => [b.id, b.name]));
    const res = await commitSeasonPlan(supabase, { farmId, year, crops: plan.crops, demand: planDemand, bedNames });
    setSaving(false);
    if (res.error) { setSaveError(res.error); return; }
    router.push("/farming/beds");
  }

  // ═══ LISTE ═══════════════════════════════════════════════════════════════
  if (step === "list") {
    const totalKg = Math.round(demand.reduce((s, r) => s + totalOf(r), 0));
    return (
      <div className="space-y-4">
        <div className="rounded-2xl p-4 space-y-4" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-widest text-earth-400">Hvad har restauranten brug for?</h2>
              <p className="text-[11px] text-earth-500 mt-1">
                Behovet fordeles over sæsonen, og bedene bruges flere gange: når en afgrøde er høstet, plantes den næste. Listen gemmes ikke før du bekræfter planen.
              </p>
            </div>
            <div className="flex-shrink-0">
              <label className="label text-[9px]">Sæson</label>
              <select className="input text-xs py-1.5" value={year} onChange={e => setYear(Number(e.target.value))}>
                {[now.getFullYear(), now.getFullYear() + 1, now.getFullYear() + 2].filter((y, i, a) => a.indexOf(y) === i).map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
          </div>

          <p className="text-[11px] text-earth-500">
            Plads: {planBeds.beds.length} bede, ca. {areaM2} m²{tunnelCount > 0 ? `, heraf ${tunnelCount} i polytunnel` : ", ingen polytunnel oprettet"}.
            {planBeds.existingCount > 0 && (
              <label className="flex items-center gap-1.5 mt-1.5 cursor-pointer">
                <input type="checkbox" checked={includeExisting} onChange={e => setIncludeExisting(e.target.checked)} />
                Tag højde for de {planBeds.existingCount} plantninger, der allerede står i bedene
              </label>
            )}
          </p>

          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-earth-500" />
            <input className="input w-full pl-9" value={query}
              onChange={(e) => { setQuery(e.target.value); setShowDropdown(true); }}
              onFocus={() => setShowDropdown(true)}
              placeholder="Tilføj afgrøde — søg sort, art eller familie…" />
            {showDropdown && filteredVarieties.length > 0 && (
              <div className="absolute z-20 w-full mt-1 rounded-xl overflow-hidden shadow-xl max-h-72 overflow-y-auto"
                style={{ background: "var(--surface-raised)", border: "1px solid rgba(255,255,255,0.12)" }}>
                {filteredVarieties.map((v) => (
                  <button key={v.id} type="button" onClick={() => addVariety(v)}
                    className="w-full text-left px-3 py-2.5 hover:brightness-110 transition-all border-b border-white/5 last:border-0">
                    <p className="text-sm text-earth-100">{v.name}</p>
                    <p className="text-[10px] text-earth-500">
                      {v.crop_species?.name_da}
                      {v.crop_species?.crop_families?.name_da && ` · ${v.crop_species.crop_families.name_da}`}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>

          <WeeklyDemandImport varieties={varieties} onLoad={loadProfile} />
          <BulkDemandImport varieties={varieties} onAdd={addMany} />
        </div>

        {demand.length > 0 && (
          <div className="rounded-2xl overflow-hidden" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
            <p className="px-4 pt-3 pb-2 text-[10px] font-semibold uppercase tracking-widest text-earth-500">
              Behovsliste ({demand.length}) · ca. {totalKg} kg · prioritet 1 øverst
            </p>
            <div className="divide-y divide-white/5">
              {demand.map((row, i) => {
                const v0 = firstVariety(row);
                if (!v0) return null;
                const profile = resolveProfile(row.label, v0);
                const open = editing === row.id;
                const shares = sharesOf(row.picks);
                const total = totalOf(row);
                const cands = candidatesFor(row, varieties);
                const unused = cands.filter(c => !row.picks.some(p => p.varietyId === c.id));
                return (
                  <div key={row.id} className="px-4 py-3 space-y-2">
                    <div className="flex items-center gap-3">
                      <div className="flex flex-col gap-0.5 flex-shrink-0">
                        <button type="button" disabled={i === 0} onClick={() => moveRow(i, -1)}
                          className="text-earth-500 hover:text-earth-200 disabled:opacity-20 transition-colors"><ArrowUp size={13} /></button>
                        <button type="button" disabled={i === demand.length - 1} onClick={() => moveRow(i, 1)}
                          className="text-earth-500 hover:text-earth-200 disabled:opacity-20 transition-colors"><ArrowDown size={13} /></button>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-earth-100 truncate">
                          {row.label} · {row.picks.length === 1
                            ? v0.name
                            : row.picks.map((p, k) => `${varietyById.get(p.varietyId)?.name ?? "?"} ${Math.round(shares[k] * 100)} %`).join(", ")}
                        </p>
                        <p className="text-[10px] text-earth-500">
                          {demandMonths(row, year) || "ingen mængde endnu"}
                          {profile.warm && " · polytunnel"}
                          {row.picks.length > 1 && ` · ${row.picks.length} sorter`}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <input type="number" min="0" step="1" className="input w-20 px-2 text-xs text-right"
                          value={Math.round(total * 10) / 10 || ""} placeholder="kg"
                          onChange={e => setTotal(row.id, Math.max(0, Number(e.target.value) || 0))} />
                        <span className="text-[10px] text-earth-500">kg</span>
                      </div>
                      <button type="button" onClick={() => setEditing(open ? null : row.id)}
                        className="text-earth-600 hover:text-earth-200 transition-colors flex-shrink-0" title="Vælg sorter og ret tal">
                        <SlidersHorizontal size={14} />
                      </button>
                      <button type="button" onClick={() => removeRow(row.id)}
                        className="text-earth-600 hover:text-red-400 transition-colors flex-shrink-0"><Trash2 size={14} /></button>
                    </div>
                    {open && (
                      <div className="pl-8 space-y-3">
                        {row.picks.map((p, k) => {
                          const v = varietyById.get(p.varietyId);
                          if (!v) return null;
                          const prof = resolveProfile(row.label, v);
                          const ov = p.overrides;
                          return (
                            <div key={p.varietyId + k} className="rounded-xl p-2.5 space-y-2" style={{ background: "rgba(255,255,255,0.03)" }}>
                              <div className="flex items-center gap-2">
                                <select className="input flex-1 min-w-0 text-xs py-1.5" value={p.varietyId}
                                  onChange={e => changePickVariety(row, k, e.target.value)}>
                                  {cands.filter(c => c.id === p.varietyId || !row.picks.some(x => x.varietyId === c.id)).map(c => (
                                    <option key={c.id} value={c.id}>{c.name}</option>
                                  ))}
                                </select>
                                {row.picks.length > 1 && (
                                  <>
                                    <input type="number" min="0" max="100" step="5" className="input w-16 px-2 text-xs text-right"
                                      value={Math.round(shares[k] * 100)}
                                      onChange={e => updatePicks(row.id, ps => setShare(ps, k, Number(e.target.value) || 0))} />
                                    <span className="text-[10px] text-earth-500 w-14">% · {Math.round(total * shares[k] * 10) / 10} kg</span>
                                    <button type="button" onClick={() => removePick(row, k)}
                                      className="text-earth-600 hover:text-red-400 transition-colors flex-shrink-0"><Trash2 size={13} /></button>
                                  </>
                                )}
                              </div>
                              <p className="text-[10px] text-earth-500">
                                {(ov?.yieldKgPerM2 ?? prof.yieldKgPerM2).toLocaleString("da-DK", { maximumFractionDigits: 1 })} kg/m²
                                {" · "}{ov?.startWeeks ?? prof.startWeeks} uger til høst
                                {v.row_spacing_cm && v.plant_spacing_cm ? ` · ${v.row_spacing_cm}×${v.plant_spacing_cm} cm` : ""}
                                {v.harvest_from_month ? ` · høst ${DA_MONTHS[v.harvest_from_month].slice(0, 3)}–${DA_MONTHS[v.harvest_to_month ?? v.harvest_from_month].slice(0, 3)}` : ""}
                              </p>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="label text-[9px]">Udbytte, kg pr. m²</label>
                                  <input className="input w-full text-xs py-1.5" inputMode="decimal"
                                    placeholder={String(Math.round(prof.yieldKgPerM2 * 10) / 10)}
                                    value={ov?.yieldKgPerM2 ?? ""} onChange={e => setOverride(row.id, k, "yieldKgPerM2", e.target.value)} />
                                  <p className="text-[9px] text-earth-600 mt-0.5">{prof.sources.yield === "database" ? "fra databasen" : "standardværdi"}</p>
                                </div>
                                <div>
                                  <label className="label text-[9px]">Uger fra plantning til høst</label>
                                  <input className="input w-full text-xs py-1.5" inputMode="numeric"
                                    placeholder={String(prof.startWeeks)}
                                    value={ov?.startWeeks ?? ""} onChange={e => setOverride(row.id, k, "startWeeks", e.target.value)} />
                                  <p className="text-[9px] text-earth-600 mt-0.5">{prof.sources.timing === "database" ? "fra databasen" : "standardværdi"}</p>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                        <div className="flex flex-wrap items-center gap-2">
                          {unused.length > 0 && (
                            <select className="input text-xs py-1.5" value="" onChange={e => e.target.value && addPick(row, e.target.value)}>
                              <option value="">+ Tilføj sort…</option>
                              {unused.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                          )}
                          {row.picks.length > 1 && (
                            <button type="button" className="text-[11px] text-earth-400 hover:text-earth-200 underline"
                              onClick={() => updatePicks(row.id, ps => evenShares(ps))}>Fordel ligeligt</button>
                          )}
                          {cands.length > 1 && (
                            <button type="button" className="text-[11px] text-earth-400 hover:text-earth-200 underline"
                              onClick={() => updatePicks(row.id, () => suggestPicks(row, varieties))}>Foreslå sorter</button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <button type="button" disabled={demand.length === 0} onClick={handleCalculate}
          className="w-full btn-primary py-3 disabled:opacity-40 flex items-center justify-center gap-2">
          Lav tidsplan
          <ChevronRight size={16} />
        </button>
        {demand.length === 0 && <p className="text-center text-[11px] text-earth-600">Tilføj mindst én afgrøde for at fortsætte</p>}
      </div>
    );
  }

  // ═══ GENNEMSYN ═══════════════════════════════════════════════════════════
  return (
    <div className="space-y-4">
      <button type="button" onClick={() => setStep("list")}
        className="flex items-center gap-1.5 text-sm text-earth-400 hover:text-earth-200 transition-colors -ml-1">
        <ChevronLeft size={16} /> Tilbage til behovsliste
      </button>

      {plan && <PlanReview plan={plan} year={year} />}

      {saveError && <p className="text-[12px]" style={{ color: "#f87171" }}>Kunne ikke oprette alt: {saveError}</p>}
      <button type="button" disabled={saving || !plan || plan.crops.every(c => c.batches.length === 0)} onClick={handleConfirm}
        className="w-full btn-primary py-3 text-sm disabled:opacity-40 flex items-center justify-center gap-2">
        <Sprout size={16} />
        {saving ? "Opretter…" : "Implementér planen"}
      </button>
      <p className="text-center text-[11px] text-earth-600 flex items-center justify-center gap-1">
        <CalendarDays size={11} />
        Opretter planlagte plantninger i bedene, opgaver i kalenderen og frøindkøbslisten
      </p>
    </div>
  );
}
