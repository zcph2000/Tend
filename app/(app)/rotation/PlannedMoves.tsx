"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarCheck, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { moveFlockTo } from "@/lib/moveFlock";
import { moveLabel, type PlannedMove } from "@/lib/rotationPlanMoves";

const SHORT = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const fmt = (iso: string) => `${Number(iso.slice(8, 10))}. ${SHORT[Number(iso.slice(5, 7)) - 1]}`;

export default function PlannedMoves({ farmId, year, createdAt, moves, today, activeRecordIds, counts, minutes }: {
  farmId: string; year: number; createdAt: string; moves: PlannedMove[]; today: string;
  activeRecordIds: Record<string, string>; counts: Record<string, number>; minutes: number | null;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  const supabase = createClient();

  // Næste flytning pr. flok, resten bag et tryk
  const nextByFlock = new Map<string, PlannedMove>();
  for (const m of moves) if (!nextByFlock.has(m.flockId)) nextByFlock.set(m.flockId, m);
  const next = [...nextByFlock.values()];
  const later = moves.filter(m => !next.includes(m));

  async function doMove(m: PlannedMove) {
    setBusy(m.flockId + m.date); setErr(null);
    const e = await moveFlockTo(supabase, { farmId, flockId: m.flockId, sectionId: m.sectionId, animalCount: m.count || (counts[m.flockId] ?? 0), activeRecordId: activeRecordIds[m.flockId], estimatedMoveMinutes: minutes });
    setBusy(null);
    if (e) setErr(e); else router.refresh();
  }
  async function removePlan() {
    if (!window.confirm("Fjern rotationsplanen? Sektioner og registrerede flytninger beholdes. Kun de planlagte flytninger forsvinder fra kalenderen og Drift.")) return;
    await supabase.from("rotation_plans").delete().eq("farm_id", farmId);
    router.refresh();
  }

  return (
    <div className="card space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-earth-400 flex items-center gap-1.5"><CalendarCheck size={13} /> Rotationsplan {year}</p>
          <p className="text-[11px] text-earth-500 mt-0.5">Gemt {fmt(createdAt.slice(0, 10))}. Flytningerne står i kalenderen og under Drift.</p>
        </div>
        <button type="button" onClick={removePlan} className="text-earth-500 p-1" aria-label="Fjern planen"><Trash2 size={14} /></button>
      </div>

      {next.length === 0 ? (
        <p className="text-sm text-earth-300">Ingen flytninger mangler. Planen er fulgt, eller den er slut.</p>
      ) : (
        <div className="space-y-2">
          {next.map(m => {
            const now = m.date <= today;
            return (
              <div key={m.flockId} className="flex items-center gap-3 rounded-xl p-3" style={{ background: m.overdue ? "rgba(196,98,42,0.12)" : "rgba(255,255,255,0.04)" }}>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-earth-50 leading-snug">{moveLabel(m)}</p>
                  <p className="text-xs text-earth-400">{m.overdue ? `Skulle ske ${fmt(m.date)}` : now ? "I dag" : `Planlagt ${fmt(m.date)}`}</p>
                </div>
                <button type="button" disabled={busy !== null} onClick={() => doMove(m)}
                  className="px-3 py-2 rounded-lg text-xs font-semibold flex-shrink-0" style={now ? { background: "#c4622a", color: "#fff" } : { background: "var(--surface-raised)", color: "var(--text-muted)" }}>
                  {busy === m.flockId + m.date ? "Gemmer..." : m.kind === "sæt" ? "Sæt ud nu" : "Flyt nu"}
                </button>
              </div>
            );
          })}
        </div>
      )}
      {err && <p className="text-xs" style={{ color: "#fca5a5" }}>{err}</p>}

      {later.length > 0 && (
        <details className="group">
          <summary className="text-xs text-earth-400 cursor-pointer list-none flex items-center gap-1">
            <span className="group-open:hidden">Vis de næste {Math.min(later.length, 20)} flytninger</span><span className="hidden group-open:inline">Skjul</span>
          </summary>
          <div className="mt-2 space-y-1">
            {later.slice(0, 20).map(m => (
              <p key={m.flockId + m.date} className="text-xs text-earth-300 flex justify-between gap-2"><span>{moveLabel(m)}</span><span className="text-earth-500 flex-shrink-0">{fmt(m.date)}</span></p>
            ))}
          </div>
        </details>
      )}
      <Link href="/tools/rotation-planner" className="block text-xs text-earth-400 underline">Åbn rotationsplanen for at rette eller regne igen fra i dag</Link>
    </div>
  );
}
