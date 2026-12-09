"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, ClipboardPaste, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { VarietyOption } from "@/lib/cropPlanning";
import { ownVarietyRow, parseVarietyInput, type ParseResult } from "@/lib/yearVarieties";

type UnknownRow = {
  key: string; raw: string; url: string | null; name: string; speciesId: string; create: boolean;
};

export default function YearVarietiesImport({
  farmId, year, varieties, selectedIds, onAdded, onRemoved, onCreated,
}: {
  farmId: string;
  year: number;
  varieties: VarietyOption[];
  selectedIds: string[];
  onAdded: (ids: string[]) => void;
  onRemoved: (id: string) => void;
  onCreated: (v: VarietyOption) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [result, setResult] = useState<ParseResult | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [ambChoice, setAmbChoice] = useState<Record<number, string>>({});
  const [unknownRows, setUnknownRows] = useState<UnknownRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const varietyById = useMemo(() => new Map(varieties.map(v => [v.id, v])), [varieties]);
  const species = useMemo(() => {
    const m = new Map<string, string>();
    for (const v of varieties) if (v.species_id && v.crop_species) m.set(v.species_id, v.crop_species.name_da);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "da"));
  }, [varieties]);
  const speciesIdByName = useMemo(() => new Map(species.map(([id, n]) => [n, id])), [species]);

  const selected = useMemo(() => {
    const groups = new Map<string, VarietyOption[]>();
    for (const id of selectedIds) {
      const v = varietyById.get(id);
      if (!v) continue;
      const sp = v.crop_species?.name_da ?? "Andet";
      groups.set(sp, [...(groups.get(sp) ?? []), v]);
    }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], "da"));
  }, [selectedIds, varietyById]);

  function handleRead() {
    const r = parseVarietyInput(text, varieties);
    setResult(r);
    setChecked(Object.fromEntries(r.found.map(v => [v.id, !selectedIds.includes(v.id)])));
    setAmbChoice({});
    setUnknownRows(r.unknown.map((u, i) => ({
      key: `${i}`, raw: u.raw, url: u.url, name: u.suggestedName,
      speciesId: (u.suggestedSpecies && speciesIdByName.get(u.suggestedSpecies)) || "", create: true,
    })));
    setError(null);
  }

  function reset() {
    setPasting(false); setText(""); setResult(null); setChecked({}); setAmbChoice({}); setUnknownRows([]); setError(null);
  }

  async function save() {
    if (!result) return;
    setBusy(true); setError(null);
    const supabase = createClient();
    const ids = new Set<string>();
    for (const v of result.found) if (checked[v.id]) ids.add(v.id);
    result.ambiguous.forEach((a, i) => { if (ambChoice[i]) ids.add(ambChoice[i]); });

    // Egne sorter til dem, der ikke findes i databasen
    for (const u of unknownRows) {
      if (!u.create || !u.name.trim() || !u.speciesId) continue;
      const row = ownVarietyRow({ farmId, name: u.name, speciesId: u.speciesId, sourceUrl: u.url }, varieties);
      const { data, error: err } = await supabase.from("crop_varieties").insert(row).select("id").single();
      if (err || !data) { setError(`Kunne ikke oprette "${u.name}": ${err?.message ?? "ukendt fejl"}`); setBusy(false); return; }
      const sister = varieties.find(v => v.species_id === u.speciesId);
      onCreated({
        id: data.id, name: row.name, species_id: row.species_id, source_url: row.source_url, synonyms: null,
        variety_type: row.variety_type, days_to_harvest_transplant: row.days_to_harvest_transplant,
        days_to_harvest_direct: row.days_to_harvest_direct, weeks_to_transplant: row.weeks_to_transplant,
        harvest_from_month: row.harvest_from_month, harvest_to_month: row.harvest_to_month,
        row_spacing_cm: row.row_spacing_cm, plant_spacing_cm: row.plant_spacing_cm,
        yield_kg_per_sqm_min: row.yield_kg_per_sqm_min, yield_kg_per_sqm_max: row.yield_kg_per_sqm_max,
        crop_species: sister?.crop_species ?? null,
      });
      ids.add(data.id);
    }

    const fresh = [...ids].filter(id => !selectedIds.includes(id));
    if (fresh.length > 0) {
      const { error: err } = await supabase.from("season_varieties")
        .upsert(fresh.map(variety_id => ({ farm_id: farmId, year, variety_id })), { onConflict: "farm_id,year,variety_id", ignoreDuplicates: true });
      if (err) { setError(`Kunne ikke gemme listen: ${err.message}`); setBusy(false); return; }
      onAdded(fresh);
    }
    setBusy(false);
    reset();
  }

  async function remove(id: string) {
    const supabase = createClient();
    const { error: err } = await supabase.from("season_varieties").delete()
      .eq("farm_id", farmId).eq("year", year).eq("variety_id", id);
    if (!err) onRemoved(id);
  }

  const foundCount = result ? result.found.filter(v => checked[v.id]).length : 0;
  const ambCount = Object.values(ambChoice).filter(Boolean).length;
  const createCount = unknownRows.filter(u => u.create && u.name.trim() && u.speciesId).length;
  const total = foundCount + ambCount + createCount;

  return (
    <div className="rounded-xl" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)" }}>
      <button type="button" onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-3 py-2.5 text-left">
        <span>
          <span className="text-xs font-semibold text-earth-200">Årets sorter ({selectedIds.length})</span>
          <span className="block text-[11px] text-earth-500">
            {selectedIds.length === 0
              ? "Indsæt din indkøbskurv, så sorterne udfyldes af sig selv i planen"
              : "Bruges automatisk, når du tilføjer afgrøder til behovslisten"}
          </span>
        </span>
        {open ? <ChevronUp size={14} className="text-earth-500" /> : <ChevronDown size={14} className="text-earth-500" />}
      </button>

      {open && (
        <div className="px-3 pb-3 space-y-3">
          {selected.length > 0 && !pasting && (
            <div className="space-y-1.5">
              {selected.map(([sp, vs]) => (
                <div key={sp} className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] uppercase tracking-wider text-earth-500 w-24 flex-shrink-0">{sp}</span>
                  {vs.map(v => (
                    <span key={v.id} className="inline-flex items-center gap-1 text-[11px] text-earth-200 rounded-full pl-2 pr-1 py-0.5"
                      style={{ background: "rgba(255,255,255,0.07)" }}>
                      {v.name}
                      <button type="button" onClick={() => remove(v.id)} className="text-earth-500 hover:text-red-400" title="Fjern fra årets sorter">
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          )}

          {!pasting && (
            <button type="button" onClick={() => setPasting(true)}
              className="w-full flex items-center justify-center gap-2 py-2 rounded-lg text-xs"
              style={{ border: "1px dashed rgba(255,255,255,0.15)", color: "var(--text-muted)" }}>
              <ClipboardPaste size={13} /> Indsæt liste, links eller hele kurv-siden
            </button>
          )}

          {pasting && !result && (
            <div className="space-y-2">
              <p className="text-[11px] text-earth-500">
                Indsæt det du kan kopiere: sortnavne (fra Word eller Noter), links til frøene, eller hele kurv-siden
                (Ctrl+A / Cmd+A, kopiér, indsæt). Jeg finder de sorter, jeg kender, og du tjekker bagefter.
              </p>
              <textarea rows={8} className="input w-full text-xs font-mono" value={text} onChange={e => setText(e.target.value)}
                placeholder={"Black Krim\nGardeners Delight\nhttps://froebutikken.dk/shop/…\nChioggia"} />
              <div className="flex gap-2">
                <button type="button" onClick={reset} className="flex-1 text-xs py-2 rounded-lg text-earth-300" style={{ background: "rgba(255,255,255,0.06)" }}>Annuller</button>
                <button type="button" onClick={handleRead} disabled={!text.trim()} className="flex-1 btn-primary text-xs py-2 disabled:opacity-40">Find sorter</button>
              </div>
            </div>
          )}

          {pasting && result && (
            <div className="space-y-3">
              <p className="text-xs font-semibold text-earth-200">
                {result.found.length} {result.found.length === 1 ? "sort" : "sorter"} genkendt
                {result.ambiguous.length > 0 && `, ${result.ambiguous.length} uklare`}
                {unknownRows.length > 0 && `, ${unknownRows.length} ukendte`}
              </p>

              {result.found.length > 0 && (
                <div className="space-y-1">
                  {result.found.map(v => (
                    <label key={v.id} className="flex items-center gap-2 text-xs text-earth-200 cursor-pointer">
                      <input type="checkbox" checked={!!checked[v.id]} onChange={e => setChecked(c => ({ ...c, [v.id]: e.target.checked }))} />
                      <span>{v.name}</span>
                      <span className="text-[10px] text-earth-500">{v.crop_species?.name_da}{selectedIds.includes(v.id) ? " · allerede på listen" : ""}</span>
                    </label>
                  ))}
                </div>
              )}

              {result.ambiguous.map((a, i) => (
                <div key={i} className="rounded-lg p-2 space-y-1" style={{ background: "rgba(255,255,255,0.04)" }}>
                  <p className="text-[11px] text-earth-400">Flere sorter hedder det samme: "{a.raw}"</p>
                  <select className="input text-xs py-1.5 w-full" value={ambChoice[i] ?? ""} onChange={e => setAmbChoice(c => ({ ...c, [i]: e.target.value }))}>
                    <option value="">— spring over —</option>
                    {a.candidates.map(v => <option key={v.id} value={v.id}>{v.name} ({v.crop_species?.name_da})</option>)}
                  </select>
                </div>
              ))}

              {unknownRows.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] text-earth-400">
                    Findes ikke i databasen. Vælg art for at oprette dem som egne sorter (tal kopieres fra artens bedst beskrevne sort og markeres som artsgennemsnit).
                  </p>
                  {unknownRows.map(u => (
                    <div key={u.key} className="rounded-lg p-2 space-y-1.5" style={{ background: "rgba(255,255,255,0.04)" }}>
                      <div className="flex items-center gap-2">
                        <input type="checkbox" checked={u.create}
                          onChange={e => setUnknownRows(rs => rs.map(r => r.key === u.key ? { ...r, create: e.target.checked } : r))} />
                        <input className="input text-xs py-1.5 flex-1 min-w-0" value={u.name} placeholder="Sortens navn"
                          onChange={e => setUnknownRows(rs => rs.map(r => r.key === u.key ? { ...r, name: e.target.value } : r))} />
                      </div>
                      <select className="input text-xs py-1.5 w-full" value={u.speciesId}
                        onChange={e => setUnknownRows(rs => rs.map(r => r.key === u.key ? { ...r, speciesId: e.target.value } : r))}>
                        <option value="">— vælg art —</option>
                        {species.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                      </select>
                      <p className="text-[10px] text-earth-600 truncate">Læst fra: {u.raw}</p>
                    </div>
                  ))}
                </div>
              )}

              {result.ignoredLines > 0 && (
                <p className="text-[10px] text-earth-600">{result.ignoredLines} andre linjer i teksten blev ignoreret (ikke sortnavne).</p>
              )}
              {error && <p className="text-[11px]" style={{ color: "#f87171" }}>{error}</p>}

              <div className="flex gap-2">
                <button type="button" onClick={() => setResult(null)} className="flex-1 text-xs py-2 rounded-lg text-earth-300" style={{ background: "rgba(255,255,255,0.06)" }}>Tilbage</button>
                <button type="button" onClick={save} disabled={busy || total === 0} className="flex-1 btn-primary text-xs py-2 disabled:opacity-40">
                  {busy ? "Gemmer…" : `Gem ${total} ${total === 1 ? "sort" : "sorter"}`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
