"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Minus, Plus, Undo2 } from "lucide-react";
import { LEVELS, type Level } from "@/lib/demandVarieties";
import { DA_MONTHS, fmtDate } from "@/lib/cropPlanning";
import { weekLabel, weekMonth, weekStartDate } from "@/lib/cropTiming";
import { peakFootprint, type CropPlan, type PlanResult, type Shortfall } from "@/lib/timePlanner";

/** Hvad planvisningen må rette: oplysninger og handlinger kommer fra sæsonplanlæggeren, som ejer behovslisten */
export type ReviewEditing = {
  /** Sortens kg-behov — null, hvis rækken ikke findes længere */
  info: (demandId: string) => { kg: number } | null;
  /** Hele afgrødens kg-behov, prioritet og antal sorter (afgrøden = rækken i behovslisten) */
  cropInfo: (groupId: string) => { kg: number; level: Level; sorts: number } | null;
  plantEdits: Record<string, number>;
  onPlants: (demandId: string, plantWeek: number, n: number | null) => void;
  onKg: (demandId: string, kg: number) => void;
  onCropKg: (groupId: string, kg: number) => void;
  onLevel: (groupId: string, level: Level) => void;
  onRemoveSort: (demandId: string) => void;
  onRemoveCrop: (groupId: string) => void;
  onUndo: () => void;
  canUndo: boolean;
  /** Dækning (%) før den seneste rettelse */
  prevPct: number | null;
  /** Rettelser, der ikke passede længere og blev droppet */
  droppedNote: string | null;
};

const LEVEL_LABEL: Record<Level, string> = { høj: "Høj", mellem: "Mellem", lav: "Lav" };

