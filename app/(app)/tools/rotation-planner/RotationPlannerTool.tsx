"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { commitRotationPlan } from "@/lib/rotationPlanCommit";
import { Plus, X, RotateCcw, Lightbulb, AlertTriangle } from "lucide-react";
import { toISODate } from "@/lib/calendarEvents";
import { autoAngle, bedBlockRings, layoutNetCells, layoutSections, netDims, usableAreaM2, type LSection, type Ring } from "@/lib/sectionLayout";

const SectionLayoutMap = dynamic(() => import("./SectionLayoutMap"), {
  ssr: false,
  loading: () => <div className="w-full rounded-xl flex items-center justify-center text-[11px] text-earth-500" style={{ height: 320, background: "#111" }}>Kortet indlæses...</div>,
});
type FieldLayout = { sections: LSection[]; used: boolean; angle: number; manualAngle?: number; variant?: number; key: string; loadKey: number; stale?: boolean };
import {
  planGrazing, suggest, SPECIES_LABEL,
  type FieldInput, type FlockInput, type PlanInput, type FlockChange, type LockedMove, type Species, type ChangeKind, type Stay,
} from "@/lib/grazingPlanner";

export type FieldRow = { id: string; name: string; areaHa: number; ring: Ring | null; plants: { name: string; quantity: number; young: boolean }[]; sections: { id: string; name: string; areaHa: number; lastGrazedEnd: string | null; ring: Ring | null }[] };
export type FlockRow = { id: string; name: string; species: string; count: number; startFieldId: string | null; startSectionId: string | null; startSince: string | null };

type FlockState = {
  id: string; name: string; species: Species; count: number;
  startFieldId: string | null; startSectionId: string | null; startSince: string | null;
  locks: LockedMove[]; changes: FlockChange[]; allowed: string[]; // tom = alle
  mode: "følger" | "egen"; follows: string | null; from: string | null; stayDays: number | null;
};

const LEVEL = { lav: 0.6, middel: 0.8, høj: 1.0 } as const;
const STANDING = { lav: 1300, middel: 1800, høj: 2500 } as const;
const MONTHS = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];
const SHORT = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const KIND_LABEL: Record<ChangeKind, string> = { lam: "Lam født", købt: "Købt", slagtet: "Slagtet", død: "Død", andet: "Andet" };
const fmtHa = (ha: number) => (ha < 0.1 ? `${Math.round(ha * 10000)} m²` : `${ha.toLocaleString("da-DK", { maximumFractionDigits: 2 })} ha`);
/** Sætning om træer og buske på en mark: hvor mange der er trukket fra, og om unge må beskyttes mod dyrene */
function plantNote(f: FieldRow): { text: string; young: string | null } | null {
  if (f.plants.length === 0) return null;
  const total = f.plants.reduce((s, p) => s + p.quantity, 0);
  const young = f.plants.filter(p => p.young);
  const youngN = young.reduce((s, p) => s + p.quantity, 0);
  const names = young.slice(0, 3).map(p => p.name).join(", ") + (young.length > 3 ? " m.fl." : "");
  return {
    text: f.sections.length > 0
      ? `${total} træer og buske står på marken. Sektionerne findes allerede, så tjek at de ikke ligger oven i dem.`
      : `${total} træer og buske står på marken og er trukket fra arealet, med lidt luft rundt om.`,
    young: youngN > 0 ? `${youngN} er unge (${names}). Dyr æder bark og skud, så de skal hegnes ind eller beskyttes, ellers kan de gå til.` : null,
  };
}
const fmtNum = (n: number) => Math.round(n).toLocaleString("da-DK");
const fmtDay = (iso: string) => { const d = new Date(iso + "T12:00:00Z"); return `${d.getUTCDate()}. ${SHORT[d.getUTCMonth()]}`; };

function asSpecies(s: string): Species {
  return (["sheep", "cattle", "goats", "chickens", "pigs", "other"] as const).includes(s as Species) ? (s as Species) : "other";
}

