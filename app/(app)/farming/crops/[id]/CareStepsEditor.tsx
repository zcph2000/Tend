"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Plus } from "lucide-react";

export type StepRow = {
  id: string; species_id: string | null; variety_id: string | null; farm_id: string | null;
  title: string; notes: string | null; anchor: "udplantning" | "såning";
  weeks_after: number; window_days: number; repeat_for_weeks: number | null; disabled: boolean; sort_order: number;
};

type Draft = {
  id: string | null; title: string; notes: string; anchor: "udplantning" | "såning";
  weeks: string; windowDays: string; repeat: boolean; repeatWeeks: string; scope: "art" | "sort";
};
const emptyDraft = (scope: "art" | "sort"): Draft => ({ id: null, title: "", notes: "", anchor: "udplantning", weeks: "3", windowDays: "7", repeat: false, repeatWeeks: "8", scope });

const num = (v: string) => { const n = Number(v.replace(",", ".")); return Number.isFinite(n) ? n : NaN; };

function when(s: StepRow): string {
  const w = Number(s.weeks_after);
  const rel = w === 0 ? (s.anchor === "såning" ? "ved såning" : "ved udplantning") : `${w.toLocaleString("da-DK")} ${w === 1 ? "uge" : "uger"} efter ${s.anchor === "såning" ? "såning" : "udplantning"}`;
  return s.repeat_for_weeks ? `${rel}, derefter i ${s.repeat_for_weeks} uger` : `${rel}, ${s.window_days} dage til at nå det`;
}

