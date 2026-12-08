"use client";

import { useMemo, useState } from "react";
import { Table2 } from "lucide-react";
import type { VarietyOption } from "@/lib/cropPlanning";
import {
  buildWeeklyDemand, conversionsFor, parseWeeklyTable, typicalWeight,
  type DemandProfileRow,
} from "@/lib/weeklyDemand";

/**
 * Indsæt et ugeskema fra Excel (afgrøde, evt. enhed, og mængder pr. uge) — fx sidste års indkøb eller et
 * ønskeskema for næste sæson. Varer opgjort i stk., bundt, bakke eller pose omregnes til kg med en vægt pr. enhed.
 */
export default function WeeklyDemandImport({
  varieties,
  onLoad,
}: {
  varieties: VarietyOption[];
  onLoad: (rows: DemandProfileRow[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [read, setRead] = useState(false);
  const [weights, setWeights] = useState<Record<string, string>>({});
  const [factor, setFactor] = useState("1");

  const table = useMemo(() => parseWeeklyTable(text), [text]);
  const conversions = useMemo(() => conversionsFor(table.rows), [table]);

  const unitKg = useMemo(
    () => Object.fromEntries(conversions.map(c => [
      c.key, Number((weights[c.key] ?? String(typicalWeight(c.label, c.unit)?.kg ?? "")).replace(",", ".")) || 0,
    ])),
    [conversions, weights]
  );
  const built = useMemo(
    () => buildWeeklyDemand(table.rows, varieties, unitKg, Number(factor.replace(",", ".")) || 1),
    [table, varieties, unitKg, factor]
  );
  const missingWeights = conversions.filter(c => !unitKg[c.key]);

  function reset() { setOpen(false); setText(""); setRead(false); setWeights({}); setFactor("1"); }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs transition-colors"
        style={{ border: "1px dashed rgba(255,255,255,0.15)", color: "var(--text-muted)" }}>
        <Table2 size={14} /> Indsæt et ugeskema fra Excel
      </button>
    );
  }

  return (
    <div className="rounded-xl p-3 space-y-3" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)" }}>
      {!read ? (
        <>
          <p className="text-xs font-semibold text-earth-200">Indsæt dit ugeskema</p>
          <p className="text-[11px] text-earth-500">
            Markér tabellen i Excel — med rækken af uger øverst (fx 2026-W04, W5 eller uge 6) — og indsæt den her. Hver række er en afgrøde, gerne med en
            enhedskolonne (kg, stk, bundt, bakke, pose). Uden enhed regnes tallene som kg. Det kan være sidste års indkøb eller et ønske for næste sæson.
          </p>
          <textarea rows={8} className="input w-full text-xs font-mono" value={text} onChange={e => setText(e.target.value)}
            placeholder={"Afgrøde\tEnhed\tW20\tW21\tW22\nSalat\tkg\t2\t2\t3\nRadiser\tbundt\t0\t5\t5"} />
          {text.trim() && table.rows.length === 0 && (
            <p className="text-[11px]" style={{ color: "#fbbf24" }}>
              Jeg kan ikke finde en række med uger og afgrøder endnu. Sørg for at overskriftsrækken med ugerne er med.
            </p>
          )}
          {table.rows.length > 0 && (
            <p className="text-[11px] text-earth-400">Fandt {table.rows.length} rækker over {table.weekCount} uger.</p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={reset} className="flex-1 text-xs py-2 rounded-lg text-earth-300" style={{ background: "rgba(255,255,255,0.06)" }}>Annuller</button>
            <button type="button" disabled={table.rows.length === 0} onClick={() => setRead(true)} className="flex-1 btn-primary text-xs py-2 disabled:opacity-40">Læs skemaet</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-xs font-semibold text-earth-200">
            {built.rows.length} afgrøder, ca. {Math.round(built.rows.reduce((s, r) => s + r.totalKg, 0))} kg
          </p>

          <div>
            <label className="label text-[10px]">Gang hele behovet med</label>
            <input className="input w-24 text-xs text-right" inputMode="decimal" value={factor} onChange={e => setFactor(e.target.value)} />
            <span className="text-[10px] text-earth-500 ml-2">1 = som skemaet, 1,5 = halvanden gang så meget</span>
          </div>

          {conversions.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold text-earth-300 mb-1">Hvad vejer en enhed?</p>
              <p className="text-[11px] text-earth-500 mb-2">
                Nogle varer er opgjort i stk., bundt, bakke eller pose. Skriv hvad én enhed vejer i kg — jeg har fyldt et typisk skøn i, hvor jeg kunne.
              </p>
              <div className="space-y-1.5">
                {conversions.map(c => {
                  const t = typicalWeight(c.label, c.unit);
                  return (
                    <div key={c.key} className="grid grid-cols-[1fr_5.5rem] gap-2 items-center">
                      <div className="min-w-0">
                        <p className="text-xs text-earth-100 truncate">1 {c.unit === "stk" ? "stk." : c.unit} {c.label.toLowerCase()}</p>
                        <p className="text-[10px] text-earth-500 truncate">
                          {Math.round(c.total)} {c.unit === "stk" ? "stk." : c.unit} i alt
                          {t ? (t.hint ? ` · skøn: ${t.hint}` : " · typisk skøn") : " · kender jeg ikke — skriv selv"}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <input className="input text-xs py-1.5 px-2 w-full text-right" inputMode="decimal"
                          value={weights[c.key] ?? String(t?.kg ?? "")}
                          onChange={e => setWeights(w => ({ ...w, [c.key]: e.target.value }))} />
                        <span className="text-[10px] text-earth-500">kg</span>
                      </div>
                    </div>
                  );
                })}
              </div>
              {missingWeights.length > 0 && (
                <p className="text-[11px] mt-1.5" style={{ color: "#fbbf24" }}>
                  Uden vægt tæller {missingWeights.map(c => c.label).join(", ")} som 0 kg.
                </p>
              )}
            </div>
          )}

          {built.heldBack.length > 0 && (
            <p className="text-[11px] text-earth-500">Holdt uden for bedplanen: {built.heldBack.join(", ")} — frugttræer og bærbuske hører til frugtplantagen.</p>
          )}
          {built.unresolved.length > 0 && (
            <p className="text-[11px]" style={{ color: "#fbbf24" }}>
              Kunne ikke finde i afgrødedatabasen: {built.unresolved.join(", ")} — de springes over. Tilføj dem manuelt, eller opret afgrøden først.
            </p>
          )}

          <div className="flex gap-2">
            <button type="button" onClick={() => setRead(false)} className="flex-1 text-xs py-2 rounded-lg text-earth-300" style={{ background: "rgba(255,255,255,0.06)" }}>Tilbage</button>
            <button type="button" disabled={built.rows.length === 0} onClick={() => { onLoad(built.rows); reset(); }}
              className="flex-1 btn-primary text-xs py-2 disabled:opacity-40">
              Indlæs {built.rows.length} afgrøder
            </button>
          </div>
        </>
      )}
    </div>
  );
}