export default function RotationPlannerTool({ farmId, fields, flocks, blocked, mapboxToken, plan }: { farmId: string; fields: FieldRow[]; flocks: FlockRow[]; blocked: Ring[]; mapboxToken: string; plan: { createdAt: string; year: number } | null }) {
  const today = toISODate(new Date());
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(Number(today.slice(5, 7)) >= 10 ? thisYear + 1 : thisYear);
  const [step, setStep] = useState<"input" | "plan">("input");
  const [use, setUse] = useState<Record<string, number>>(() => Object.fromEntries(fields.map(f => [f.id, f.sections.length > 0 || f.areaHa >= 0.5 ? f.areaHa : 0])));
  const [flockState, setFlockState] = useState<FlockState[]>(() => flocks.map(f => ({
    id: f.id, name: f.name, species: asSpecies(f.species), count: f.count, startFieldId: f.startFieldId, startSectionId: f.startSectionId,
    startSince: f.startSince, locks: [], changes: [], allowed: [], mode: "følger", follows: null, from: null, stayDays: null,
  })));
  const [productivity, setProductivity] = useState<keyof typeof LEVEL>("middel");
  const [standing, setStanding] = useState<keyof typeof STANDING>("middel");
  const [hydrated, setHydrated] = useState(false);
  const [layouts, setLayouts] = useState<Record<string, FieldLayout>>(() => Object.fromEntries(
    fields.filter(f => f.ring && f.sections.length > 0 && f.sections.every(s => s.ring)).map(f => [f.id, {
      sections: f.sections.map(s => ({ id: s.id, name: s.name, pieces: [[s.ring!]], areaM2: s.areaHa * 10000 })), used: true, angle: 0, key: "db", loadKey: 0,
    }]),
  ));
  const [zones, setZones] = useState<Record<string, Ring[]>>({});
  const [netM, setNetM] = useState<number | null>(null);
  const [netShare, setNetShare] = useState(0.4);

  // Udkast gemmes i browseren, så det ikke går tabt
  const storageKey = `tend-rotation-draft-${farmId}`;
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const d = JSON.parse(raw);
        if (d.use) setUse(prev => ({ ...prev, ...d.use }));
        if (d.flocks) setFlockState(prev => prev.map(p => ({ ...p, ...(d.flocks[p.id] ?? {}) })));
        if (d.productivity) setProductivity(d.productivity);
        if (d.standing) setStanding(d.standing);
        if (d.year) setYear(d.year);
        if (d.layouts) setLayouts(prev => ({ ...prev, ...Object.fromEntries(Object.entries(d.layouts as Record<string, FieldLayout>).filter(([id, l]) => fields.some(f => f.id === id) && (l.sections ?? []).every(x => Array.isArray(x.pieces?.[0]?.[0]?.[0]))).map(([id, l]) => [id, { ...l, loadKey: (prev[id]?.loadKey ?? 0) + 1 }])) }));
        if (d.zones) setZones(d.zones);
        if (d.netM) setNetM(d.netM);
        if (d.netShare) setNetShare(d.netShare);
      }
    } catch { /* ignorer */ }
    setHydrated(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);
  useEffect(() => {
    if (!hydrated) return;
    const f: Record<string, Partial<FlockState>> = {};
    for (const s of flockState) f[s.id] = { count: s.count, locks: s.locks, changes: s.changes, allowed: s.allowed, mode: s.mode, follows: s.follows, from: s.from, stayDays: s.stayDays, startFieldId: s.startFieldId };
    try { localStorage.setItem(storageKey, JSON.stringify({ use, flocks: f, productivity, standing, year, layouts, zones, netM, netShare })); } catch { /* ignorer */ }
  }, [hydrated, storageKey, use, flockState, productivity, standing, year, layouts, zones, netM, netShare]);

  // Brugbart areal pr. mark efter fradrag af bede og uegnede områder (kun marker med omrids på kortet)
  const usableByField = useMemo(() => {
    const o: Record<string, number> = {};
    for (const f of fields) if (f.ring) o[f.id] = usableAreaM2(f.ring, blocked, zones[f.id] ?? []) / 10000;
    return o;
  }, [fields, blocked, zones]);
  const useEff = (f: FieldRow) => {
    const u = Math.min(f.areaHa, use[f.id] ?? 0);
    return f.ring && f.sections.length === 0 && usableByField[f.id] !== undefined ? Math.min(u, usableByField[f.id]) : u;
  };

  const makeInput = (withLayouts: boolean, sectionHa: number | null): PlanInput => {
    const fieldInputs: FieldInput[] = fields.map(f => {
      const lay = layouts[f.id];
      if (withLayouts && lay && lay.sections.length > 0 && (use[f.id] ?? 0) > 0) {
        const secs = lay.sections.map(x => ({ id: x.id, name: x.name, areaHa: x.areaM2 / 10000, lastGrazedEnd: f.sections.find(y => y.id === x.id)?.lastGrazedEnd ?? null }));
        return { id: f.id, name: f.name, areaHa: f.areaHa, useHa: secs.reduce((a, x) => a + x.areaHa, 0), sections: secs };
      }
      return { id: f.id, name: f.name, areaHa: f.areaHa, useHa: useEff(f), sections: f.sections };
    });
    const flockInputs: FlockInput[] = flockState.filter(f => f.count > 0 || f.changes.length > 0).map(f => ({
      id: f.id, name: f.name, species: f.species, count: f.count, changes: f.changes.filter(c => c.date && c.delta),
      startFieldId: f.startFieldId, startSectionId: f.startSectionId, startSince: f.startSince,
      locks: f.locks.filter(l => l.date && l.fieldId), allowedFieldIds: f.allowed,
      chickenMode: f.mode, followsFlockId: f.follows, fromDate: f.from, stayDays: f.stayDays,
    }));
    return {
      fields: fieldInputs, flocks: flockInputs, startDate: today, endDate: `${year}-12-31`,
      settings: { productivity: LEVEL[productivity], startStanding: STANDING[standing], sectionHa },
    };
  };
  const net = netM ? netDims(netM, netShare) : null;
  const netHa = net ? (net.a * net.b) / 10000 : null;
  const baseInput = useMemo(() => makeInput(false, netHa),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [fields, flockState, use, year, today, productivity, standing, netM, netShare, usableByField]);
  const baseResult = useMemo(() => (step === "plan" ? planGrazing(baseInput) : null), [step, baseInput]);
  const input = useMemo(() => makeInput(true, netHa ?? baseResult?.sectionHa ?? null),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [fields, flockState, use, year, today, productivity, standing, netM, netShare, usableByField, layouts, baseResult]);

  const result = useMemo(() => (step === "plan" ? planGrazing(input) : null), [step, input]);
  const suggestions = useMemo(() => (result ? suggest(input, result) : []), [result, input]);

  // Forslag til sektioner på kortet (så længe brugeren ikke har rettet dem selv)
  useEffect(() => {
    if (!baseResult) return;
    setLayouts(prev => {
      let changed = false;
      const next = { ...prev };
      for (const f of fields) {
        if (!f.ring || f.sections.length > 0 || (use[f.id] ?? 0) <= 0) continue;
        const cur = prev[f.id];
        if (cur?.used) continue;
        const usableM2 = (usableByField[f.id] ?? 0) * 10000;
        if (usableM2 <= 0) continue;
        const n = Math.max(1, baseResult.sections.filter(x => x.fieldId === f.id).length);
        const frac = Math.min(1, (useEff(f) * 10000) / usableM2);
        const zs = zones[f.id] ?? [];
        const zkey = zs.map(z => z.length + ":" + z.reduce((a, p) => a + p[0] + p[1], 0).toFixed(6)).join("/");
        if (net) {
          const key = `net|${netM}|${netShare}|${cur?.variant ?? 0}|${frac.toFixed(3)}|${zkey}`;
          if (cur && cur.key === key) continue;
          const maxCells = frac < 0.999 ? Math.max(1, Math.round((useEff(f) * 10000) / (net.a * net.b))) : undefined;
          const { sections } = layoutNetCells({ field: f.ring, beds: blocked, zones: zs, a: net.a, b: net.b, maxCells, variant: cur?.variant ?? 0, namePrefix: f.name });
          next[f.id] = { sections, used: false, angle: 0, variant: cur?.variant ?? 0, key, loadKey: (cur?.loadKey ?? 0) + 1 };
        } else {
          const key = `${n}|${cur?.manualAngle ?? "auto"}|${frac.toFixed(3)}|${zkey}`;
          if (cur && cur.key === key) continue;
          const o = { field: f.ring, beds: blocked, zones: zs, count: n, useFraction: frac, namePrefix: f.name };
          const angle = cur?.manualAngle ?? autoAngle(o);
          const { sections } = layoutSections({ ...o, angleDeg: angle });
          next[f.id] = { sections, used: false, angle, manualAngle: cur?.manualAngle, key, loadKey: (cur?.loadKey ?? 0) + 1 };
        }
        changed = true;
      }
      return changed ? next : prev;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseResult, fields, use, zones, usableByField, blocked, layouts, net?.a, net?.b, netM, netShare]);

  function editLayout(fid: string, sections: LSection[]) {
    setLayouts(prev => ({ ...prev, [fid]: { ...(prev[fid] ?? { angle: 0, key: "", loadKey: 0 }), sections, used: true } }));
  }
  function redraw(fid: string, turn: boolean) {
    const cur = layouts[fid];
    if (cur?.used && !window.confirm("Dine ændringer af sektionerne på denne mark erstattes af et nyt forslag. Fortsæt?")) return;
    setLayouts(prev => (prev[fid] ? { ...prev, [fid]: { ...prev[fid], used: false, stale: false, key: "", manualAngle: turn && !netM ? (prev[fid].angle + 90) % 180 : undefined, variant: netM ? (turn ? (prev[fid].variant ?? 0) + 1 : 0) : undefined } } : prev));
  }
  function changeZones(fid: string, next: Ring[], reload: boolean) {
    setZones(z => ({ ...z, [fid]: next }));
    // Rettet af brugeren: sektionerne røres ikke, men brugeren får besked om at tegne forfra
    setLayouts(prev => (prev[fid] ? { ...prev, [fid]: { ...prev[fid], stale: prev[fid].used ? true : prev[fid].stale, loadKey: reload ? prev[fid].loadKey + 1 : prev[fid].loadKey } } : prev));
  }

  const usedHa = fields.reduce((s, f) => s + Math.min(f.areaHa, use[f.id] ?? 0), 0);
  const usedFields = fields.filter(f => (use[f.id] ?? 0) > 0);
  const nanimals = flockState.filter(f => f.species !== "chickens").reduce((s, f) => s + f.count, 0);
  const canPlan = usedHa > 0 && flockState.some(f => f.count > 0);

  async function implement() {
    if (!result) return;
    setSaving(true); setSaveErr(null);
    const out = await commitRotationPlan(createClient(), { farmId, year, today, result, fields, layouts });
    if ("error" in out) { setSaving(false); setSaveErr(out.error); return; }
    // Sektionerne findes nu i databasen: kortudkastet for de marker er ikke længere nødvendigt
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) { const d = JSON.parse(raw); for (const f of fields) if (d.layouts) delete d.layouts[f.id]; localStorage.setItem(storageKey, JSON.stringify(d)); }
    } catch { /* ignorer */ }
    router.push("/rotation");
    router.refresh();
  }

  function patchFlock(id: string, patch: Partial<FlockState>) {
    setFlockState(prev => prev.map(f => (f.id === id ? { ...f, ...patch } : f)));
  }

  // ── Trin 1: hvad har jeg ───────────────────────────────────────
  if (step === "input" || !result) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <label className="text-sm text-earth-300">Plan for</label>
          <select className="input text-sm w-28" value={year} onChange={e => setYear(Number(e.target.value))}>
            {[thisYear, thisYear + 1].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <span className="text-xs text-earth-500">til 31. december. Start-dato vælger du pr. flok nedenfor.</span>
        </div>

        {/* Marker */}
        <section className="rounded-2xl p-4 space-y-3" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
          <div>
            <p className="text-sm font-semibold text-earth-100">Hvilken jord må dyrene bruge?</p>
            <p className="text-[11px] text-earth-400 mt-0.5">{usedHa.toLocaleString("da-DK", { maximumFractionDigits: 2 })} ha valgt. Tag en mark fra, hvis der er bede eller afgrøder, eller en del af den.</p>
          </div>
          {fields.length === 0 && <p className="text-xs text-earth-500">Du har ingen marker endnu. Opret dem under Jordbrug › Marker.</p>}
          <div className="space-y-2">
            {fields.map(f => {
              const ha = Math.min(f.areaHa, use[f.id] ?? 0);
              const on = ha > 0;
              return (
                <div key={f.id} className="rounded-xl px-3 py-2.5" style={{ background: on ? "rgba(163,230,53,0.06)" : "rgba(255,255,255,0.03)" }}>
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input type="checkbox" checked={on} onChange={e => setUse(u => ({ ...u, [f.id]: e.target.checked ? f.areaHa : 0 }))} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm text-earth-100">{f.name}</span>
                      <span className="block text-[11px] text-earth-400">{f.areaHa.toLocaleString("da-DK")} ha{f.sections.length > 0 ? ` · ${f.sections.length} sektioner findes` : ""}</span>
                    </span>
                    {on && <span className="text-xs text-earth-300">{ha.toLocaleString("da-DK", { maximumFractionDigits: 2 })} ha</span>}
                  </label>
                  {on && (() => { const n = plantNote(f); return n && (
                    <p className="text-[11px] text-earth-400 mt-1.5 pl-7">{n.text}{n.young && <span style={{ color: "#fbbf24" }}> {n.young}</span>}</p>
                  ); })()}
                  {on && f.areaHa > 0.3 && f.sections.length === 0 && (
                    <input type="range" min={Math.round(f.areaHa * 10) / 10 * 0.1} max={f.areaHa} step={0.05} value={ha}
                      onChange={e => setUse(u => ({ ...u, [f.id]: Number(e.target.value) }))} className="w-full mt-2" aria-label="Hvor meget af marken" />
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Flokke */}
        <section className="rounded-2xl p-4 space-y-3" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
          <div>
            <p className="text-sm font-semibold text-earth-100">Hvilke dyr har du?</p>
            <p className="text-[11px] text-earth-400 mt-0.5">Antal i dag. Ændringer hen over året lægger du ind under hver flok.</p>
          </div>
          {flockState.length === 0 && <p className="text-xs text-earth-500">Du har ingen flokke endnu. Opret dem under Dyr › Flokke.</p>}
          {flockState.map(f => (
            <FlockEditor key={f.id} f={f} fields={usedFields} others={flockState.filter(o => o.id !== f.id && o.species !== "chickens")}
              onChange={p => patchFlock(f.id, p)} today={today} openByDefault={flockState.length <= 2} />
          ))}
        </section>

        {/* Avanceret */}
        <details className="group rounded-2xl" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
          <summary className="list-none cursor-pointer px-4 py-3 flex items-center justify-between select-none">
            <span className="text-sm font-semibold text-earth-100">Græsset på din jord</span>
            <span className="text-xs text-earth-400"><span className="group-open:hidden">Vis ›</span><span className="hidden group-open:inline">Skjul ‹</span></span>
          </summary>
          <div className="px-4 pb-4 space-y-3 border-t border-white/5 pt-3">
            <p className="text-[11px] text-earth-400">Standardtal for dansk græs. Rette dem, hvis du ved, at din jord gror hurtigere eller langsommere.</p>
            <div>
              <label className="label text-[10px]">Hvor godt gror græsset?</label>
              <div className="flex gap-1 mt-1">
                {(Object.keys(LEVEL) as (keyof typeof LEVEL)[]).map(k => <Pill key={k} on={productivity === k} onClick={() => setProductivity(k)}>{k}</Pill>)}
              </div>
            </div>
            <div>
              <label className="label text-[10px]">Hvor meget græs er der nu?</label>
              <div className="flex gap-1 mt-1">
                {(Object.keys(STANDING) as (keyof typeof STANDING)[]).map(k => <Pill key={k} on={standing === k} onClick={() => setStanding(k)}>{k}</Pill>)}
              </div>
            </div>
          </div>
        </details>

        <button type="button" disabled={!canPlan} onClick={() => setStep("plan")} className="w-full btn-primary text-sm py-3 disabled:opacity-40">
          Lav plan for {year}
        </button>
        {!canPlan && <p className="text-[11px] text-earth-500 text-center">Vælg mindst én mark og en flok med dyr.</p>}
      </div>
    );
  }

  // ── Trin 2: planen ─────────────────────────────────────────────
  const r = result;
  const maxBar = Math.max(1, ...r.months.map(m => m.demandKg));
  const flockById = new Map(flockState.map(f => [f.id, f]));
  const secLabel = new Map(r.sections.map(s => [s.key, s]));
  const hasGrazers = r.totalDemandKg > 0;
  const meanHa = r.sections.length ? r.sections.reduce((a, x) => a + x.ha, 0) / r.sections.length : r.sectionHa;
  const hayPct = r.totalDemandKg > 0 ? Math.round((r.totalHayKg / r.totalDemandKg) * 100) : 0;

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => setStep("input")} className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm"
        style={{ background: "rgba(255,255,255,0.05)", color: "var(--text-muted)" }}>
        <RotateCcw size={14} /> Ret og regn igen
      </button>

      {/* Overblik */}
      {hasGrazers ? (
        <div className="grid grid-cols-2 gap-2">
          <Tile label="Tilskudsfoder" value={r.totalHayKg < 20 ? "Ikke nødvendigt" : `ca. ${r.hayBales} baller hø`} sub={r.totalHayKg < 20 ? "græsset rækker hele året" : `${hayPct} % af dyrenes foder skal købes eller slås`} warn={hayPct > 15} />
          <Tile label="Græsset udnyttes" value={`${Math.round(r.utilization * 100)} %`} sub={r.utilization < 0.4 ? "der er meget ubrugt græs" : "af det der gror"} warn={false} />
          <Tile label="Flytninger" value={`${r.moves}`} sub={`mellem ${r.sections.length} sektioner à ca. ${fmtHa(meanHa)}`} warn={false} />
          <Tile label="For kort hvile" value={r.shortDays === 0 ? "Ingen" : `${r.shortDays} dage`} sub={r.shortDays === 0 ? "alle sektioner når at hvile" : "dyrene er tilbage, før græsset er klar"} warn={r.shortDays > 0} />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Tile label="Sektioner" value={`${r.sections.length}`} sub={`à ca. ${fmtHa(meanHa)} hver`} warn={false} />
          <Tile label="Flytninger" value={`${r.moves}`} sub="hele perioden" warn={false} />
          <Tile label="Hvile mellem besøg" value={`ca. ${r.avgRestDays} dage`} sub="før høns er tilbage på samme sted" warn={r.avgRestDays < 35} />
          <Tile label="For kort hvile" value={r.shortDays === 0 ? "Ingen" : `${r.shortDays} dage`} sub={r.shortDays === 0 ? "alle sektioner når at hvile" : "tilbage, før jorden er hvilet"} warn={r.shortDays > 0} />
        </div>
      )}

      {r.warnings.map((w, i) => <p key={i} className="text-xs flex gap-1.5" style={{ color: "#fbbf24" }}><AlertTriangle size={13} className="flex-shrink-0 mt-0.5" />{w}</p>)}

      {/* Forslag */}
      {suggestions.length > 0 && (
        <section className="rounded-2xl p-4 space-y-3" style={{ background: "rgba(251,191,36,0.06)", border: "1px solid rgba(251,191,36,0.2)" }}>
          <p className="text-xs font-semibold uppercase tracking-widest flex items-center gap-1.5" style={{ color: "#fbbf24" }}><Lightbulb size={13} /> Hvad kan forbedres</p>
          {suggestions.map((s, i) => (
            <div key={i}>
              <p className="text-sm text-earth-100">{s.title}</p>
              <p className="text-[12px] text-earth-300 leading-snug mt-0.5">{s.detail}</p>
            </div>
          ))}
          <p className="text-[11px] text-earth-500">Tryk "Ret og regn igen" for at prøve en ændring.</p>
        </section>
      )}

      {/* Måned for måned */}
      {hasGrazers && <section className="rounded-2xl p-4" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
        <p className="text-sm font-semibold text-earth-100">Græs og foder måned for måned</p>
        <div className="flex items-end gap-1 h-28 mt-3">
          {r.months.map(m => {
            const gh = (m.grassKg / maxBar) * 100, hh = (m.hayKg / maxBar) * 100;
            return (
              <div key={`${m.year}-${m.month}`} className="flex-1 min-w-0 flex flex-col items-center gap-1">
                <div className="w-full flex flex-col-reverse h-24 rounded-sm overflow-hidden" style={{ background: "rgba(255,255,255,0.04)" }}
                  title={`${MONTHS[m.month]}: græs ${fmtNum(m.grassKg)} kg · hø ${fmtNum(m.hayKg)} kg tørstof`}>
                  <div style={{ height: `${gh}%`, background: "#a3e635" }} />
                  <div style={{ height: `${hh}%`, background: "#fbbf24" }} />
                </div>
                <span className="text-[8px] text-earth-500">{SHORT[m.month]}</span>
              </div>
            );
          })}
        </div>
        <p className="text-[10px] text-earth-500 mt-2"><span style={{ color: "#a3e635" }}>Grøn</span> = græs dyrene æder · <span style={{ color: "#fbbf24" }}>gul</span> = tilskudsfoder (hø) · søjlens højde = dyrenes behov</p>
      </section>}

      {/* Plan pr. flok */}
      <section className="space-y-2">
        <p className="text-sm font-semibold text-earth-100 px-1">Flytteplan</p>
        {input.flocks.map(f => (
          <FlockPlan key={f.id} name={f.name} species={f.species} count={f.count} from={f.fromDate ?? null} stays={r.stays.filter(s => s.flockId === f.id)} secLabel={secLabel} />
        ))}
      </section>

      <section className="rounded-2xl p-4 space-y-3" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
        <div>
          <p className="text-sm font-semibold text-earth-100">Sektioner på kortet</p>
          <p className="text-[11px] text-earth-400 mt-0.5">Sådan deler planen marken. Ret dem, så de passer til virkeligheden. Bede (grå, med lidt luft omkring) bliver ikke brugt. Markér områder, hvor der står vand (rødt), så undgår planen dem.</p>
        </div>
        <div>
          <label className="label text-[10px]">Har du et mobilt hegn? Længde i meter (valgfrit)</label>
          <input type="number" min="0" placeholder="fx 50" className="input w-full mt-0.5 text-sm" value={netM ?? ""} onChange={e => setNetM(Number(e.target.value) > 0 ? Number(e.target.value) : null)} />
          {net && (
            <div className="mt-2 space-y-1.5">
              <p className="text-[11px] text-earth-300">Hvilken form vil du lave af nettet? Planen lægger så mange af dem som muligt ind på marken, uden om bede og uegnede områder.</p>
              <div className="flex gap-1.5">
                {[0.2, 0.3, 0.4].map(sh => {
                  const d = netDims(netM!, sh);
                  return <button key={sh} type="button" className="flex-1 py-2 rounded-lg text-xs" onClick={() => setNetShare(sh)}
                    style={{ background: netShare === sh ? "var(--clay, #c4622a)" : "var(--surface-raised)", color: netShare === sh ? "#fff" : "var(--text-muted)" }}>
                    {d.a.toLocaleString("da-DK")} × {d.b.toLocaleString("da-DK")} m<span className="block text-[10px] opacity-80">{Math.round(d.a * d.b)} m²</span>
                  </button>;
                })}
              </div>
            </div>
          )}
        </div>
        {usedFields.map(f => {
          const secs = r.sections.filter(x => x.fieldId === f.id);
          const lay = layouts[f.id];
          const line = `${secs.length} ${secs.length === 1 ? "sektion" : "sektioner"} à ca. ${fmtHa(secs.length ? secs.reduce((a, x) => a + x.ha, 0) / secs.length : 0)}`;
          if (!f.ring || !mapboxToken) {
            return <p key={f.id} className="text-[12px] text-earth-300"><span className="text-earth-100">{f.name}</span>: {line}. Marken har ikke noget omrids på kortet, så sektionerne kan ikke vises. Tegn marken under Jordbrug › Marker.</p>;
          }
          if (f.sections.length > 0 && !f.sections.every(x => x.ring)) {
            return <p key={f.id} className="text-[12px] text-earth-300"><span className="text-earth-100">{f.name}</span>: {f.sections.length} sektioner findes allerede uden kort. Planen bruger deres størrelse.</p>;
          }
          const mine = zones[f.id] ?? [];
          const areas = lay?.sections.map(x => x.areaM2) ?? [];
          return (
            <details key={f.id} className="group rounded-xl" style={{ background: "rgba(255,255,255,0.03)" }} open={usedFields.length === 1}>
              <summary className="list-none cursor-pointer px-3 py-2.5 flex items-center justify-between select-none gap-2">
                <span className="min-w-0">
                  <span className="block text-sm text-earth-100">{f.name}</span>
                  <span className="block text-[11px] text-earth-400">{line}{lay?.used && f.sections.length === 0 ? " · rettet af dig" : ""}</span>
                </span>
                <span className="text-xs text-earth-400 flex-shrink-0"><span className="group-open:hidden">Vis kort ›</span><span className="hidden group-open:inline">Skjul ‹</span></span>
              </summary>
              <div className="px-3 pb-3 space-y-2 border-t border-white/5 pt-3">
                {lay && (
                  <SectionLayoutMap token={mapboxToken} field={f.ring} beds={bedBlockRings(f.ring, blocked)} zones={mine} sections={lay.sections} loadKey={lay.loadKey}
                    namePrefix={f.name} onSections={sx => editLayout(f.id, sx)} onZones={z => changeZones(f.id, z, false)} />
                )}
                {netM && areas.length === 0 && <p className="text-[11px]" style={{ color: "#fbbf24" }}>Der er ikke plads til en hel indhegning på {net?.a} × {net?.b} m her. Prøv en anden form, eller tag mere jord med.</p>}
                {(() => { const n = plantNote(f); return n && <p className="text-[11px] text-earth-400">{n.text}{n.young && <span style={{ color: "#fbbf24" }}> {n.young}</span>}</p>; })()}
                {areas.length > 0 && <p className="text-[11px] text-earth-400">{areas.length} sektioner, {Math.round(Math.min(...areas))}–{Math.round(Math.max(...areas))} m² hver. Numrene på kortet er sektionernes rækkefølge.</p>}
                {f.sections.length === 0 && (
                  <div className="flex gap-1.5">
                    <button type="button" className="flex-1 py-2 rounded-lg text-xs" style={{ background: "var(--surface-raised)", color: "var(--text-muted)" }} onClick={() => redraw(f.id, false)}>{netM ? "Placér forfra" : "Tegn sektionerne forfra"}</button>
                    <button type="button" className="flex-1 py-2 rounded-lg text-xs" style={{ background: "var(--surface-raised)", color: "var(--text-muted)" }} onClick={() => redraw(f.id, true)}>{netM ? "Prøv en anden placering" : "Skær den anden vej"}</button>
                  </div>
                )}
                {lay?.stale && <p className="text-[11px]" style={{ color: "#fbbf24" }}>Du har ændret uegnede områder. Tryk Tegn sektionerne forfra, så sektionerne tager hensyn til dem.</p>
                }
                {mine.map((z, i) => (
                  <div key={i} className="flex items-center justify-between text-[11px] text-earth-300">
                    <span>Uegnet område {i + 1}</span>
                    <button type="button" className="text-earth-400 underline" onClick={() => changeZones(f.id, mine.filter((_, j) => j !== i), true)}>Fjern</button>
                  </div>
                ))}
              </div>
            </details>
          );
        })}
        <p className="text-[11px] text-earth-500">Planen bruger de sektioner, du ser her, når du har rettet dem. Størrelsen foreslås, så der er mest muligt græs, færrest mulige flytninger og nok hvile.</p>
      </section>

      <details className="group rounded-2xl" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
        <summary className="list-none cursor-pointer px-4 py-3 flex items-center justify-between select-none">
          <span className="text-sm font-semibold text-earth-100">Hvad planen bygger på</span>
          <span className="text-xs text-earth-400"><span className="group-open:hidden">Vis ›</span><span className="hidden group-open:inline">Skjul ‹</span></span>
        </summary>
        <ul className="px-4 pb-4 border-t border-white/5 pt-3 space-y-1.5 text-[12px] text-earth-300 list-disc list-inside">
          <li>Korte ophold (højst 3 dage i vækstsæsonen, 6 om vinteren) og lang hvile: 30 dage om sommeren, 45–55 om foråret og efteråret.</li>
          <li>Dyrene lader en del af græsset stå (ca. 4 cm), så planterne kan vokse hurtigt igen.</li>
          <li>Dyrene går ude hele året. Når der ikke er græs nok, regner planen med tilskudsfoder.</li>
          <li>Høns følger efter drøvtyggerne (3–8 dage efter) og flyttes, når en ny sektion er forladt, eller de har deres egen plan, hvor opholdet regnes ud fra pladsen pr. høne.</li>
          <li>Græsvæksten er et dansk gennemsnit ({productivity} fertilitet). Din egen jord og vejret afgør, så ret planen til, når du ser græsset.</li>
        </ul>
      </details>

      {(() => {
        const dbIds = new Set(fields.flatMap(f => f.sections.map(x => x.id)));
        const fresh = result.sections.filter(x => !dbIds.has(x.key)).length;
        const reuse = result.sections.length - fresh;
        const moves = result.stays.filter(x => x.to >= today).length;
        return (
          <section className="card space-y-2.5">
            <h3 className="text-sm font-semibold text-earth-100">Implementér planen</h3>
            <p className="text-xs text-earth-300 leading-relaxed">
              {fresh > 0 ? `${fresh} nye sektioner oprettes på marken${reuse > 0 ? `, og ${reuse} eksisterende bruges` : ""}. ` : `De ${reuse} eksisterende sektioner bruges. `}
              De {moves} flytninger frem til 31. december kommer i kalenderen og under Drift, og du krydser dem af på Rotation-siden, når dyrene er flyttet. Sektioner, bede og tidligere flytninger bliver ikke slettet.
            </p>
            {plan && <p className="text-[11px]" style={{ color: "#fbbf24" }}>Du har allerede en plan fra {new Date(plan.createdAt).toLocaleDateString("da-DK")}. Den erstattes af denne.</p>}
            <p className="text-[11px] text-earth-500">Vil du ændre noget senere, kan du åbne planen igen og regne fra i dag med dyrenes faktiske placering.</p>
            {saveErr && <p className="text-xs" style={{ color: "#fca5a5" }}>{saveErr}</p>}
            <button type="button" onClick={implement} disabled={saving || moves === 0} className="btn-primary w-full">{saving ? "Gemmer..." : "Implementér planen"}</button>
          </section>
        );
      })()}
    </div>
  );
}

function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex-1 py-1.5 rounded-lg text-xs capitalize"
      style={{ background: on ? "var(--clay, #c4622a)" : "var(--surface-raised)", color: on ? "#fff" : "var(--text-muted)" }}>{children}</button>
  );
}

