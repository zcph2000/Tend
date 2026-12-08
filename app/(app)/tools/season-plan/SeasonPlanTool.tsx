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
import { toPlanBeds } from "@/lib/planBeds";
import { commitSeasonPlan } from "@/lib/seasonPlanCommit";
import { toISODate } from "@/lib/calendarEvents";
import type { DemandProfileRow } from "@/lib/weeklyDemand";
import BulkDemandImport from "./BulkDemandImport";
import WeeklyDemandImport from "./WeeklyDemandImport";
import PlanReview from "./PlanReview";

type Step = "list" | "review";

function totalOf(r: PlanDemand) {
  return Object.values(r.weeklyKg).reduce((s, x) => s + x, 0);
}

function demandMonths(r: PlanDemand, year: number): string {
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
  const [demand, setDemand] = useState<PlanDemand[]>([]);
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

  function addVariety(v: VarietyOption) {
    const profile = resolveProfile(labelOf(v), v);
    setDemand(d => [...d, {
      id: crypto.randomUUID(), label: labelOf(v), variety: v,
      weeklyKg: spreadKgOverSeason(0, v, profile, year), priority: d.length + 1,
    }]);
    setQuery(""); setShowDropdown(false);
  }

  function addMany(rows: { variety: VarietyOption; kg: number }[]) {
    setDemand(d => [
      ...d,
      ...rows.map((r, i) => ({
        id: crypto.randomUUID(),
        label: labelOf(r.variety),
        variety: r.variety,
        weeklyKg: spreadKgOverSeason(r.kg, r.variety, resolveProfile(labelOf(r.variety), r.variety), year),
        priority: d.length + i + 1,
      })),
    ]);
  }

  function loadProfile(rows: DemandProfileRow[]) {
    setDemand(rows.filter(r => r.variety).map((r, i) => ({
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
      return { ...r, weeklyKg: spreadKgOverSeason(kg, r.variety, resolveProfile(r.label, r.variety), year) };
    }));
  }

  function setOverride(id: string, key: "yieldKgPerM2" | "startWeeks", value: string) {
    const n = Number(value.replace(",", "."));
    setDemand(d => d.map(r => r.id === id ? { ...r, overrides: { ...r.overrides, [key]: n > 0 ? n : undefined } } : r));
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
    const active = demand.filter(r => totalOf(r) > 0);
    const nowWeek = dateToWeek(year, toISODate(new Date()));
    setPlan(planSeason(active, planBeds.beds, { nowWeek, year }));
    setStep("review");
  }

  async function handleConfirm() {
    if (!plan) return;
    setSaving(true); setSaveError(null);
    const supabase = createClient();
    const bedNames = new Map(planBeds.beds.map(b => [b.id, b.name]));
    const res = await commitSeasonPlan(supabase, { farmId, year, crops: plan.crops, demand, bedNames });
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
                const profile = resolveProfile(row.label, row.variety);
                const open = editing === row.id;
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
                        <p className="text-sm text-earth-100 truncate">{row.label} · {row.variety.name}</p>
                        <p className="text-[10px] text-earth-500">
                          {demandMonths(row, year) || "ingen mængde endnu"}
                          {profile.warm && " · polytunnel"}
                          {" · "}{(row.overrides?.yieldKgPerM2 ?? profile.yieldKgPerM2).toLocaleString("da-DK", { maximumFractionDigits: 1 })} kg/m²
                        </p>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <input type="number" min="0" step="1" className="input w-20 px-2 text-xs text-right"
                          value={Math.round(totalOf(row) * 10) / 10 || ""} placeholder="kg"
                          onChange={e => setTotal(row.id, Math.max(0, Number(e.target.value) || 0))} />
                        <span className="text-[10px] text-earth-500">kg</span>
                      </div>
                      <button type="button" onClick={() => setEditing(open ? null : row.id)}
                        className="text-earth-600 hover:text-earth-200 transition-colors flex-shrink-0" title="Ret udbytte og tid til høst">
                        <SlidersHorizontal size={14} />
                      </button>
                      <button type="button" onClick={() => removeRow(row.id)}
                        className="text-earth-600 hover:text-red-400 transition-colors flex-shrink-0"><Trash2 size={14} /></button>
                    </div>
                    {open && (
                      <div className="grid grid-cols-2 gap-2 pl-8">
                        <div>
                          <label className="label text-[9px]">Udbytte, kg pr. m²</label>
                          <input className="input w-full text-xs py-1.5" inputMode="decimal"
                            placeholder={String(Math.round(profile.yieldKgPerM2 * 10) / 10)}
                            value={row.overrides?.yieldKgPerM2 ?? ""} onChange={e => setOverride(row.id, "yieldKgPerM2", e.target.value)} />
                          <p className="text-[9px] text-earth-600 mt-0.5">{profile.sources.yield === "database" ? "fra databasen" : "standardværdi"}</p>
                        </div>
                        <div>
                          <label className="label text-[9px]">Uger fra plantning til høst</label>
                          <input className="input w-full text-xs py-1.5" inputMode="numeric"
                            placeholder={String(profile.startWeeks)}
                            value={row.overrides?.startWeeks ?? ""} onChange={e => setOverride(row.id, "startWeeks", e.target.value)} />
                          <p className="text-[9px] text-earth-600 mt-0.5">{profile.sources.timing === "database" ? "fra databasen" : "standardværdi"}</p>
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