export default function CareStepsEditor({ varietyId, speciesId, speciesName, farmId, steps, farmNote }: {
  varietyId: string; speciesId: string | null; speciesName: string; farmId: string; steps: StepRow[]; farmNote: string;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState(farmNote);
  const [noteSaved, setNoteSaved] = useState(false);

  const speciesSteps = steps.filter(s => s.species_id === speciesId && !s.variety_id);
  const varietySteps = steps.filter(s => s.variety_id === varietyId);
  const overrideOf = (title: string) => varietySteps.find(v => v.title.toLowerCase() === title.toLowerCase());
  // Det, der gælder for denne sort: artens trin (uden dem, sorten har skjult eller tilpasset) plus sortens egne
  const shownSpecies = speciesSteps.filter(s => !overrideOf(s.title));
  const hidden = varietySteps.filter(v => v.disabled);
  const own = varietySteps.filter(v => !v.disabled);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true); setError(null);
    const { error: e } = await fn();
    setBusy(false);
    if (e) { setError(e.message); return false; }
    router.refresh();
    return true;
  }

  async function save() {
    if (!draft) return;
    const weeks = num(draft.weeks), win = num(draft.windowDays), rep = num(draft.repeatWeeks);
    if (!draft.title.trim()) { setError("Trinnet skal have et navn."); return; }
    if (!(weeks >= 0 && weeks <= 40)) { setError("Antal uger skal være mellem 0 og 40."); return; }
    if (draft.repeat ? !(rep >= 1 && rep <= 40) : !(win >= 0 && win <= 120)) { setError(draft.repeat ? "Antal uger med gentagelse skal være mellem 1 og 40." : "Dage til at nå det skal være mellem 0 og 120."); return; }
    const row = {
      title: draft.title.trim(), notes: draft.notes.trim() || null, anchor: draft.anchor, weeks_after: weeks,
      window_days: draft.repeat ? 7 : Math.round(win), repeat_for_weeks: draft.repeat ? Math.round(rep) : null, disabled: false,
    };
    const ok = draft.id
      ? await run(() => supabase.from("crop_care_steps").update(row).eq("id", draft.id!))
      : await run(() => supabase.from("crop_care_steps").insert({
          ...row, farm_id: farmId,
          species_id: draft.scope === "art" ? speciesId : null,
          variety_id: draft.scope === "sort" ? varietyId : null,
        }));
    if (ok) setDraft(null);
  }

  const edit = (s: StepRow, scope: "art" | "sort", asNew: boolean): void => setDraft({
    id: asNew ? null : s.id, title: s.title, notes: s.notes ?? "", anchor: s.anchor, weeks: String(Number(s.weeks_after)),
    windowDays: String(s.window_days), repeat: !!s.repeat_for_weeks, repeatWeeks: String(s.repeat_for_weeks ?? 8), scope,
  });

  const hide = (s: StepRow) => run(() => supabase.from("crop_care_steps").insert({
    farm_id: farmId, variety_id: varietyId, species_id: null, title: s.title, anchor: s.anchor, weeks_after: s.weeks_after,
    window_days: s.window_days, repeat_for_weeks: s.repeat_for_weeks, disabled: true,
  }));
  const remove = (id: string) => run(() => supabase.from("crop_care_steps").delete().eq("id", id));

  async function saveNote() {
    setBusy(true); setError(null);
    const { error: e } = await supabase.from("variety_farm_notes").upsert({ farm_id: farmId, variety_id: varietyId, notes: note.trim() || null, updated_at: new Date().toISOString() });
    setBusy(false);
    if (e) { setError(e.message); return; }
    setNoteSaved(true); router.refresh();
  }

  const Btn = ({ onClick, children, danger }: { onClick: () => void; children: React.ReactNode; danger?: boolean }) => (
    <button type="button" disabled={busy} onClick={onClick} className="text-[11px] underline disabled:opacity-40" style={{ color: danger ? "#f87171" : "var(--text-muted)" }}>{children}</button>
  );

  const stepRow = (s: StepRow, tag: string, actions: React.ReactNode) => (
    <div key={s.id} className="py-2 border-b border-white/5 last:border-0 space-y-0.5">
      <p className="text-sm text-earth-100">{s.title} <span className="text-[10px] text-earth-500 ml-1">{tag}</span></p>
      <p className="text-xs text-earth-400">{when(s)}</p>
      {s.notes && <p className="text-xs text-earth-300 leading-snug">{s.notes}</p>}
      <div className="flex flex-wrap gap-3 pt-0.5">{actions}</div>
    </div>
  );

  return (
    <div className="card space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-widest text-earth-400">Dyrkningsopgaver</h2>
      <p className="text-xs text-earth-400">Opgaver, der oprettes automatisk, når du laver en plantning af denne sort, ud over så, udplant og høst. Ændringer gælder nye plantninger. For en eksisterende plantning åbner du den og trykker Gem.</p>

      <div>
        {shownSpecies.length === 0 && own.length === 0 && <p className="text-xs text-earth-500">Ingen dyrkningsopgaver for {speciesName.toLowerCase()} endnu.</p>}
        {shownSpecies.map(s => stepRow(s, s.farm_id ? "dit trin, alle sorter af arten" : "fælles for arten", <>
          <Btn onClick={() => edit(s, "sort", true)}>Tilpas til denne sort</Btn>
          <Btn onClick={() => hide(s)}>Skjul for denne sort</Btn>
          {s.farm_id === farmId && <Btn onClick={() => edit(s, "art", false)}>Ret</Btn>}
          {s.farm_id === farmId && <Btn danger onClick={() => remove(s.id)}>Slet</Btn>}
        </>))}
        {own.map(s => stepRow(s, speciesSteps.some(x => x.title.toLowerCase() === s.title.toLowerCase()) ? "tilpasset denne sort" : "kun denne sort", <>
          <Btn onClick={() => edit(s, "sort", false)}>Ret</Btn>
          <Btn danger onClick={() => remove(s.id)}>{speciesSteps.some(x => x.title.toLowerCase() === s.title.toLowerCase()) ? "Brug artens igen" : "Slet"}</Btn>
        </>))}
        {hidden.map(s => (
          <div key={s.id} className="py-2 border-b border-white/5 last:border-0 flex items-center justify-between gap-3">
            <p className="text-sm text-earth-500 line-through">{s.title} <span className="text-[10px] no-underline ml-1">skjult for denne sort</span></p>
            <Btn onClick={() => remove(s.id)}>Vis igen</Btn>
          </div>
        ))}
      </div>

      {draft ? (
        <div className="rounded-xl p-3 space-y-3" style={{ background: "var(--surface-raised)" }}>
          <p className="text-xs font-semibold text-earth-200">{draft.id ? "Ret trin" : "Nyt trin"}</p>
          <div><label className="label text-[10px]">Navn *</label>
            <input className="input w-full mt-0.5 text-sm" value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="fx Knib toppen" /></div>
          <div><label className="label text-[10px]">Forklaring</label>
            <textarea rows={3} className="input w-full mt-0.5 text-sm resize-none" value={draft.notes} onChange={e => setDraft({ ...draft, notes: e.target.value })}
              placeholder="Hvad skal gøres, og hvordan? Står på opgaven." /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label text-[10px]">Regnes fra</label>
              <select className="input w-full mt-0.5 text-sm" value={draft.anchor} onChange={e => setDraft({ ...draft, anchor: e.target.value as "udplantning" | "såning" })}>
                <option value="udplantning">Udplantning (direkte såning: sådato)</option>
                <option value="såning">Såning</option>
              </select></div>
            <div><label className="label text-[10px]">Uger efter</label>
              <input type="number" min="0" step="0.5" className="input w-full mt-0.5 text-sm" value={draft.weeks} onChange={e => setDraft({ ...draft, weeks: e.target.value })} /></div>
          </div>
          <label className="flex items-center gap-2 text-xs text-earth-300 cursor-pointer">
            <input type="checkbox" checked={draft.repeat} onChange={e => setDraft({ ...draft, repeat: e.target.checked })} />
            Gentages (én opgave med et vindue, fx hver uge i en periode)
          </label>
          {draft.repeat ? (
            <div><label className="label text-[10px]">Antal uger, den gentages</label>
              <input type="number" min="1" className="input w-full mt-0.5 text-sm" value={draft.repeatWeeks} onChange={e => setDraft({ ...draft, repeatWeeks: e.target.value })} /></div>
          ) : (
            <div><label className="label text-[10px]">Dage til at nå det</label>
              <input type="number" min="0" className="input w-full mt-0.5 text-sm" value={draft.windowDays} onChange={e => setDraft({ ...draft, windowDays: e.target.value })} /></div>
          )}
          {!draft.id && (
            <div className="flex gap-1.5">
              {(["sort", "art"] as const).map(sc => (
                <button key={sc} type="button" onClick={() => setDraft({ ...draft, scope: sc })} className="flex-1 py-2 rounded-lg text-xs"
                  style={{ background: draft.scope === sc ? "var(--clay)" : "var(--surface)", color: draft.scope === sc ? "#fff" : "var(--text-muted)" }}>
                  {sc === "sort" ? "Kun denne sort" : `Alle sorter af ${speciesName.toLowerCase()}`}
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => { setDraft(null); setError(null); }} className="flex-1 py-2.5 rounded-lg text-sm" style={{ background: "var(--surface)", color: "var(--text-muted)" }}>Annullér</button>
            <button type="button" disabled={busy} onClick={save} className="btn-primary flex-1 disabled:opacity-40">{busy ? "Gemmer..." : "Gem trin"}</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setDraft(emptyDraft("sort"))} className="w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm"
          style={{ border: "1px dashed rgba(255,255,255,0.15)", color: "var(--text-muted)" }}><Plus size={14} /> Tilføj dyrkningsopgave</button>
      )}

      {error && <p className="text-xs" style={{ color: "#f87171" }}>{error}</p>}

      <div className="pt-3 border-t border-white/5 space-y-2">
        <label className="label text-[11px]">Din note til sorten</label>
        <p className="text-[11px] text-earth-500">Vises under "Sådan gør du" på så- og udplantningsopgaver for denne sort, fx om frøene skal dækkes.</p>
        <textarea rows={3} className="input w-full text-sm resize-none" value={note} onChange={e => { setNote(e.target.value); setNoteSaved(false); }} />
        <button type="button" disabled={busy} onClick={saveNote} className="text-xs underline disabled:opacity-40" style={{ color: "var(--text-muted)" }}>{noteSaved ? "Gemt" : "Gem noten"}</button>
      </div>
    </div>
  );
}
