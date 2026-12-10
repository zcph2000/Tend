"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Search, ChevronLeft, ChevronRight, Trash2, Sprout, CalendarDays, SlidersHorizontal, RotateCcw,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { DA_MONTHS, type VarietyOption, type BedOption } from "@/lib/cropPlanning";
import { dateToWeek, resolveProfile, spreadKgOverSeason, weekMonth } from "@/lib/cropTiming";
import { planSeasonFair, type PlanDemand, type PlanResult } from "@/lib/timePlanner";
import {
  expandDemand, newRow, setShare, setSortKg, evenShares, candidatesFor, suggestPicks, sharesOf, yearPicks, applyYearVarieties,
  LEVELS, type DemandRow, type Level,
} from "@/lib/demandVarieties";
import { toPlanBeds } from "@/lib/planBeds";
import { commitSeasonPlan } from "@/lib/seasonPlanCommit";
import { toISODate } from "@/lib/calendarEvents";
import type { DemandProfileRow } from "@/lib/weeklyDemand";
import BulkDemandImport from "./BulkDemandImport";
import WeeklyDemandImport from "./WeeklyDemandImport";
import PlanReview, { type ReviewEditing } from "./PlanReview";
import YearVarietiesImport from "./YearVarietiesImport";
import DeletePlanButton from "./DeletePlanButton";
import { useSeasonDraft, readLocalDraft, type DraftData } from "./useSeasonDraft";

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

const LEVEL_LABEL: Record<Level, string> = { høj: "Høj", mellem: "Mellem", lav: "Lav" };

/** Fjerner sorter, der ikke længere findes, og rækker uden nogen sorter tilbage. */
function usableRows(rows: DemandRow[] | undefined, varieties: VarietyOption[]): DemandRow[] {
  const ids = new Set(varieties.map(v => v.id));
  return (rows ?? [])
    .map(r => ({ ...r, picks: r.picks.filter(p => ids.has(p.varietyId)) }))
    .filter(r => r.picks.length > 0);
}

