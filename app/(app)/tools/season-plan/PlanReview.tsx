"use client";

import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { DA_MONTHS, fmtDate } from "@/lib/cropPlanning";
import { weekLabel, weekMonth, weekStartDate } from "@/lib/cropTiming";
import type { CropPlan, PlanResult, Shortfall } from "@/lib/timePlanner";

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

function MonthBars({ crop, year }: { crop: CropPlan; year: number }) {
  const demand = new Map<number, number>(), supply = new Map<number, number>();
  for (const w of crop.weekly) {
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

export default function PlanReview({ plan, year }: { plan: PlanResult; year: number }) {
  const pct = plan.totalDemandKg > 0 ? Math.round((plan.totalSuppliedKg / plan.totalDemandKg) * 100) : 100;
  const gaps = plan.crops.filter(c => c.shortfalls.length > 0);

  return (
    <div className="space-y-3">
      <div className="rounded-2xl p-4 space-y-2" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
        <p className="text-xs font-semibold text-earth-400 uppercase tracking-widest">Samlet plan {year}</p>
        <p className="text-sm text-earth-100">
          Dækker {fmtKg(plan.totalSuppliedKg)} af {fmtKg(plan.totalDemandKg)} kg ({pct} %) med {plan.crops.reduce((s, c) => s + c.batches.length, 0)} partier
          fordelt over sæsonen.
        </p>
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
        {plan.crops.map(c => {
          const st = coverageStyle(c.coveragePct);
          return (
            <details key={c.demandId} className="group rounded-2xl p-4" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
              <summary className="list-none cursor-pointer select-none">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-earth-100">{c.label} <span className="font-normal text-earth-400">· {c.varietyName}</span></p>
                    <p className="text-[11px] text-earth-400 mt-0.5">
                      Behov {fmtKg(c.demandKg)} kg
                      {c.batches.length > 0 && <> · {groupRounds(c.batches).length} {groupRounds(c.batches).length === 1 ? "såning" : "såninger"}</>}
                      {c.shortfalls.length > 0 && <span style={{ color: "#fbbf24" }}> · {fmtKg(c.shortfalls.reduce((n, x) => n + x.kg, 0))} kg mangler</span>}
                    </p>
                  </div>
                  <span className="flex items-center gap-1 text-[10px] font-semibold px-2 py-1 rounded-full flex-shrink-0" style={{ background: st.bg, color: st.fg }}>
                    {c.coveragePct >= 95 ? <CheckCircle2 size={10} /> : <AlertTriangle size={10} />}
                    {c.coveragePct} %
                  </span>
                </div>
                <p className="text-[11px] text-earth-500 mt-1.5">
                  <span className="group-open:hidden">Vis detaljer ›</span><span className="hidden group-open:inline">Skjul detaljer ‹</span>
                </p>
              </summary>

              <div className="space-y-3 mt-3">
              <p className="text-[11px] text-earth-500">
                {c.batches.length > 0 && <>{Math.round(c.areaM2)} m² · {c.plants} planter</>}
                {c.surplusKg >= 1 && <> · ca. {fmtKg(c.surplusKg)} kg overskud</>}
              </p>
              <MonthBars crop={c} year={year} />
              <p className="text-[9px] text-earth-600 -mt-1.5">Grå = behov · grøn = forventet høst</p>

              {c.batches.length > 0 && (
                <div className="space-y-1">
                  {groupRounds(c.batches).map(g => (
                    <details key={g.key} className="group">
                      <summary className="text-[11px] text-earth-300 leading-snug cursor-pointer list-none">
                        <span className="text-earth-100">{c.profile.method === "direkte" ? "Så" : "Udplant"} {fmtDate(weekStartDate(year, g.plantWeek))}</span>
                        {c.profile.method !== "direkte" && <span className="text-earth-500"> (forspir {fmtDate(weekStartDate(year, g.sowWeek))})</span>}
                        {": "}{g.plants} {c.profile.method === "direkte" ? "stk." : "planter"}
                        {" → høst "}{weekLabel(g.harvestFromWeek)}–{g.harvestToWeek}
                        <span className="text-earth-600 group-open:hidden"> · vis bede</span>
                      </summary>
                      <div className="pl-3 mt-0.5 space-y-0.5">
                        {g.batches.map(b => (
                          <p key={b.id} className="text-[10px] text-earth-500">
                            {b.bedName} {b.offsetM}–{Math.round((b.offsetM + b.zoneLengthM) * 10) / 10} m · {b.plants} pl.
                          </p>
                        ))}
                      </div>
                    </details>
                  ))}
                </div>
              )}

              {c.shortfalls.map((s, i) => (
                <p key={i} className="text-[11px] leading-snug" style={{ color: s.reason === "plads" ? "#fbbf24" : "#f87171" }}>
                  {fmtKg(s.kg)} kg mangler i {weekLabel(s.fromWeek)}–{s.toWeek} ({monthName(year, s.fromWeek)}{monthName(year, s.fromWeek) !== monthName(year, s.toWeek) ? `–${monthName(year, s.toWeek)}` : ""}).{" "}
                  <span className="text-earth-400">{reasonText(s, year)}</span>
                </p>
              ))}

              <p className="text-[10px] text-earth-600">
                {c.profile.yieldKgPerM2.toLocaleString("da-DK", { maximumFractionDigits: 1 })} kg/m² (
                {c.profile.sources.yield === "database" ? "fra databasen" : c.profile.sources.yield === "familiegennemsnit" ? "familiegennemsnit" : "standardværdi"}),
                {" "}ca. {c.expectedKgPerPlant.toLocaleString("da-DK", { maximumFractionDigits: 2 })} kg pr. plante,
                {" "}{c.profile.startWeeks} uger til høst ({c.profile.sources.timing === "database" ? "fra databasen" : "standardværdi"})
                {c.profile.generic && " · ingen kendt dyrkningsprofil, generiske tal brugt"}
              </p>
              </div>
            </details>
          );
        })}
      </div>

      {gaps.length === 0 && (
        <p className="text-[12px] text-center" style={{ color: "#a3e635" }}>Hele behovet er dækket.</p>
      )}
    </div>
  );
}