function Tile({ label, value, sub, warn }: { label: string; value: string; sub: string; warn: boolean }) {
  return (
    <div className="rounded-xl p-3" style={{ background: warn ? "rgba(251,191,36,0.08)" : "rgba(163,230,53,0.07)" }}>
      <p className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: warn ? "#fbbf24" : "#a3e635" }}>{label}</p>
      <p className="text-lg font-bold text-earth-50 leading-tight mt-0.5">{value}</p>
      <p className="text-[10px] text-earth-400 mt-0.5">{sub}</p>
    </div>
  );
}

function FlockPlan({ name, species, count, from, stays, secLabel }: { name: string; species: Species; count: number; from: string | null; stays: Stay[]; secLabel: Map<string, { label: string; fieldName: string }> }) {
  const byMonth = new Map<string, Stay[]>();
  for (const s of stays) { const k = s.from.slice(0, 7); byMonth.set(k, [...(byMonth.get(k) ?? []), s]); }
  const first = stays[0];
  const used = new Set(stays.map(s => s.sectionKey));
  const fieldsUsed = [...new Set(stays.map(s => secLabel.get(s.sectionKey)?.fieldName).filter(Boolean))];
  const avgStay = stays.length > 1 ? Math.round(stays.slice(0, -1).reduce((a, x) => a + x.days, 0) / (stays.length - 1)) : 0;
  const avgRest = stays.length > 1 ? Math.round(stays.slice(1).reduce((a, x) => a + Math.min(x.restBefore, 120), 0) / (stays.length - 1)) : 0;
  const summary = !first ? "Ingen ophold i perioden."
    : stays.length === 1 ? `${count} ${SPECIES_LABEL[species]} bliver på ${secLabel.get(first.sectionKey)?.label} hele perioden.`
    : `${count} ${SPECIES_LABEL[species]} flyttes ca. hver ${avgStay}. dag mellem ${used.size} sektioner på ${fieldsUsed.join(" og ")}. Hver sektion hviler i snit ca. ${avgRest} dage, før de er tilbage${from ? ` Første dag på græs: ${fmtDay(from)}.` : "."}`;
  return (
    <details className="group rounded-2xl" style={{ background: "var(--surface)", border: "1px solid rgba(255,255,255,0.07)" }}>
      <summary className="list-none cursor-pointer px-4 py-3 select-none">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-earth-100">{name} <span className="font-normal text-earth-400">· {SPECIES_LABEL[species]}</span></span>
          <span className="text-xs text-earth-400"><span className="group-open:hidden">Vis ›</span><span className="hidden group-open:inline">Skjul ‹</span></span>
        </div>
        <p className="text-[12px] text-earth-300 leading-snug mt-1">{summary}</p>
      </summary>
      <div className="border-t border-white/5 divide-y divide-white/5">
        {[...byMonth.entries()].map(([k, list]) => {
          const [y, m] = k.split("-").map(Number);
          return (
            <details key={k} className="group/m">
              <summary className="list-none cursor-pointer px-4 py-2 flex items-center justify-between select-none">
                <span className="text-[12px] text-earth-200 capitalize">{MONTHS[m - 1]} {y}</span>
                <span className="text-[11px] text-earth-500">{list.length} ophold</span>
              </summary>
              <div className="px-4 pb-2 space-y-1">
                {list.map((s, i) => (
                  <p key={i} className="text-[11px] text-earth-300 leading-snug">
                    <span className="text-earth-100">{fmtDay(s.from)}{s.days > 1 ? `–${fmtDay(s.to)}` : ""}</span>
                    {" · "}{secLabel.get(s.sectionKey)?.label}
                    {s.count > 0 && <span className="text-earth-500"> · {s.count} dyr</span>}
                    {s.locked && <span style={{ color: "#a3e635" }}> · aftalt flytning</span>}
                    {s.short && <span style={{ color: "#fbbf24" }}> · for kort hvile</span>}
                    {s.deficitKg > 5 && <span style={{ color: "#fbbf24" }}> · tilskudsfoder</span>}
                  </p>
                ))}
              </div>
            </details>
          );
        })}
      </div>
    </details>
  );
}