export default function SeasonPlanTool({
  farmId,
  varieties: initialVarieties,
  beds,
  initialDraft,
  initialYearRows,
}: {
  farmId: string;
  varieties: VarietyOption[];
  beds: BedOption[];
  initialDraft: DraftData | null;
  initialYearRows: { year: number; variety_id: string }[];
}) {
  const now = new Date();
  const [varieties, setVarieties] = useState(initialVarieties);
  const [year, setYear] = useState(initialDraft?.year ?? (now.getMonth() >= 8 ? now.getFullYear() + 1 : now.getFullYear()));
  const [step, setStep] = useState<Step>("list");
  const [demand, setDemand] = useState<DemandRow[]>(() => usableRows(initialDraft?.demand, initialVarieties));
  const [restoredAt, setRestoredAt] = useState<string | null>(
    initialDraft && usableRows(initialDraft.demand, initialVarieties).length > 0 ? initialDraft.savedAt : null);
  const [hydrated, setHydrated] = useState(false);
  const [yearRows, setYearRows] = useState(initialYearRows);
  // Egne rettelser i planen: antal planter pr. såning, og en fortrydelsesliste for rettelser i planvisningen
  const [plantEdits, setPlantEdits] = useState<Record<string, number>>(initialDraft?.plantEdits ?? {});
  const [undoStack, setUndoStack] = useState<{ demand: DemandRow[]; plantEdits: Record<string, number> }[]>([]);
  const [prevPct, setPrevPct] = useState<number | null>(null);
  const [droppedNote, setDroppedNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [includeExisting, setIncludeExisting] = useState(initialDraft?.includeExisting ?? true);
  const [editing, setEditing] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const router = useRouter();

  // Et nyere udkast i browseren (fx hvis fanen blev lukket, før databasen nåede at blive opdateret) går forud
  useEffect(() => {
    const local = readLocalDraft(farmId);
    if (local && (!initialDraft || local.savedAt > initialDraft.savedAt)) {
      const rows = usableRows(local.demand, initialVarieties);
      if (rows.length > 0) {
        setYear(local.year); setIncludeExisting(local.includeExisting); setDemand(rows); setPlantEdits(local.plantEdits ?? {}); setRestoredAt(local.savedAt);
      }
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const snapshot = useMemo(() => ({ year, includeExisting, demand, plantEdits }), [year, includeExisting, demand, plantEdits]);
  const draft = useSeasonDraft(farmId, hydrated, snapshot);

  const yearIds = useMemo(() => new Set(yearRows.filter(r => r.year === year).map(r => r.variety_id)), [yearRows, year]);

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
      picks: yearIds.has(v.id) ? yearPicks(v.crop_species?.name_da ?? null, varieties, yearIds) : null,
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
        picks: yearPicks(r.variety.crop_species?.name_da ?? null, varieties, yearIds),
      })),
    ]);
  }

  function loadProfile(rows: DemandProfileRow[]) {
    setDemand(rows.filter(r => r.variety).map((r, i) => newRow({
      id: crypto.randomUUID(), label: r.label, variety: r.variety!, weeklyKg: r.weeklyKg, priority: i + 1,
      picks: yearPicks(r.variety!.crop_species?.name_da ?? null, varieties, yearIds),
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

  function setLevel(id: string, level: Level) {
    setDemand(d => d.map(r => r.id === id ? { ...r, level } : r));
  }

  /** Årets sorter af arter, som endnu ikke har en række i behovslisten */
  const yearSpeciesWithoutDemand = useMemo(() => {
    const have = new Set(demand.map(r => r.speciesName));
    const m = new Map<string, VarietyOption[]>();
    for (const id of yearIds) {
      const v = varieties.find(x => x.id === id);
      const sp = v?.crop_species?.name_da;
      if (!v || !sp || have.has(sp)) continue;
      m.set(sp, [...(m.get(sp) ?? []), v]);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "da"));
  }, [demand, yearIds, varieties]);

  function addYearSpecies(speciesName: string, vs: VarietyOption[]) {
    const v = vs[0];
    setDemand(d => [...d, newRow({
      id: crypto.randomUUID(), label: speciesName, variety: v,
      weeklyKg: spreadKgOverSeason(0, v, resolveProfile(speciesName, v), year), priority: d.length + 1,
      picks: yearPicks(speciesName, varieties, yearIds),
    })]);
  }

  const rowsAffectedByYear = useMemo(
    () => demand.filter(r => yearPicks(r.speciesName, varieties, yearIds)).length,
    [demand, varieties, yearIds]);

  async function startOver() {
    if (!window.confirm("Slet hele udkastet og start forfra? Årets sorter beholdes.")) return;
    setDemand([]); setPlantEdits({}); setUndoStack([]); setPrevPct(null); setRestoredAt(null); setEditing(null);
    await draft.clear();
  }

  function handleCalculate() {
    setUndoStack([]); setPrevPct(null); setDroppedNote(null);
    setStep("review");
  }

  // Planen regnes om hver gang behovet, bedene eller dine egne rettelser ændrer sig, mens du ser den
  const nowWeek = useMemo(() => dateToWeek(year, toISODate(new Date())), [year]);
  const planDemand: PlanDemand[] = useMemo(
    () => step === "review" ? expandDemand(demand.filter(r => totalOf(r) > 0), varieties) : [],
    [step, demand, varieties]);
  const plan: PlanResult | null = useMemo(
    () => step === "review" ? planSeasonFair(planDemand, planBeds.beds, { nowWeek, year, plantOverrides: plantEdits }) : null,
    [step, planDemand, planBeds, nowWeek, year, plantEdits]);

  // Rettelser af antal planter, som ikke længere passer til planen (fx fordi en såning er rykket), droppes med en besked
  useEffect(() => {
    if (!plan) return;
    const applied = new Set(plan.appliedOverrides);
    const stale = Object.keys(plantEdits).filter(k => !applied.has(k));
    if (stale.length === 0) return;
    setPlantEdits(p => Object.fromEntries(Object.entries(p).filter(([k]) => applied.has(k))));
    setDroppedNote(`${stale.length} ${stale.length === 1 ? "rettelse af antal planter passede" : "rettelser af antal planter passede"} ikke længere til planen og blev fjernet.`);
  }, [plan, plantEdits]);

  const planPct = plan && plan.totalDemandKg > 0 ? Math.round((plan.totalSuppliedKg / plan.totalDemandKg) * 100) : 100;
  /** Gemmer tilstanden før en rettelse, så den kan fortrydes, og husker dækningen før */
  function beforeEdit() {
    setUndoStack(s => [...s.slice(-19), { demand, plantEdits }]);
    setPrevPct(planPct);
    setDroppedNote(null);
  }
  function undoEdit() {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setPrevPct(planPct);
    setDemand(last.demand); setPlantEdits(last.plantEdits);
    setUndoStack(s => s.slice(0, -1));
    setDroppedNote(null);
  }
  /** Finder rækken og sorten bag et plan-id (`rækkeId` eller `rækkeId:sortId`) */
  function locate(demandId: string): { row: DemandRow; idx: number } | null {
    for (const row of demand) {
      if (row.picks.length === 1) { if (row.id === demandId) return { row, idx: 0 }; continue; }
      const idx = row.picks.findIndex(p => `${row.id}:${p.varietyId}` === demandId);
      if (idx >= 0) return { row, idx };
    }
    return null;
  }
  const reviewEditing: ReviewEditing = {
    plantEdits,
    canUndo: undoStack.length > 0,
    prevPct, droppedNote,
    info: (demandId) => {
      const loc = locate(demandId);
      if (!loc) return null;
      return { kg: totalOf(loc.row) * sharesOf(loc.row.picks)[loc.idx], level: loc.row.level ?? "mellem", sorts: loc.row.picks.length };
    },
    onPlants: (demandId, plantWeek, n) => {
      beforeEdit();
      setPlantEdits(p => {
        const next = { ...p };
        const key = `${demandId}:${plantWeek}`;
        if (n === null) delete next[key]; else next[key] = n;
        return next;
      });
    },
    onKg: (demandId, kg) => {
      const loc = locate(demandId);
      if (!loc || !Number.isFinite(kg) || kg < 0) return;
      beforeEdit();
      const { row, idx } = loc;
      setDemand(d => d.map(r => {
        if (r.id !== row.id) return r;
        const v = firstVariety(r);
        return setSortKg(r, idx, kg, total => spreadKgOverSeason(total, v, resolveProfile(r.label, v), year));
      }));
    },
    cropInfo: (groupId) => {
      const row = demand.find(r => r.id === groupId);
      return row ? { kg: totalOf(row), level: row.level ?? "mellem", sorts: row.picks.length } : null;
    },
    onCropKg: (groupId, kg) => {
      const row = demand.find(r => r.id === groupId);
      if (!row || !Number.isFinite(kg) || kg < 0) return;
      beforeEdit();
      setDemand(d => d.map(r => {
        if (r.id !== groupId) return r;
        const cur = totalOf(r);
        if (cur > 0 && kg > 0) {
          const f = kg / cur;
          return { ...r, weeklyKg: Object.fromEntries(Object.entries(r.weeklyKg).map(([w, x]) => [w, x * f])) };
        }
        const v = firstVariety(r);
        return { ...r, weeklyKg: spreadKgOverSeason(kg, v, resolveProfile(r.label, v), year) };
      }));
    },
    onLevel: (groupId, level) => {
      if (!demand.some(r => r.id === groupId)) return;
      beforeEdit();
      setLevel(groupId, level);
    },
    onRemoveSort: (demandId) => {
      const loc = locate(demandId);
      if (!loc) return;
      beforeEdit();
      if (loc.row.picks.length > 1) removePick(loc.row, loc.idx); else removeRow(loc.row.id);
    },
    onRemoveCrop: (groupId) => {
      if (!demand.some(r => r.id === groupId)) return;
      beforeEdit();
      removeRow(groupId);
    },
    onUndo: undoEdit,
  };

  async function handleConfirm() {
    if (!plan) return;
    setSaving(true); setSaveError(null);
    const supabase = createClient();
    const bedNames = new Map(planBeds.beds.map(b => [b.id, b.name]));
    const res = await commitSeasonPlan(supabase, { farmId, year, crops: plan.crops, demand: planDemand, bedNames });
    setSaving(false);
    if (res.error) { setSaveError(res.error); return; }
    await draft.clear();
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
                Behovet fordeles over sæsonen, og bedene bruges flere gange: når en afgrøde er høstet, plantes den næste. Alt du taster gemmes automatisk som et udkast, til du selv implementerer planen eller trykker Start forfra.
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

          <YearVarietiesImport
            farmId={farmId} year={year} varieties={varieties}
            selectedIds={[...yearIds]}
            onAdded={ids => setYearRows(rs => [...rs, ...ids.map(variety_id => ({ year, variety_id }))])}
            onRemoved={id => setYearRows(rs => rs.filter(r => !(r.year === year && r.variety_id === id)))}
            onCreated={v => setVarieties(vs => [...vs, v])}
          />

          <WeeklyDemandImport varieties={varieties} onLoad={loadProfile} />
          <BulkDemandImport varieties={varieties} onAdd={addMany} />
        </div>

        {demand.length > 0 && (
          <div className="rounded-2xl overflow-hidden" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
            <p className="px-4 pt-3 pb-2 text-[10px] font-semibold uppercase tracking-widest text-earth-500">
              Behovsliste ({demand.length}) · ca. {totalKg} kg
            </p>
            <p className="px-4 pb-2 text-[11px] text-earth-500">
              Høj prioritet får plads først, hvis der ikke er plads til alt.
              {rowsAffectedByYear > 0 && (
                <>{" "}
                  <button type="button" className="underline text-earth-300 hover:text-earth-100"
                    onClick={() => setDemand(d => applyYearVarieties(d, varieties, yearIds))}>
                    Brug årets sorter på alle {rowsAffectedByYear} rækker
                  </button>
                </>
              )}
            </p>
            <div className="divide-y divide-white/5">
              {demand.map((row) => {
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
                        <div className="inline-flex mt-1 rounded-md overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.1)" }} role="group" aria-label="Prioritet">
                          {LEVELS.map(l => {
                            const active = (row.level ?? "mellem") === l;
                            return (
                              <button key={l} type="button" onClick={() => setLevel(row.id, l)}
                                className="px-2 py-0.5 text-[10px] transition-colors"
                                style={{
                                  background: active ? (l === "høj" ? "rgba(217,119,6,0.35)" : l === "lav" ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.12)") : "transparent",
                                  color: active ? "var(--text, #f3eee4)" : "var(--text-muted, #8a8372)",
                                }}>
                                {LEVEL_LABEL[l]}
                              </button>
                            );
                          })}
                        </div>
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
                              onClick={() => updatePicks(row.id, () => suggestPicks(row, varieties, 4, yearIds))}>Foreslå sorter</button>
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

        {yearSpeciesWithoutDemand.length > 0 && (
          <div className="rounded-2xl px-4 py-3 space-y-1.5" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-earth-500">Årets sorter uden behov i listen</p>
            {yearSpeciesWithoutDemand.map(([sp, vs]) => (
              <div key={sp} className="flex items-center justify-between gap-2">
                <p className="text-xs text-earth-300 min-w-0 truncate">{sp}: {vs.map(v => v.name).join(", ")}</p>
                <button type="button" onClick={() => addYearSpecies(sp, vs)}
                  className="text-[11px] text-earth-300 hover:text-earth-100 underline flex-shrink-0">Tilføj række</button>
              </div>
            ))}
          </div>
        )}

        <DeletePlanButton farmId={farmId} year={year} />

        {(restoredAt || draft.status !== "idle" || demand.length > 0) && (
          <div className="flex items-center justify-between gap-3 text-[11px] text-earth-500">
            <span>
              {draft.status === "saving" ? "Gemmer udkast…"
                : draft.status === "error" ? "Kunne ikke gemme i databasen — udkastet ligger i denne browser"
                : draft.status === "saved" ? "Udkast gemt"
                : restoredAt ? `Udkast fra ${new Date(restoredAt).toLocaleString("da-DK", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} genoptaget`
                : ""}
            </span>
            {demand.length > 0 && (
              <button type="button" onClick={startOver} className="inline-flex items-center gap-1 text-earth-400 hover:text-red-400 transition-colors">
                <RotateCcw size={11} /> Start forfra
              </button>
            )}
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

      {plan && <PlanReview plan={plan} year={year} editing={reviewEditing} />}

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
