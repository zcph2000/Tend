"use client";

import { useMemo, useState } from "react";
import { ClipboardPaste, Trash2 } from "lucide-react";
import type { VarietyOption } from "@/lib/cropPlanning";
import { matchCrop, parseDemandText, pickDefaultVariety, readinessOf, type UnparsedLine } from "@/lib/bulkDemand";

type ReviewRow = { id: string; raw: string; speciesName: string; varietyId: string; kg: number };

export default function BulkDemandImport({
  varieties,
  onAdd,
}: {
  varieties: VarietyOption[];
  onAdd: (rows: { variety: VarietyOption; kg: number }[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [rows, setRows] = useState<ReviewRow[] | null>(null);
  const [unparsed, setUnparsed] = useState<UnparsedLine[]>([]);

  const bySpecies = useMemo(() => {
    const m = new Map<string, VarietyOption[]>();
    for (const v of varieties) {
      const sp = v.crop_species?.name_da;
      if (!sp) continue;
      m.set(sp, [...(m.get(sp) ?? []), v]);
    }
    return m;
  }, [varieties]);
  const speciesNames = useMemo(() => [...bySpecies.keys()].sort((a, b) => a.localeCompare(b, "da")), [bySpecies]);
  const varietyById = useMemo(() => new Map(varieties.map(v => [v.id, v])), [varieties]);

  function handleRead() {
    const parsed = parseDemandText(text);
    setUnparsed(parsed.unparsed);
    setRows(parsed.lines.map((l, i) => {
      const m = matchCrop(l.name, varieties);
      const candidates = m ? bySpecies.get(m.speciesName) ?? [] : [];
      const chosen = m?.varietyId ? varietyById.get(m.varietyId) : pickDefaultVariety(candidates);
      return {
        id: `${l.lineNo}-${i}`,
        raw: l.raw,
        speciesName: m?.speciesName ?? "",
        varietyId: chosen?.id ?? "",
        kg: l.kg,
      };
    }));
  }

  function setSpecies(id: string, speciesName: string) {
    const def = pickDefaultVariety(bySpecies.get(speciesName) ?? []);
    setRows(rs => rs?.map(r => (r.id === id ? { ...r, speciesName, varietyId: def?.id ?? "" } : r)) ?? null);
  }
  function patch(id: string, p: Partial<ReviewRow>) {
    setRows(rs => rs?.map(r => (r.id === id ? { ...r, ...p } : r)) ?? null);
  }

  const ready = (rows ?? []).filter(r => r.varietyId && r.kg > 0);
  const unresolved = (rows ?? []).filter(r => !r.varietyId).length;

  function handleAdd() {
    onAdd(ready.map(r => ({ variety: varietyById.get(r.varietyId)!, kg: r.kg })));
    setOpen(false); setText(""); setRows(null); setUnparsed([]);
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs transition-colors"
        style={{ border: "1px dashed rgba(255,255,255,0.15)", color: "var(--text-muted)" }}>
        <ClipboardPaste size={14} /> Indsæt hele listen på én gang
      </button>
    );
  }

  return (
    <div className="rounded-xl p-3 space-y-3" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)" }}>
      {!rows ? (
        <>
          <p className="text-xs font-semibold text-earth-200">Indsæt din behovsliste</p>
          <p className="text-[11px] text-earth-500">
            Én afgrøde pr. linje med mængden i kg — fx "Tomat 200", "Agurk; 120 kg" eller indsæt direkte fra Excel/Noter.
            Du kan rette alt, før noget tilføjes.
          </p>
          <textarea
            rows={8}
            className="input w-full text-xs font-mono"
            placeholder={"Tomat 200\nAgurk 120\nSalat 150\nGulerod 80"}
            value={text}
            onChange={e => setText(e.target.value)}
          />
          <div className="flex gap-2">
            <button type="button" onClick={() => { setOpen(false); setText(""); }}
              className="flex-1 text-xs py-2 rounded-lg text-earth-300" style={{ background: "rgba(255,255,255,0.06)" }}>
              Annuller
            </button>
            <button type="button" onClick={handleRead} disabled={!text.trim()}
              className="flex-1 btn-primary text-xs py-2 disabled:opacity-40">
              Læs listen
            </button>
          </div>
        </>
      ) : (
        <>
          <div>
            <p className="text-xs font-semibold text-earth-200">
              {rows.length} {rows.length === 1 ? "afgrøde" : "afgrøder"} læst
            </p>
            <p className="text-[11px] text-earth-500 mt-0.5">
              Tjek at afgrøde og sort er rigtige. Uden valgt sort vælger jeg den med bedst datagrundlag.
            </p>
          </div>

          <div className="space-y-2.5">
            {rows.map(r => {
              const variety = r.varietyId ? varietyById.get(r.varietyId) : null;
              const rd = variety ? readinessOf(variety) : null;
              const options = bySpecies.get(r.speciesName) ?? [];
              let status: { text: string; color: string } | null = null;
              if (!r.speciesName) status = { text: "Ikke genkendt — vælg afgrøde", color: "#f87171" };
              else if (rd && !rd.yieldOk) status = { text: "Mangler udbytte — kan ikke regnes ud", color: "#f87171" };
              else if (rd && !rd.datesOk) status = { text: "Mangler høstvindue — ingen datoer/opgaver", color: "#fbbf24" };

              return (
                <div key={r.id} className="rounded-lg p-2.5 space-y-1.5" style={{ background: "rgba(255,255,255,0.04)" }}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] text-earth-500 truncate">Læst fra: "{r.raw}"</p>
                    <button type="button" onClick={() => setRows(rs => rs?.filter(x => x.id !== r.id) ?? null)}
                      className="text-earth-600 hover:text-red-400 flex-shrink-0"><Trash2 size={13} /></button>
                  </div>
                  <div className="grid grid-cols-[1fr_1fr_5.75rem] gap-1.5">
                    <select className="input text-xs py-1.5" value={r.speciesName} onChange={e => setSpecies(r.id, e.target.value)}>
                      <option value="">— vælg afgrøde —</option>
                      {speciesNames.map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                    <select className="input text-xs py-1.5" value={r.varietyId} disabled={!r.speciesName}
                      onChange={e => patch(r.id, { varietyId: e.target.value })}>
                      {options.map(v => {
                        const x = readinessOf(v);
                        return <option key={v.id} value={v.id}>{v.name}{!x.yieldOk ? " (mangler udbytte)" : !x.datesOk ? " (mangler høstvindue)" : ""}</option>;
                      })}
                    </select>
                    <div className="flex items-center gap-1">
                      <input type="number" min="0" step="1" className="input text-xs py-1.5 px-2 w-full text-right" value={r.kg || ""}
                        onChange={e => patch(r.id, { kg: Math.max(0, Number(e.target.value) || 0) })} />
                      <span className="text-[10px] text-earth-500">kg</span>
                    </div>
                  </div>
                  {status && <p className="text-[11px]" style={{ color: status.color }}>{status.text}</p>}
                </div>
              );
            })}
          </div>

          {unparsed.length > 0 && (
            <p className="text-[11px] text-earth-500">
              Sprang over (intet tal fundet): {unparsed.map(u => `"${u.raw}"`).join(", ")}
            </p>
          )}
          {unresolved > 0 && (
            <p className="text-[11px]" style={{ color: "#fbbf24" }}>
              {unresolved} {unresolved === 1 ? "linje" : "linjer"} uden afgrøde bliver ikke tilføjet, medmindre du vælger en.
            </p>
          )}

          <div className="flex gap-2">
            <button type="button" onClick={() => { setRows(null); }}
              className="flex-1 text-xs py-2 rounded-lg text-earth-300" style={{ background: "rgba(255,255,255,0.06)" }}>
              Tilbage til teksten
            </button>
            <button type="button" onClick={handleAdd} disabled={ready.length === 0}
              className="flex-1 btn-primary text-xs py-2 disabled:opacity-40">
              Tilføj {ready.length} til behovslisten
            </button>
          </div>
        </>
      )}
    </div>
  );
}