/** Tal, der rettes ved at skrive og trykke Enter eller forlade feltet (så planen ikke regnes om for hvert tryk) */
function NumField({ value, onCommit, min = 0, width = 64, ariaLabel }: { value: number; onCommit: (n: number) => void; min?: number; width?: number; ariaLabel: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  function commit() {
    const n = Number(text.replace(",", "."));
    if (Number.isFinite(n) && n >= min && n !== value) onCommit(n);
    else setText(String(value));
  }
  return (
    <input type="text" inputMode="decimal" aria-label={ariaLabel} className="input py-1 px-1.5 text-xs text-right" style={{ width }}
      value={text} onChange={e => setText(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

const MONTH_ROW = [3, 4, 5, 6, 7, 8, 9, 10, 11];
const SHORT_MONTH = ["", "jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

type Round = { key: string; plantWeek: number; sowWeek: number; harvestFromWeek: number; harvestToWeek: number; plants: number; batches: CropPlan["batches"] };

/** Samler partier med samme sådato/høstperiode (på tværs af bede) til én omgang */
function groupRounds(batches: CropPlan["batches"]): Round[] {
  const map = new Map<string, Round>();
  for (const b of batches) {
    const key = `${b.plantWeek}-${b.harvestFromWeek}-${b.harvestToWeek}`;
    const g = map.get(key);
    if (g) { g.plants += b.plants; g.batches.push(b); }
    else map.set(key, { key, plantWeek: b.plantWeek, sowWeek: b.sowWeek, harvestFromWeek: b.harvestFromWeek, harvestToWeek: b.harvestToWeek, plants: b.plants, batches: [b] });
  }
  return [...map.values()].sort((a, b) => a.plantWeek - b.plantWeek);
}

function monthName(year: number, week: number) {
  return DA_MONTHS[weekMonth(year, week)];
}

function reasonText(s: Shortfall, year: number): string {
  switch (s.reason) {
    case "plads":
      return s.spaceIn === "tunnel"
        ? "Polytunnelen er fyldt i den periode (fri jord kan ikke nå det)."
        : s.spaceIn === "friland"
          ? "Bedene i fri jord er fyldt i den periode."
          : "Der er ikke mere ledig bedplads i den periode.";
    case "tidlig":
      return s.detailWeek !== undefined
        ? `Kan ikke høstes så tidligt — tidligst ${weekLabel(s.detailWeek)} (${monthName(year, s.detailWeek)}).`
        : "Kan ikke høstes så tidligt i sæsonen.";
    case "sent":
      return "Kan ikke nå at blive høstet — plantevinduet er lukket, eller sæsonen er slut.";
    case "passeret":
      return s.detailWeek !== undefined
        ? `Skulle have været sået eller plantet før i dag (senest ${weekLabel(s.detailWeek)}).`
        : "Skulle have været sået eller plantet før i dag.";
    case "fordeling":
      return "Høsten fra de partier, der passer, rækker ikke helt til den jævne fordeling i den periode (små huller kan købes ind).";
    case "delt":
      return "Pladsen er delt ligeligt med andre afgrøder på samme prioritet. Sæt denne højere, hvis den skal dækkes først.";
    case "manuel":
      return "Du har selv sat antallet af planter for en såning, så der lægges ikke flere til.";
    case "ingen-tunnel":
      return "Kræver polytunnel, men der er ingen bede oprettet som polytunnel.";
    case "ingen-data":
      return "Sorten mangler udbytte (kg/m²), så pladsbehovet kan ikke regnes ud.";
  }
}

function fmtKg(n: number) {
  return n.toLocaleString("da-DK", { maximumFractionDigits: n < 10 ? 1 : 0 });
}

function coverageStyle(pct: number) {
  if (pct >= 95) return { bg: "rgba(163,230,53,0.12)", fg: "#a3e635" };
  if (pct >= 50) return { bg: "rgba(251,191,36,0.12)", fg: "#fbbf24" };
  return { bg: "rgba(239,68,68,0.1)", fg: "#f87171" };
}

function MonthBars({ weekly, year }: { weekly: CropPlan["weekly"]; year: number }) {
  const demand = new Map<number, number>(), supply = new Map<number, number>();
  for (const w of weekly) {
    if (w.week < 1 || w.week > 52) continue;
    const m = weekMonth(year, w.week);
    demand.set(m, (demand.get(m) ?? 0) + w.demand);
    supply.set(m, (supply.get(m) ?? 0) + w.supply);
  }
  const max = Math.max(0.1, ...MONTH_ROW.map(m => Math.max(demand.get(m) ?? 0, supply.get(m) ?? 0)));
  return (
    <div className="flex items-end gap-1.5 h-12" aria-label="Behov og høst pr. måned">
      {MONTH_ROW.map(m => {
        const d = demand.get(m) ?? 0, s = supply.get(m) ?? 0;
        return (
          <div key={m} className="flex-1 flex flex-col items-center gap-0.5 min-w-0">
            <div className="flex items-end gap-px h-9 w-full justify-center">
              <div style={{ height: `${(d / max) * 100}%`, width: 5, background: "rgba(255,255,255,0.28)", borderRadius: 1 }} title={`Behov ${fmtKg(d)} kg`} />
              <div style={{ height: `${(s / max) * 100}%`, width: 5, background: "#a3e635", borderRadius: 1 }} title={`Høst ${fmtKg(s)} kg`} />
            </div>
            <span className="text-[8px] text-earth-600">{SHORT_MONTH[m]}</span>
          </div>
        );
      })}
    </div>
  );
}

type CropGroup = { groupId: string; label: string; sorts: CropPlan[] };

/** Samler sorterne af samme afgrøde (samme række i behovslisten) i én gruppe, i planens rækkefølge */
function groupCrops(crops: CropPlan[]): CropGroup[] {
  const map = new Map<string, CropGroup>();
  for (const c of crops) {
    const g = map.get(c.groupId);
    if (g) g.sorts.push(c);
    else map.set(c.groupId, { groupId: c.groupId, label: c.label, sorts: [c] });
  }
  return [...map.values()];
}

function mergeWeekly(sorts: CropPlan[]): CropPlan["weekly"] {
  const m = new Map<number, { demand: number; supply: number }>();
  for (const c of sorts) for (const w of c.weekly) {
    const x = m.get(w.week) ?? { demand: 0, supply: 0 };
    x.demand += w.demand; x.supply += w.supply;
    m.set(w.week, x);
  }
  return [...m.entries()].map(([week, x]) => ({ week, ...x }));
}

/** Såninger, huller og dyrkningstal for én sort */
function SortBody({ c, year, editing }: { c: CropPlan; year: number; editing?: ReviewEditing }) {
  return (
    <div className="space-y-2">
      {c.batches.length > 0 && (
        <div className="space-y-1">
          {groupRounds(c.batches).map(g => {
            const ovKey = `${c.demandId}:${g.plantWeek}`;
            const edited = editing?.plantEdits[ovKey] !== undefined;
            return (
              <div key={g.key} className="flex items-start gap-2">
                <details className="group/round flex-1 min-w-0">
                  <summary className="text-[11px] text-earth-300 leading-snug cursor-pointer list-none">
                    <span className="text-earth-100">{c.profile.method === "direkte" ? "Så" : "Udplant"} {fmtDate(weekStartDate(year, g.plantWeek))}</span>
                    {c.profile.method !== "direkte" && <span className="text-earth-500"> (forspir {fmtDate(weekStartDate(year, g.sowWeek))})</span>}
                    {": "}{g.plants} {c.profile.method === "direkte" ? "stk." : "planter"}
                    {" → høst "}{weekLabel(g.harvestFromWeek)}–{g.harvestToWeek}
                    <span className="text-earth-600 group-open/round:hidden"> · vis bede</span>
                  </summary>
                  <div className="pl-3 mt-0.5 space-y-0.5">
                    {g.batches.map(b => (
                      <p key={b.id} className="text-[10px] text-earth-500">
                        {b.bedName} {b.offsetM}–{Math.round((b.offsetM + b.zoneLengthM) * 10) / 10} m · {b.plants} pl.
                      </p>
                    ))}
                  </div>
                </details>
                {editing && (
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button type="button" aria-label="Én plante mindre" disabled={g.plants <= 1}
                      onClick={() => editing.onPlants(c.demandId, g.plantWeek, Math.max(1, g.plants - 1))}
                      className="w-6 h-6 rounded-md flex items-center justify-center disabled:opacity-30" style={{ background: "var(--surface-raised)" }}><Minus size={11} /></button>
                    <NumField value={g.plants} min={1} width={48} ariaLabel={`Antal planter ${c.label} ${c.varietyName} uge ${g.plantWeek}`} onCommit={n => editing.onPlants(c.demandId, g.plantWeek, Math.max(1, Math.round(n)))} />
                    <button type="button" aria-label="Én plante mere"
                      onClick={() => editing.onPlants(c.demandId, g.plantWeek, g.plants + 1)}
                      className="w-6 h-6 rounded-md flex items-center justify-center" style={{ background: "var(--surface-raised)" }}><Plus size={11} /></button>
                    {edited && (
                      <button type="button" onClick={() => editing.onPlants(c.demandId, g.plantWeek, null)} className="text-[10px] underline ml-1" style={{ color: "var(--text-muted)" }} title="Lad planen vælge antallet igen">gendan</button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {c.shortfalls.map((s, i) => (
        <p key={i} className="text-[11px] leading-snug" style={{ color: s.reason === "plads" ? "#fbbf24" : "#f87171" }}>
          {fmtKg(s.kg)} kg mangler i {weekLabel(s.fromWeek)}–{s.toWeek} ({monthName(year, s.fromWeek)}{monthName(year, s.fromWeek) !== monthName(year, s.toWeek) ? `–${monthName(year, s.toWeek)}` : ""}).{" "}
          <span className="text-earth-400">{reasonText(s, year)}</span>
        </p>
      ))}

      <p className="text-[10px] text-earth-600">
        {c.batches.length > 0 && <>{Math.round(c.areaM2)} m² · {c.plants} planter · </>}
        {c.surplusKg >= 1 && <>ca. {fmtKg(c.surplusKg)} kg overskud · </>}
        {c.profile.yieldKgPerM2.toLocaleString("da-DK", { maximumFractionDigits: 1 })} kg/m² (
        {c.profile.sources.yield === "database" ? "fra databasen" : c.profile.sources.yield === "familiegennemsnit" ? "familiegennemsnit" : "standardværdi"}),
        {" "}ca. {c.expectedKgPerPlant.toLocaleString("da-DK", { maximumFractionDigits: 2 })} kg pr. plante,
        {" "}{c.profile.startWeeks} uger til høst ({c.profile.sources.timing === "database" ? "fra databasen" : "standardværdi"})
        {c.profile.generic && " · ingen kendt dyrkningsprofil, generiske tal brugt"}
      </p>
    </div>
  );
}

/** Ét kort pr. afgrøde med alle dens sorter samlet */
function CropCard({ group, year, editing }: { group: CropGroup; year: number; editing?: ReviewEditing }) {
  const { sorts } = group;
  const multi = sorts.length > 1;
  const demandKg = sorts.reduce((n, c) => n + c.demandKg, 0);
  const missingKg = sorts.reduce((n, c) => n + c.shortfalls.reduce((m, x) => m + x.kg, 0), 0);
  const coveragePct = demandKg > 0 ? Math.max(0, Math.min(100, Math.round(((demandKg - missingKg) / demandKg) * 100))) : 100;
  const st = coverageStyle(coveragePct);
  const batches = sorts.flatMap(c => c.batches);
  const rounds = sorts.reduce((n, c) => n + groupRounds(c.batches).length, 0);
  const foot = peakFootprint(batches);
  const surplus = sorts.reduce((n, c) => n + c.surplusKg, 0);
  const info = editing?.cropInfo(group.groupId) ?? null;

  return (
    <details className="group rounded-2xl p-4" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
      <summary className="list-none cursor-pointer select-none">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-earth-100">
              {group.label}
              <span className="font-normal text-earth-400"> · {multi ? `${sorts.length} sorter` : sorts[0].varietyName}</span>
            </p>
            <p className="text-[11px] text-earth-400 mt-0.5">
              Behov {fmtKg(demandKg)} kg
              {rounds > 0 && <> · {rounds} {rounds === 1 ? "såning" : "såninger"}</>}
              {missingKg > 0.05 && <span style={{ color: "#fbbf24" }}> · {fmtKg(missingKg)} kg mangler</span>}
            </p>
            {foot.areaM2 > 0 && (
              <p className="text-[11px] text-earth-300 mt-0.5">
                Fylder højst {Math.round(foot.areaM2)} m² ({foot.beds} {foot.beds === 1 ? "bed" : "bede"}) på én gang
                <span className="text-earth-500"> · {weekLabel(foot.week)} ({monthName(year, foot.week)})</span>
              </p>
            )}
          </div>
          <span className="flex items-center gap-1 text-[10px] font-semibold px-2 py-1 rounded-full flex-shrink-0" style={{ background: st.bg, color: st.fg }}>
            {coveragePct >= 95 ? <CheckCircle2 size={10} /> : <AlertTriangle size={10} />}
            {coveragePct} %
          </span>
        </div>
        <p className="text-[11px] text-earth-500 mt-1.5">
          <span className="group-open:hidden">Vis detaljer ›</span><span className="hidden group-open:inline">Skjul detaljer ‹</span>
        </p>
      </summary>

      <div className="space-y-3 mt-3">
        {editing && info && (
          <div className="rounded-xl p-3 space-y-2.5" style={{ background: "var(--surface-raised)" }}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex items-center gap-1.5 text-[11px] text-earth-400">
                {multi ? "Behov for hele afgrøden" : "Behov"}
                <NumField value={Math.round(info.kg * 10) / 10} onCommit={n => editing.onCropKg(group.groupId, n)} width={72} ariaLabel={`Kg-behov for hele afgrøden ${group.label}`} />
                kg
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-earth-400">
                Prioritet
                <select className="input py-1 px-1.5 text-xs" value={info.level} onChange={e => editing.onLevel(group.groupId, e.target.value as Level)}>
                  {LEVELS.map(l => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
                </select>
              </label>
            </div>
            {multi && <p className="text-[10px] text-earth-500">Ændrer du kg for hele afgrøden, skaleres alle sorter med, og deres indbyrdes fordeling bevares.</p>}
            <button type="button" onClick={() => editing.onRemoveCrop(group.groupId)} className="text-[11px] underline" style={{ color: "#f87171" }}>
              Fjern hele afgrøden
            </button>
          </div>
        )}

        <MonthBars weekly={mergeWeekly(sorts)} year={year} />
        <p className="text-[9px] text-earth-600 -mt-1.5">Grå = behov · grøn = forventet høst{surplus >= 1 ? ` · ca. ${fmtKg(surplus)} kg overskud` : ""}</p>

        {multi ? (
          <div className="space-y-2">
            {sorts.map(c => {
              const ed = editing?.info(c.demandId) ?? null;
              const miss = c.shortfalls.reduce((n, x) => n + x.kg, 0);
              const pct = demandKg > 0 ? Math.round((c.demandKg / demandKg) * 100) : 0;
              return (
                <details key={c.demandId} className="group/sort rounded-xl px-3 py-2" style={{ background: "rgba(255,255,255,0.03)" }}>
                  <summary className="list-none cursor-pointer select-none flex items-center justify-between gap-2">
                    <span className="text-[12px] text-earth-100 min-w-0 truncate">{c.varietyName}</span>
                    <span className="text-[11px] text-earth-400 flex-shrink-0">
                      {fmtKg(c.demandKg)} kg · {pct} %
                      {miss > 0.05 && <span style={{ color: "#fbbf24" }}> · {fmtKg(miss)} mangler</span>}
                      <span className="text-earth-600 ml-1 group-open/sort:hidden">›</span><span className="text-earth-600 ml-1 hidden group-open/sort:inline">‹</span>
                    </span>
                  </summary>
                  <div className="space-y-2 mt-2">
                    {editing && ed && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <label className="flex items-center gap-1.5 text-[11px] text-earth-400">
                          Behov for sorten
                          <NumField value={Math.round(ed.kg * 10) / 10} onCommit={n => editing.onKg(c.demandId, n)} width={72} ariaLabel={`Kg-behov for ${c.label} ${c.varietyName}`} />
                          kg
                        </label>
                        <button type="button" onClick={() => editing.onRemoveSort(c.demandId)} className="text-[11px] underline" style={{ color: "#f87171" }}>
                          Fjern denne sort (kg'en fordeles på de andre)
                        </button>
                      </div>
                    )}
                    <SortBody c={c} year={year} editing={editing} />
                  </div>
                </details>
              );
            })}
          </div>
        ) : (
          <SortBody c={sorts[0]} year={year} editing={editing} />
        )}
      </div>
    </details>
  );
}

export default function PlanReview({ plan, year, editing }: { plan: PlanResult; year: number; editing?: ReviewEditing }) {
  const pct = plan.totalDemandKg > 0 ? Math.round((plan.totalSuppliedKg / plan.totalDemandKg) * 100) : 100;
  const gaps = plan.crops.filter(c => c.shortfalls.length > 0);
  const groups = groupCrops(plan.crops);

  return (
    <div className="space-y-3">
      <div className="rounded-2xl p-4 space-y-2" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
        <p className="text-xs font-semibold text-earth-400 uppercase tracking-widest">Samlet plan {year}</p>
        <p className="text-sm text-earth-100">
          Dækker {fmtKg(plan.totalSuppliedKg)} af {fmtKg(plan.totalDemandKg)} kg ({pct} %) med {plan.crops.reduce((s, c) => s + c.batches.length, 0)} partier
          fordelt over sæsonen.
        </p>
        {editing && editing.prevPct !== null && editing.prevPct !== pct && (
          <p className="text-[12px]" style={{ color: pct > editing.prevPct ? "#a3e635" : "#fbbf24" }}>
            {pct > editing.prevPct ? "▲" : "▼"} {pct} % mod {editing.prevPct} % før din seneste rettelse
          </p>
        )}
        {editing && (editing.canUndo || Object.keys(editing.plantEdits).length > 0) && (
          <div className="flex flex-wrap items-center gap-3">
            {editing.canUndo && (
              <button type="button" onClick={editing.onUndo} className="flex items-center gap-1 text-[11px] underline" style={{ color: "var(--text-muted)" }}>
                <Undo2 size={11} /> Fortryd seneste rettelse
              </button>
            )}
            {Object.keys(editing.plantEdits).length > 0 && (
              <span className="text-[11px] text-earth-500">{Object.keys(editing.plantEdits).length} {Object.keys(editing.plantEdits).length === 1 ? "såning er" : "såninger er"} rettet af dig</span>
            )}
          </div>
        )}
        {editing?.droppedNote && <p className="text-[11px]" style={{ color: "#fbbf24" }}>{editing.droppedNote}</p>}
        <details className="group">
          <summary className="list-none cursor-pointer text-[11px] text-earth-400 hover:text-earth-200 select-none">
            <span className="group-open:hidden">Om beregningen ›</span><span className="hidden group-open:inline">Skjul ‹</span>
          </summary>
        <p className="text-[11px] text-earth-500 mt-1">
          Mest optaget {Math.round(plan.peakUtilization * 100)} % af de {Math.round(plan.areaAvailableM2)} m² bede
          {plan.peakUtilization > 0 && <> i {weekLabel(plan.peakUtilizationWeek)} ({monthName(year, plan.peakUtilizationWeek)})</>}.
          Behovet er samlet kg for sæsonen, fordelt jævnt over afgrødens høstperiode — resten køber restauranten ind som hidtil, eller det fryses, syltes og bruges i andet.
        </p>
        </details>
      </div>

      {plan.tradeoffs.length > 0 && (
        <div className="rounded-2xl p-4 space-y-2" style={{ background: "rgba(251,191,36,0.06)", border: "1px solid rgba(251,191,36,0.2)" }}>
          <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "#fbbf24" }}>Hvor pladsen er knap</p>
          {plan.tradeoffs.slice(0, 2).map((t, i) => <p key={i} className="text-[12px] text-earth-200 leading-snug">{t}</p>)}
          {plan.tradeoffs.length > 2 && (
            <details className="group">
              <summary className="list-none cursor-pointer text-[11px] text-earth-400 hover:text-earth-200 select-none">
                <span className="group-open:hidden">Vis {plan.tradeoffs.length - 2} flere ›</span><span className="hidden group-open:inline">Skjul ‹</span>
              </summary>
              <div className="space-y-2 mt-2">
                {plan.tradeoffs.slice(2).map((t, i) => <p key={i} className="text-[12px] text-earth-200 leading-snug">{t}</p>)}
              </div>
            </details>
          )}
        </div>
      )}

      <div className="space-y-3">
        {groups.map(g => <CropCard key={g.groupId} group={g} year={year} editing={editing} />)}
      </div>

      {gaps.length === 0 && (
        <p className="text-[12px] text-center" style={{ color: "#a3e635" }}>Hele behovet er dækket.</p>
      )}
    </div>
  );
}