function FlockEditor({ f, fields, others, onChange, today, openByDefault }: { f: FlockState; fields: FieldRow[]; others: FlockState[]; onChange: (p: Partial<FlockState>) => void; today: string; openByDefault: boolean }) {
  const chickens = f.species === "chickens";
  const field = fields.find(x => x.id === f.startFieldId);
  return (
    <details className="group rounded-xl" style={{ background: "rgba(255,255,255,0.03)" }} open={openByDefault}>
      <summary className="list-none cursor-pointer px-3 py-2.5 flex items-center justify-between select-none gap-2">
        <span className="min-w-0">
          <span className="block text-sm text-earth-100">{f.name} <span className="text-earth-400 font-normal">· {SPECIES_LABEL[f.species]}</span></span>
          <span className="block text-[11px] text-earth-400">{f.count} dyr · på græs fra {f.from ? fmtDay(f.from) : "i dag"}{field ? ` · går nu på ${field.name}` : ""}{f.changes.length > 0 ? ` · ${f.changes.length} ændringer` : ""}{f.locks.length > 0 ? ` · ${f.locks.length} aftalte flytninger` : ""}</span>
        </span>
        <span className="text-xs text-earth-400 flex-shrink-0"><span className="group-open:hidden">Ret ›</span><span className="hidden group-open:inline">Luk ‹</span></span>
      </summary>
      <div className="px-3 pb-3 space-y-3 border-t border-white/5 pt-3">
        <div>
          <label className="label text-[10px]">Hvornår skal de på græs?</label>
          <input type="date" className="input w-full mt-0.5 text-sm" value={f.from ?? ""} onChange={e => onChange({ from: e.target.value || null })} />
          <p className="text-[10px] text-earth-500 mt-1">Vælg en dato i kalenderen, fx 1. marts. Tom = de er på græs allerede i dag.</p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label text-[10px]">Antal i dag</label>
            <input type="number" min="0" className="input w-full mt-0.5 text-sm" value={f.count} onChange={e => onChange({ count: Number(e.target.value) })} />
          </div>
          <div>
            <label className="label text-[10px]">Går nu på</label>
            <select className="input w-full mt-0.5 text-sm" value={f.startFieldId ?? ""} onChange={e => onChange({ startFieldId: e.target.value || null, startSectionId: null })}>
              <option value="">Planen vælger</option>
              {fields.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </div>
        </div>

        {chickens && (
          <div className="space-y-2">
            <label className="label text-[10px]">Sådan går høns</label>
            {others.some(o => o.count > 0) ? (
              <div className="flex gap-1">
                <Pill on={f.mode === "følger"} onClick={() => onChange({ mode: "følger" })}>Følger efter dyrene</Pill>
                <Pill on={f.mode === "egen"} onClick={() => onChange({ mode: "egen" })}>Egen plan</Pill>
              </div>
            ) : (
              <p className="text-[11px] text-earth-400">Du har ingen andre dyr, så hønsene får deres egen plan.</p>
            )}
            {f.mode === "følger" && others.some(o => o.count > 0) && (
              <p className="text-[11px] text-earth-400">Hønsene går på de sektioner, dyrene forlod for 3–8 dage siden, og flytter hver gang der er en ny. Det er den måde, Salatin og Perkins gør: hønsene bryder gødningen op og spiser de insekter, der lever i den.</p>
            )}
            {(f.mode === "egen" || !others.some(o => o.count > 0)) && (
              <div className="space-y-1">
                <label className="label text-[10px]">Dage på hver sektion <span className="text-earth-500">(tom = planen regner det ud)</span></label>
                <input type="number" min={1} max={60} inputMode="numeric" className="input w-28 text-sm" placeholder="automatisk" value={f.stayDays ?? ""}
                  onChange={e => onChange({ stayDays: e.target.value ? Math.max(1, Number(e.target.value)) : null })} />
                <p className="text-[11px] text-earth-500 leading-snug">Uden tal regner planen ud fra pladsen: ca. 1 m² pr. høne pr. dag om sommeren (10 høns på 100 m² er ca. 10 dage), lidt kortere i marts og oktober, og de bliver stående om vinteren. Tallet er et skøn, kilderne er uenige. Ret det, når du ser, hvordan græsset holder.</p>
              </div>
            )}
            {f.mode === "følger" && others.filter(o => o.count > 0).length > 1 && (
              <select className="input w-full text-sm" value={f.follows ?? ""} onChange={e => onChange({ follows: e.target.value || null })}>
                <option value="">Den første flok</option>
                {others.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            )}
          </div>
        )}

        {/* Marker flokken må bruge */}
        {fields.length > 1 && (
          <div>
            <label className="label text-[10px]">Marker denne flok må bruge {f.allowed.length === 0 && <span className="text-earth-500">(alle)</span>}</label>
            <div className="flex flex-wrap gap-1.5 mt-1">
              {fields.map(x => {
                const on = f.allowed.length === 0 || f.allowed.includes(x.id);
                return (
                  <button key={x.id} type="button" className="px-2.5 py-1 rounded-lg text-xs"
                    style={{ background: on ? "rgba(163,230,53,0.15)" : "var(--surface-raised)", color: on ? "#a3e635" : "var(--text-muted)" }}
                    onClick={() => {
                      const all = fields.map(y => y.id);
                      const cur = f.allowed.length === 0 ? all : f.allowed;
                      const next = cur.includes(x.id) ? cur.filter(i => i !== x.id) : [...cur, x.id];
                      onChange({ allowed: next.length === all.length || next.length === 0 ? [] : next });
                    }}>{x.name}</button>
                );
              })}
            </div>
          </div>
        )}

        {/* Aftalte flytninger */}
        <div>
          <label className="label text-[10px]">Allerede aftalte flytninger</label>
          {f.locks.map((l, i) => (
            <div key={i} className="flex gap-1.5 mt-1">
              <input type="date" className="input flex-1 text-xs" value={l.date} min={today}
                onChange={e => onChange({ locks: f.locks.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)) })} />
              <select className="input flex-1 text-xs" value={l.fieldId} onChange={e => onChange({ locks: f.locks.map((x, j) => (j === i ? { ...x, fieldId: e.target.value } : x)) })}>
                <option value="">Til mark…</option>
                {fields.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              <button type="button" aria-label="Fjern" onClick={() => onChange({ locks: f.locks.filter((_, j) => j !== i) })}><X size={14} className="text-earth-500" /></button>
            </div>
          ))}
          <button type="button" className="mt-1.5 text-xs text-earth-300 flex items-center gap-1"
            onClick={() => onChange({ locks: [...f.locks, { date: today, fieldId: fields[0]?.id ?? "" }] })}><Plus size={12} /> Tilføj flytning</button>
          <p className="text-[10px] text-earth-500 mt-1">Fx "den 20. september flyttes flokken til Klintegården Vest". Indtil da bliver den på nuværende mark.</p>
        </div>

        {/* Ændringer i antal */}
        <div>
          <label className="label text-[10px]">Ændringer i antal hen over året</label>
          {f.changes.map((c, i) => (
            <div key={i} className="flex gap-1.5 mt-1">
              <input type="date" className="input flex-1 text-xs" value={c.date} onChange={e => onChange({ changes: f.changes.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)) })} />
              <select className="input w-24 text-xs" value={c.kind} onChange={e => {
                const kind = e.target.value as ChangeKind;
                onChange({ changes: f.changes.map((x, j) => (j === i ? { ...x, kind, delta: (kind === "slagtet" || kind === "død") ? -Math.abs(x.delta || 1) : Math.abs(x.delta || 1) } : x)) });
              }}>
                {(Object.keys(KIND_LABEL) as ChangeKind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
              <input type="number" className="input w-16 text-xs" value={Math.abs(c.delta)} min="0"
                onChange={e => {
                  const n = Math.abs(Number(e.target.value));
                  onChange({ changes: f.changes.map((x, j) => (j === i ? { ...x, delta: (x.kind === "slagtet" || x.kind === "død") ? -n : n } : x)) });
                }} />
              <button type="button" aria-label="Fjern" onClick={() => onChange({ changes: f.changes.filter((_, j) => j !== i) })}><X size={14} className="text-earth-500" /></button>
            </div>
          ))}
          <button type="button" className="mt-1.5 text-xs text-earth-300 flex items-center gap-1"
            onClick={() => onChange({ changes: [...f.changes, { date: today, delta: 1, kind: chickens ? "købt" : "lam" }] })}><Plus size={12} /> Tilføj ændring</button>
        </div>
      </div>
    </details>
  );
}
